/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/Lumorix-studios/Struct) for more information on permissions to use this code.
 */

/**
 * Generic desktop "computer use" bridge.
 *
 * Screen capture uses Electron's desktopCapturer (Wayland portals and X11 both
 * work). Input injection uses a tiny Python uinput helper on Linux, which
 * gives us an absolute pointer and a keyboard at the kernel level — no
 * xdotool/ydotool install required. The helper is only started the first time
 * a tool needs it, and dies with the app.
 *
 * Everything here talks in screen pixels (DIP coordinates from Electron's
 * `screen` module); the helper only sees 0..65535 absolute device units.
 */

'use strict'

const { spawn } = require('node:child_process')
const { accessSync, constants: fsConstants, existsSync } = require('node:fs')
const { chmod, mkdir, mkdtemp, readFile, rm, writeFile } = require('node:fs/promises')
const { homedir, tmpdir } = require('node:os')
const { join, dirname } = require('node:path')

const ABS_MAX = 65535
const IS_LINUX = process.platform === 'linux'
const INPUT_TIMEOUT_MS = 12000
const APP_START_WAIT_MS = 1200
const MAX_CAPTURE_WIDTH = 3840

let helper = null
let helperScript = null
let helperDir = null
let lastPointer = { x: 0, y: 0 }
let lastHelperError = ''
let queue = Promise.resolve()

function electron() {
  // Required lazily: `screen`/`desktopCapturer` only exist after app ready.
  return require('electron')
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n))
}

function assertSupported() {
  if (!IS_LINUX) {
    throw new Error(
      'Desktop control is currently implemented for Linux. On Windows/macOS, ' +
        'wire a native SendInput/CGEvent backend into electron/computerUse.cjs.',
    )
  }
  if (!existsSync('/dev/uinput')) {
    throw new Error(
      '/dev/uinput does not exist. Load the uinput kernel module, or install a ' +
        'virtual input backend such as ydotool.',
    )
  }
  try {
    accessSync('/dev/uinput', fsConstants.W_OK)
  } catch {
    throw new Error(
      'Struct cannot write to /dev/uinput. Add your user to the input group ' +
        '(or create a udev rule for /dev/uinput) and sign back in.\n' +
        '  sudo usermod -aG input "$USER"\n' +
        '  # then log out and back in',
    )
  }
}

/* ── Display geometry ─────────────────────────────────────────────────────── */

function screenLayout() {
  const { screen } = electron()
  const primary = screen.getPrimaryDisplay()
  const displays = screen.getAllDisplays()
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const d of displays) {
    minX = Math.min(minX, d.bounds.x)
    minY = Math.min(minY, d.bounds.y)
    maxX = Math.max(maxX, d.bounds.x + d.bounds.width)
    maxY = Math.max(maxY, d.bounds.y + d.bounds.height)
  }
  if (!displays.length) {
    minX = primary.bounds.x
    minY = primary.bounds.y
    maxX = minX + primary.bounds.width
    maxY = minY + primary.bounds.height
  }
  return {
    primary,
    displays,
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  }
}

function displayInfo(d, index, primaryId) {
  return {
    index,
    id: String(d.id),
    label: d.label || `Display ${index + 1}`,
    bounds: d.bounds,
    workArea: d.workArea,
    scaleFactor: d.scaleFactor,
    primary: d.id === primaryId,
  }
}

function layoutInfo() {
  const layout = screenLayout()
  return {
    screen: { x: layout.x, y: layout.y, width: layout.width, height: layout.height },
    displays: layout.displays.map((d, i) => displayInfo(d, i, layout.primary.id)),
  }
}

function pointToDevice(x, y) {
  const layout = screenLayout()
  const nx = Number(x)
  const ny = Number(y)
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    throw new Error('Pointer coordinates must be finite numbers')
  }
  const px = clamp(Math.round(nx), layout.x, layout.x + layout.width - 1)
  const py = clamp(Math.round(ny), layout.y, layout.y + layout.height - 1)
  return {
    px,
    py,
    ax: Math.round(((px - layout.x) / layout.width) * ABS_MAX),
    ay: Math.round(((py - layout.y) / layout.height) * ABS_MAX),
  }
}

/* ── Input helper lifecycle ───────────────────────────────────────────────── */

async function ensureScript() {
  if (helperScript) return helperScript
  const source = await readFile(join(__dirname, 'computerUseInput.py'), 'utf8')
  helperDir = await mkdtemp(join(tmpdir(), 'struct-computer-use-'))
  helperScript = join(helperDir, 'input.py')
  await writeFile(helperScript, source, { mode: 0o700 })
  await chmod(helperScript, 0o700).catch(() => {})
  return helperScript
}

function failHelper(state, error) {
  if (state.closing) return
  state.closing = true
  lastHelperError = error instanceof Error ? error.message : String(error)
  if (state.hello) {
    const { reject, timer } = state.hello
    clearTimeout(timer)
    state.hello = null
    reject(error)
  }
  if (state.pending) {
    const { reject, timer } = state.pending
    clearTimeout(timer)
    state.pending = null
    reject(error)
  }
  if (helper === state) helper = null
  try {
    state.child?.kill()
  } catch {
    /* already gone */
  }
}

function drain(state) {
  let index = state.buffer.indexOf('\n')
  while (index !== -1) {
    const line = state.buffer.slice(0, index).trim()
    state.buffer = state.buffer.slice(index + 1)
    index = state.buffer.indexOf('\n')
    if (!line) continue
    let msg
    try {
      msg = JSON.parse(line)
    } catch {
      continue
    }
    if (state.hello) {
      const { resolve, reject, timer } = state.hello
      clearTimeout(timer)
      state.hello = null
      if (msg.ok) resolve(msg)
      else reject(new Error(msg.error || 'Input helper failed to start'))
      continue
    }
    if (state.pending) {
      const { resolve, reject, timer } = state.pending
      clearTimeout(timer)
      state.pending = null
      if (msg.ok) resolve(msg)
      else reject(new Error(msg.error || 'Input helper command failed'))
    }
  }
}

function startHelper() {
  if (helper) return helper.ready
  const state = {
    child: null,
    ready: null,
    hello: null,
    pending: null,
    buffer: '',
    stderr: '',
    closing: false,
  }
  helper = state

  state.ready = (async () => {
    assertSupported()
    const script = await ensureScript()
    const python = process.env.STRUCT_PYTHON || 'python3'
    let child
    try {
      child = spawn(python, [script], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (error) {
      throw new Error(
        `Could not start the input helper (${python}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
    state.child = child
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      state.buffer += chunk
      drain(state)
    })
    child.stderr.on('data', (chunk) => {
      state.stderr = (state.stderr + chunk).slice(-4000)
    })
    child.on('error', (error) => {
      const hint =
        error && error.code === 'ENOENT'
          ? `Python 3 was not found (tried "${python}"). Install python3 or set STRUCT_PYTHON.`
          : `Input helper failed: ${error instanceof Error ? error.message : String(error)}`
      failHelper(state, new Error(hint))
    })
    child.on('exit', (code, signal) => {
      if (state.closing) return
      const detail = state.stderr.trim()
      failHelper(
        state,
        new Error(
          `Input helper exited (${code ?? signal ?? 'unknown'})${detail ? `: ${detail}` : ''}`,
        ),
      )
    })

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        state.hello = null
        failHelper(state, new Error('Input helper did not become ready in time'))
        reject(new Error('Input helper did not become ready in time'))
      }, 8000)
      state.hello = { resolve, reject, timer }
    })
    return state
  })()

  state.ready.catch(() => {
    if (helper === state) helper = null
  })
  return state.ready
}

/** Serialize commands: our helper handles one operation at a time. */
function send(command) {
  const task = queue.then(async () => {
    const state = await startHelper()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (state.pending) state.pending = null
        reject(new Error('Input helper command timed out'))
        try {
          state.child?.kill()
        } catch {
          /* already gone */
        }
      }, INPUT_TIMEOUT_MS)
      state.pending = { resolve, reject, timer }
      try {
        state.child.stdin.write(`${JSON.stringify(command)}\n`, (error) => {
          if (!error) return
          if (state.pending) {
            clearTimeout(timer)
            state.pending = null
            reject(error)
          }
        })
      } catch (error) {
        clearTimeout(timer)
        state.pending = null
        reject(error)
      }
    })
  })
  queue = task.catch(() => {})
  return task
}

/** Send `quit`, then make sure the child cannot outlive the app. */
function shutdown() {
  const state = helper
  helper = null
  if (state) {
    state.closing = true
    try {
      state.child?.stdin.write('{"op":"quit"}\n')
    } catch {
      /* helper already gone */
    }
    const child = state.child
    setTimeout(() => {
      try {
        child?.kill('SIGTERM')
      } catch {
        /* already gone */
      }
    }, 250).unref?.()
  }
  if (helperDir) {
    const dir = helperDir
    helperDir = null
    helperScript = null
    setTimeout(() => {
      rm(dir, { recursive: true, force: true }).catch(() => {})
    }, 500).unref?.()
  }
  // Tear down every isolated desktop and its apps. virtualStop is async, but
  // each step only signals processes, so it is safe to fire and forget here.
  for (const display of Array.from(virtualDesktops.keys())) {
    try {
      virtualStop({ id: display })
    } catch {
      /* best effort on quit */
    }
  }
  if (x11Dir) {
    const dir = x11Dir
    x11Dir = null
    x11Script = null
    setTimeout(() => {
      rm(dir, { recursive: true, force: true }).catch(() => {})
    }, 500).unref?.()
  }
}

/* ── Operations ───────────────────────────────────────────────────────────── */

async function info() {
  let layout = null
  try {
    layout = layoutInfo()
  } catch (error) {
    lastHelperError = error instanceof Error ? error.message : String(error)
  }
  let uinput = false
  try {
    assertSupported()
    uinput = true
  } catch {
    uinput = false
  }
  return {
    ok: true,
    platform: process.platform,
    backend: uinput ? 'uinput' : 'unavailable',
    capabilities: {
      screenshot: true,
      pointer: uinput,
      keyboard: uinput,
      openApp: true,
      absolutePointer: uinput,
    },
    pointer: { ...lastPointer },
    ...(layout || {}),
    ...(lastHelperError ? { error: lastHelperError } : {}),
    notes: uinput
      ? 'Pointer coordinates are global screen pixels (display bounds). Screenshots may be downscaled: multiply image pixel coordinates by (display width / image width) and add the display origin before clicking — the screenshot result states the exact numbers. Screenshots are per display.'
      : 'Desktop input is unavailable; screenshots and launching apps still work.',
  }
}

async function moveTo(x, y) {
  const p = pointToDevice(x, y)
  await send({ op: 'move', x: p.ax, y: p.ay })
  lastPointer = { x: p.px, y: p.py }
  return lastPointer
}

async function move(args) {
  const pointer = await moveTo(args.x, args.y)
  return { ok: true, pointer }
}

async function click(args) {
  let pointer = { ...lastPointer }
  if (args.x !== undefined || args.y !== undefined) {
    if (args.x === undefined || args.y === undefined) {
      throw new Error('click needs both x and y, or neither')
    }
    pointer = await moveTo(args.x, args.y)
  }
  const button = ['left', 'right', 'middle'].includes(String(args.button))
    ? String(args.button)
    : 'left'
  const count = clamp(Math.round(Number(args.count) || 1), 1, 3)
  await send({ op: 'click', button, count })
  return { ok: true, pointer, button, count }
}

async function atspi(args, op) {
  if (!IS_LINUX) throw new Error('The accessibility tree is only available on Linux.')

  const script = join(__dirname, 'computerUseAtspi.py')
  if (!existsSync(script)) throw new Error('The accessibility helper is missing.')
  const payload = JSON.stringify({ op, ...args })
  const result = await new Promise((resolve, reject) => {
    const child = spawn('python3', [script], { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      reject(new Error('The accessibility helper timed out'))
    }, 15000)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new Error('Could not start python3: ' + error.message))
    })
    child.on('close', () => {
      clearTimeout(timer)
      try { resolve(JSON.parse(stdout.trim())) } catch {
        reject(new Error(stderr.trim() || 'The accessibility helper returned no JSON'))
      }
    })
    child.stdin.end(payload)
  })
  if (!result || result.ok !== true) {
    throw new Error(result && result.error ? result.error : 'The accessibility helper failed')
  }
  return result
}

async function uiTree(args) {
  return atspi(args, 'tree')
}

async function clickElement(args) {
  // Move the visible pointer onto the element first, then click it there.
  const located = await atspi(args, 'locate').catch(() => null)
  if (located && located.bounds) {
    const cx = located.bounds.x + located.bounds.width / 2
    const cy = located.bounds.y + located.bounds.height / 2
    await moveTo(cx, cy)
    const button = ['left', 'right', 'middle'].includes(String(args.button))
      ? String(args.button)
      : 'left'
    await send({ op: 'click', button, count: 1 })
    return {
      ok: true,
      role: located.role,
      name: located.name,
      bounds: located.bounds,
      actions: located.actions,
      pointer: lastPointer,
      clicked: 'pointer',
    }
  }
  // No bounds: fall back to the element's accessibility action.
  const result = await atspi(args, 'click')
  return { ...result, clicked: result.action ? 'action' : 'none' }
}

async function sequence(args) {
  const actions = Array.isArray(args.actions) ? args.actions.slice(0, 24) : []
  if (!actions.length) throw new Error('sequence needs at least one action')
  const results = []
  for (const action of actions) {
    const type = String((action && action.type) || '').toLowerCase()
    try {
      if (type === 'move') results.push(await move(action))
      else if (type === 'click') results.push(await click(action))
      else if (type === 'scroll') results.push(await scroll(action))
      else if (type === 'type') results.push(await typeText(action))
      else if (type === 'key') results.push(await keyCombo(action))
      else if (type === 'drag') results.push(await drag(action))
      else if (type === 'wait') {
        const ms = Math.max(0, Math.min(5000, Math.round(Number(action.ms) || 500)))
        await new Promise((resolve) => setTimeout(resolve, ms))
        results.push({ ok: true, waited: ms })
      } else {
        results.push({ ok: false, error: 'unknown action: ' + type })
        break
      }
      const last = results[results.length - 1]
      if (last && last.ok === false) break
    } catch (error) {
      results.push({ ok: false, error: error && error.message ? error.message : String(error) })
      break
    }
  }
  return { ok: true, results }
}

async function closeApp(args) {
  return atspi(args, 'close_window')
}

async function drag(args) {
  if (args.x1 === undefined || args.y1 === undefined || args.x2 === undefined || args.y2 === undefined) {
    throw new Error('drag needs x1, y1, x2 and y2')
  }
  const from = pointToDevice(args.x1, args.y1)
  const to = pointToDevice(args.x2, args.y2)
  const button = ['left', 'right', 'middle'].includes(String(args.button)) ? String(args.button) : 'left'
  await send({ op: 'drag', x1: from.ax, y1: from.ay, x2: to.ax, y2: to.ay, button })
  lastPointer = { x: to.px, y: to.py }
  return { ok: true, from: { x: from.px, y: from.py }, to: lastPointer, button }
}

async function scroll(args) {
  let pointer = { ...lastPointer }
  if (args.x !== undefined || args.y !== undefined) {
    if (args.x === undefined || args.y === undefined) {
      throw new Error('scroll needs both x and y when moving first')
    }
    pointer = await moveTo(args.x, args.y)
  }
  const dy = Math.round(Number(args.dy) || 0)
  const dx = Math.round(Number(args.dx) || 0)
  if (!dy && !dx) throw new Error('scroll needs dy and/or dx')
  await send({ op: 'scroll', dy, dx })
  return { ok: true, pointer, dy, dx }
}

async function typeText(args) {
  const text = typeof args.text === 'string' ? args.text : ''
  if (!text) throw new Error('type needs text')
  const result = await send({ op: 'type', text })
  return {
    ok: true,
    typed: result.typed,
    skipped: result.skipped || '',
    pointer: { ...lastPointer },
  }
}

async function keyCombo(args) {
  const key = typeof args.key === 'string' ? args.key.trim() : ''
  if (!key) throw new Error('key needs a key or combo, e.g. "ctrl+s"')
  // These close whatever window has focus, and that is usually Struct itself.
  const normalized = key.toLowerCase().replace(/\s+/g, '')
  if (/(alt\+f4|ctrl\+q|super\+q)/.test(normalized)) {
    throw new Error(
      'Refusing to send a window-closing shortcut: Struct has focus and would close itself. Target the other app by name (e.g. pkill -f chrome) or ask the user to close it.',
    )
  }
  await send({ op: 'key', key })
  return { ok: true, key, pointer: { ...lastPointer } }
}

async function ensureShotDir() {
  const dir = join(electron().app.getPath('temp'), 'struct-screenshots')
  await mkdir(dir, { recursive: true })
  return dir
}

async function screenshot(args = {}) {
  const { desktopCapturer } = electron()
  const layout = screenLayout()
  const requested = Number(args.display)
  const display =
    Number.isInteger(requested) && layout.displays[requested]
      ? layout.displays[requested]
      : layout.primary
  const displayIndex = Math.max(0, layout.displays.indexOf(display))
  const maxWidth = clamp(
    Math.round(Number(args.maxWidth) || 1400),
    320,
    MAX_CAPTURE_WIDTH,
  )
  const format = args.format === 'png' ? 'png' : 'jpeg'
  const scale = display.scaleFactor || 1
  const thumbnailSize = {
    width: Math.max(1, Math.round(display.bounds.width * scale)),
    height: Math.max(1, Math.round(display.bounds.height * scale)),
  }

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize,
    fetchWindowIcons: false,
  })
  if (!sources.length) throw new Error('No screen capture source is available')
  const source =
    sources.find((s) => String(s.display_id) === String(display.id)) || sources[0]

  let image = source.thumbnail
  const original = image.getSize()
  if (original.width > maxWidth) {
    image = image.resize({ width: maxWidth, quality: 'good' })
  }
  const size = image.getSize()
  const buffer = format === 'png' ? image.toPNG() : image.toJPEG(82)
  // Small preview for the activity feed. Keeping the full-resolution payload
  // out of the persisted activity data keeps long sessions small.
  const thumb = size.width > 480 ? image.resize({ width: 480, quality: 'good' }) : image
  const thumbBuffer = thumb.toJPEG(72)
  const ext = format === 'png' ? 'png' : 'jpg'
  // Live-view frames pass save:false so they never hit the disk.
  const save = args.save !== false
  const path = !save
    ? null
    : typeof args.path === 'string' && args.path.trim()
      ? args.path
      : join(await ensureShotDir(), `shot-${Date.now()}.${ext}`)
  if (path) {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, buffer)
  }
  const mime = format === 'png' ? 'image/png' : 'image/jpeg'

  return {
    ok: true,
    path,
    width: size.width,
    height: size.height,
    mime,
    dataUrl: `data:${mime};base64,${buffer.toString('base64')}`,
    thumbUrl: `data:image/jpeg;base64,${thumbBuffer.toString('base64')}`,
    display: displayInfo(display, displayIndex, layout.primary.id),
    pointer: { ...lastPointer },
    capturedAt: new Date().toISOString(),
    note:
      (path ? `Screenshot saved to ${path}. ` : '') + `This image is ${size.width}x${size.height} pixels, ` +
      `but display ${displayIndex} is ${display.bounds.width}x${display.bounds.height} at origin ` +
      `(${display.bounds.x},${display.bounds.y}). The image may be downscaled: to convert a point ` +
      `seen at image pixel (ix,iy) to real screen coordinates, compute ` +
      `x = ${display.bounds.x} + ix * ${(display.bounds.width / size.width).toFixed(3)} and ` +
      `y = ${display.bounds.y} + iy * ${(display.bounds.height / size.height).toFixed(3)}. ` +
      `Do NOT use image pixels directly as screen coordinates unless the sizes match. ` +
      `Pointer is at screen (${lastPointer.x},${lastPointer.y}).`,
  }
}

function resolveAppTarget(value) {
  if (value.startsWith('~')) return join(homedir(), value.slice(1))
  return value
}

async function openApp(args, display) {
  const appName = String(args.app || args.command || '').trim()
  if (!appName) throw new Error('open_app needs an application name or path')

  const rawArgs = Array.isArray(args.args) ? args.args.map((v) => String(v)) : []
  const looksLikePathOrUrl =
    /^[a-z][a-z0-9+.-]*:\/\//i.test(appName) ||
    appName.startsWith('/') ||
    appName.startsWith('~') ||
    appName.startsWith('./') ||
    appName.startsWith('../')
  const useOpener = looksLikePathOrUrl || args.openWithDefault === true

  if (display && useOpener) {
    throw new Error(
      'On an isolated virtual desktop, launch an application binary directly ' +
        '(for example app="firefox", args=["https://example.com"]) instead of ' +
        'opening a URI or file with the desktop opener.',
    )
  }

  let bin = appName
  let spawnArgs = rawArgs
  if (useOpener) {
    if (process.platform === 'darwin') bin = 'open'
    else if (process.platform === 'win32') bin = 'explorer.exe'
    else bin = 'xdg-open'
    spawnArgs = [resolveAppTarget(appName)]
  }

  let child
  try {
    child = spawn(bin, spawnArgs, {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: false,
      ...(display
        ? {
            env: {
              ...process.env,
              DISPLAY: display,
              // Force X11. Without this a GTK/Qt/Firefox app on a Wayland
              // host can attach to the user's compositor and open there.
              WAYLAND_DISPLAY: '',
              XDG_SESSION_TYPE: 'x11',
              GDK_BACKEND: 'x11',
              QT_QPA_PLATFORM: 'xcb',
              SDL_VIDEODRIVER: 'x11',
              MOZ_ENABLE_WAYLAND: '0',
            },
          }
        : {}),
    })
  } catch (error) {
    throw new Error(
      `Could not launch "${appName}": ${
        error instanceof Error ? error.message : String(error)
      }`,
    )
  }

  let stdout = ''
  let stderr = ''
  child.stdout?.setEncoding('utf8')
  child.stderr?.setEncoding('utf8')
  child.stdout?.on('data', (chunk) => {
    stdout = (stdout + chunk).slice(-4000)
  })
  child.stderr?.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4000)
  })

  const outcome = await new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => {
      // A GUI app keeps running after the probe window. Drop the log listeners
      // and unref the stdio handles so a chatty app cannot grow Struct's memory
      // or keep the process alive after the user quits.
      try {
        child.stdout?.removeAllListeners('data')
        child.stderr?.removeAllListeners('data')
        child.stdout?.unref?.()
        child.stderr?.unref?.()
      } catch {
        /* streams already closed */
      }
      try {
        child.unref()
      } catch {
        /* already unref'd */
      }
      finish({ running: true })
    }, APP_START_WAIT_MS)
    child.once('error', (error) => finish({ error }))
    child.once('exit', (code, signal) => finish({ exitCode: code, signal }))
  })

  if (outcome.error) {
    const code = outcome.error.code
    const installed = suggestGuiApps()
    const hint =
      code === 'ENOENT'
        ? `"${bin}" was not found. Use an installed command name, or pass the full path to the application.${
            installed.length ? ` Installed GUI apps here: ${installed.join(', ')}.` : ''
          }`
        : `Failed to launch "${appName}": ${outcome.error.message}`
    throw new Error(hint)
  }

  const failed =
    typeof outcome.exitCode === 'number' &&
    outcome.exitCode !== 0 &&
    !outcome.running
  if (failed) {
    throw new Error(
      `"${appName}" exited with code ${outcome.exitCode}` +
        (stderr.trim() ? `:\n${stderr.trim()}` : ''),
    )
  }

  return {
    ok: true,
    app: appName,
    args: spawnArgs,
    pid: child.pid,
    running: outcome.running === true,
    exitCode: outcome.exitCode,
    stdout: stdout.trim() || undefined,
    stderr: stderr.trim() || undefined,
  }
}

/* ── Virtual desktops (Xvfb + XTEST) ─────────────────────────────────────── */

/**
 * Each virtual desktop is its own Xvfb server with a private pointer and
 * keyboard, driven by electron/x11Input.py. This is what makes a "swarm" of
 * desktop agents possible: agent A can drag a slider on :90 while agent B
 * clicks a button on :91 without either one moving the user's real cursor.
 */

const virtualDesktops = new Map() // ":90" -> desktop record
const virtualHelpers = new Map() // ":90" -> helper state
let x11Script = null
let x11Dir = null
let nextDisplayNumber = 90

/** Lightweight window managers, best first. One is started when available so
 *  the bare X server behaves like a desktop (windows map, focus works). */
const WM_CANDIDATES = [
  'openbox',
  'fluxbox',
  'icewm',
  'metacity',
  'xfwm4',
  'matchbox-window-manager',
  'jwm',
  'twm',
]

/** Common GUI binaries offered as launch suggestions when one is missing. */
const GUI_APP_CANDIDATES = [
  'xterm',
  'xeyes',
  'firefox',
  'chromium',
  'chromium-browser',
  'google-chrome',
  'code',
  'nautilus',
  'thunar',
  'gedit',
  'konsole',
  'gnome-terminal',
]

function findExecutable(name) {
  const separator = process.platform === 'win32' ? ';' : ':'
  for (const dir of String(process.env.PATH || '').split(separator)) {
    if (!dir) continue
    try {
      if (existsSync(join(dir, name))) return join(dir, name)
    } catch {
      /* unreadable PATH entry */
    }
  }
  return null
}

function findWindowManager() {
  for (const candidate of WM_CANDIDATES) {
    if (findExecutable(candidate)) return candidate
  }
  return null
}

/** Panels/taskbars that complete the "traditional desktop" look. */
const PANEL_CANDIDATES = ['tint2', 'xfce4-panel', 'lxpanel', 'polybar', 'plank']

function findPanel() {
  for (const candidate of PANEL_CANDIDATES) {
    if (findExecutable(candidate)) return candidate
  }
  return null
}

/** Count only app processes that are still alive, and prune dead pids. */
function liveAppCount(record) {
  for (const pid of [...record.apps]) {
    try {
      process.kill(pid, 0)
    } catch {
      record.apps.delete(pid)
    }
  }
  return record.apps.size
}

function suggestGuiApps() {
  return GUI_APP_CANDIDATES.filter((name) => findExecutable(name)).slice(0, 6)
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function reserveDisplayNumber() {
  for (let i = 0; i < 100; i++) {
    const n = nextDisplayNumber++
    if (!existsSync(`/tmp/.X11-unix/X${n}`) && !existsSync(`/tmp/.X${n}-lock`)) return n
  }
  throw new Error('No free X display number is available for a virtual desktop')
}

async function ensureX11Script() {
  if (x11Script) return x11Script
  const source = await readFile(join(__dirname, 'x11Input.py'), 'utf8')
  x11Dir = await mkdtemp(join(tmpdir(), 'struct-x11-input-'))
  x11Script = join(x11Dir, 'x11Input.py')
  await writeFile(x11Script, source, { mode: 0o700 })
  await chmod(x11Script, 0o700).catch(() => {})
  return x11Script
}

function failVirtualHelper(state, error) {
  if (state.closing) return
  state.closing = true
  state.error = error instanceof Error ? error.message : String(error)
  if (state.hello) {
    const { reject, timer } = state.hello
    clearTimeout(timer)
    state.hello = null
    reject(error)
  }
  if (state.pending) {
    const { reject, timer } = state.pending
    clearTimeout(timer)
    state.pending = null
    reject(error)
  }
  if (virtualHelpers.get(state.display) === state) virtualHelpers.delete(state.display)
  try {
    state.child?.kill()
  } catch {
    /* already gone */
  }
}

function startX11Helper(display) {
  const existing = virtualHelpers.get(display)
  if (existing && !existing.closing) return existing.ready

  const state = {
    display,
    child: null,
    ready: null,
    hello: null,
    pending: null,
    buffer: '',
    stderr: '',
    closing: false,
    error: '',
    queue: Promise.resolve(),
    width: 0,
    height: 0,
  }
  virtualHelpers.set(display, state)

  state.ready = (async () => {
    const script = await ensureX11Script()
    const python = process.env.STRUCT_PYTHON || 'python3'
    let child
    try {
      child = spawn(python, [script, '--display', display], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (error) {
      throw new Error(
        `Could not start the virtual input helper (${python}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
    state.child = child
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      state.buffer += chunk
      drain(state)
    })
    child.stderr.on('data', (chunk) => {
      state.stderr = (state.stderr + chunk).slice(-4000)
    })
    child.on('error', (error) => {
      const hint =
        error && error.code === 'ENOENT'
          ? `Python 3 was not found (tried "${python}"). Install python3 or set STRUCT_PYTHON.`
          : `Virtual input helper failed: ${
              error instanceof Error ? error.message : String(error)
            }`
      failVirtualHelper(state, new Error(hint))
    })
    child.on('exit', (code, signal) => {
      if (state.closing) return
      const detail = state.stderr.trim()
      failVirtualHelper(
        state,
        new Error(
          `Virtual input helper exited (${code ?? signal ?? 'unknown'})${detail ? `: ${detail}` : ''}`,
        ),
      )
    })

    const hello = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        state.hello = null
        const error = new Error('Virtual input helper did not become ready in time')
        failVirtualHelper(state, error)
        reject(error)
      }, 8000)
      state.hello = { resolve, reject, timer }
    })
    state.width = Number(hello.width) || 0
    state.height = Number(hello.height) || 0
    return state
  })()

  state.ready.catch(() => {
    if (virtualHelpers.get(display) === state) virtualHelpers.delete(display)
  })
  return state.ready
}

function sendVirtual(display, command, timeoutMs = 20000) {
  return startX11Helper(display).then((state) => {
    const task = state.queue.then(
      () =>
        new Promise((resolve, reject) => {
          if (state.closing) {
            reject(new Error(state.error || 'Virtual input helper is not running'))
            return
          }
          const timer = setTimeout(() => {
            if (state.pending) state.pending = null
            reject(new Error('Virtual input helper command timed out'))
            try {
              state.child?.kill()
            } catch {
              /* already gone */
            }
          }, timeoutMs)
          state.pending = { resolve, reject, timer }
          try {
            state.child.stdin.write(`${JSON.stringify(command)}\n`, (error) => {
              if (!error) return
              if (state.pending) {
                clearTimeout(timer)
                state.pending = null
                reject(error)
              }
            })
          } catch (error) {
            clearTimeout(timer)
            state.pending = null
            reject(error)
          }
        }),
    )
    state.queue = task.then(
      () => undefined,
      () => undefined,
    )
    return task
  })
}

async function waitForDisplay(number, timeoutMs = 9000, onError) {
  const socket = `/tmp/.X11-unix/X${number}`
  const deadline = Date.now() + timeoutMs
  while (!existsSync(socket)) {
    if (onError) {
      const error = onError()
      if (error) throw error
    }
    if (Date.now() > deadline) throw new Error('Xvfb did not create its display socket in time')
    await delay(60)
  }
  // Give the server a beat to finish initialising before the helper connects.
  await delay(80)
}

function requireVirtual(args) {
  const id = String(args.id || args.display || '').trim()
  const record = virtualDesktops.get(id)
  if (!record) throw new Error(`Virtual desktop "${id || '(none)'}" is not running.`)
  return record
}

async function virtualStart(args = {}) {
  if (!IS_LINUX) {
    throw new Error('Virtual desktops are currently implemented for Linux (Xvfb + XTEST).')
  }
  const width = clamp(Math.round(Number(args.width) || 1280), 320, 2560)
  const height = clamp(Math.round(Number(args.height) || 800), 240, 1600)
  const number = reserveDisplayNumber()
  const display = `:${number}`
  const record = {
    id: display,
    number,
    display,
    width,
    height,
    child: null,
    stderr: '',
    spawnError: null,
    pointer: { x: 0, y: 0 },
    apps: new Set(),
    windowManager: null,
    panel: null,
    stopping: false,
    spawnedAt: Date.now(),
  }
  virtualDesktops.set(display, record)

  let child
  try {
    child = spawn(
      'Xvfb',
      [display, '-screen', '0', `${width}x${height}x24`, '-ac', '-nolisten', 'tcp'],
      { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
    )
  } catch (error) {
    virtualDesktops.delete(display)
    throw new Error(
      `Could not launch Xvfb: ${error instanceof Error ? error.message : String(error)}. ` +
        'Install it with "sudo apt install xvfb".',
    )
  }
  record.child = child
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    record.stderr = (record.stderr + chunk).slice(-4000)
  })
  child.on('error', (error) => {
    record.spawnError = error
  })
  child.on('exit', (code, signal) => {
    if (record.stopping) return
    if (virtualDesktops.get(display) === record) virtualDesktops.delete(display)
    const state = virtualHelpers.get(display)
    if (state) {
      failVirtualHelper(
        state,
        new Error(
          `Xvfb ${display} exited (${code ?? signal ?? 'unknown'})${
            record.stderr.trim() ? `: ${record.stderr.trim()}` : ''
          }`,
        ),
      )
    }
  })

  try {
    await waitForDisplay(number, 9000, () => record.spawnError)
    const state = await startX11Helper(display)
    record.width = state.width || width
    record.height = state.height || height

    // Give the desktop a window manager when one is installed: without it
    // windows open unfocused and unmanaged, which is what pushes agents into
    // shell workarounds.
    const wm = findWindowManager()
    if (wm) {
      try {
        const wmChild = spawn(wm, [], {
          detached: true,
          stdio: 'ignore',
          env: { ...process.env, DISPLAY: display, WAYLAND_DISPLAY: '' },
        })
        wmChild.on('error', () => {})
        wmChild.unref()
        record.windowManager = { name: wm, pid: wmChild.pid }
      } catch {
        /* optional: the desktop still works without one */
      }
    }

    // A panel/taskbar makes the screen read as a desktop instead of a void.
    const panel = findPanel()
    if (panel) {
      try {
        const panelChild = spawn(panel, [], {
          detached: true,
          stdio: 'ignore',
          env: { ...process.env, DISPLAY: display, WAYLAND_DISPLAY: '' },
        })
        panelChild.on('error', () => {})
        panelChild.unref()
        record.panel = { name: panel, pid: panelChild.pid }
      } catch {
        /* optional */
      }
    }
  } catch (error) {
    await virtualStop({ id: display }).catch(() => {})
    const spawnError = record.spawnError
    const reason = spawnError
      ? `${spawnError.message}${
          spawnError.code === 'ENOENT'
            ? ' — install it with "sudo apt install xvfb"'
            : ''
        }`
      : error instanceof Error
        ? error.message
        : String(error)
    const stderr = record.stderr.trim()
    throw new Error(
      `Could not start the virtual desktop: ${reason}${stderr ? `\n${stderr}` : ''}`,
    )
  }

  return {
    ok: true,
    id: display,
    display,
    width: record.width,
    height: record.height,
    backend: 'xvfb',
  }
}

async function virtualStop(args = {}) {
  const id = String(args.id || args.display || '').trim()
  const record = virtualDesktops.get(id)
  const state = virtualHelpers.get(id)

  if (state) {
    state.closing = true
    try {
      state.child?.stdin.write('{"op":"quit"}\n')
    } catch {
      /* already gone */
    }
    const child = state.child
    setTimeout(() => {
      try {
        child?.kill('SIGTERM')
      } catch {
        /* already gone */
      }
    }, 200).unref?.()
    virtualHelpers.delete(id)
  }

  if (record) {
    record.stopping = true
    if (record.windowManager) {
      try {
        process.kill(-record.windowManager.pid, 'SIGTERM')
      } catch {
        try {
          process.kill(record.windowManager.pid, 'SIGTERM')
        } catch {
          /* already gone */
        }
      }
      record.windowManager = null
    }
    if (record.panel) {
      try {
        process.kill(-record.panel.pid, 'SIGTERM')
      } catch {
        try {
          process.kill(record.panel.pid, 'SIGTERM')
        } catch {
          /* already gone */
        }
      }
      record.panel = null
    }
    for (const pid of record.apps) {
      try {
        process.kill(-pid, 'SIGTERM')
      } catch {
        try {
          process.kill(pid, 'SIGTERM')
        } catch {
          /* already gone */
        }
      }
    }
    record.apps.clear()
    const child = record.child
    try {
      child?.kill('SIGTERM')
    } catch {
      /* already gone */
    }
    setTimeout(() => {
      try {
        child?.kill('SIGKILL')
      } catch {
        /* already gone */
      }
    }, 700).unref?.()
    virtualDesktops.delete(id)
  }

  return { ok: true, id, stopped: Boolean(record || state) }
}

async function virtualInfo(record) {
  // Ask the X server for the live pointer so viewers show the real cursor
  // position, not just the last position our own tools commanded.
  try {
    const live = await sendVirtual(record.display, { op: 'info' }, 4000)
    if (Number.isFinite(live.x) && Number.isFinite(live.y)) {
      record.pointer = { x: live.x, y: live.y }
    }
  } catch {
    /* keep the last known pointer */
  }
  const bounds = { x: 0, y: 0, width: record.width, height: record.height }
  return {
    ok: true,
    platform: process.platform,
    backend: 'xvfb',
    virtual: true,
    display: record.display,
    capabilities: {
      screenshot: true,
      pointer: true,
      keyboard: true,
      openApp: true,
      absolutePointer: true,
    },
    pointer: { ...record.pointer },
    windowManager: record.windowManager ? record.windowManager.name : null,
    panel: record.panel ? record.panel.name : null,
    screen: { x: 0, y: 0, width: record.width, height: record.height },
    displays: [
      {
        index: 0,
        id: record.display,
        label: `Virtual desktop ${record.display}`,
        bounds,
        workArea: bounds,
        scaleFactor: 1,
        primary: true,
      },
    ],
    notes:
      `This is an isolated virtual desktop (${record.display}, ` +
      `${record.width}x${record.height}). It has its own pointer and windows; ` +
      "nothing here touches the user's real screen.",
  }
}

async function virtualMoveTo(record, x, y) {
  const nx = Number(x)
  const ny = Number(y)
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    throw new Error('Pointer coordinates must be finite numbers')
  }
  const px = clamp(Math.round(nx), 0, record.width - 1)
  const py = clamp(Math.round(ny), 0, record.height - 1)
  await sendVirtual(record.display, { op: 'move', x: px, y: py })
  record.pointer = { x: px, y: py }
  return record.pointer
}

async function virtualMove(record, args) {
  const pointer = await virtualMoveTo(record, args.x, args.y)
  return { ok: true, pointer }
}

async function virtualClick(record, args) {
  let pointer = { ...record.pointer }
  if (args.x !== undefined || args.y !== undefined) {
    if (args.x === undefined || args.y === undefined) {
      throw new Error('click needs both x and y, or neither')
    }
    pointer = await virtualMoveTo(record, args.x, args.y)
  }
  const button = ['left', 'right', 'middle'].includes(String(args.button))
    ? String(args.button)
    : 'left'
  const count = clamp(Math.round(Number(args.count) || 1), 1, 3)
  await sendVirtual(record.display, { op: 'click', button, count })
  return { ok: true, pointer, button, count }
}

async function virtualScroll(record, args) {
  let pointer = { ...record.pointer }
  if (args.x !== undefined || args.y !== undefined) {
    if (args.x === undefined || args.y === undefined) {
      throw new Error('scroll needs both x and y when moving first')
    }
    pointer = await virtualMoveTo(record, args.x, args.y)
  }
  const dy = Math.round(Number(args.dy) || 0)
  const dx = Math.round(Number(args.dx) || 0)
  if (!dy && !dx) throw new Error('scroll needs dy and/or dx')
  await sendVirtual(record.display, { op: 'scroll', dy, dx })
  return { ok: true, pointer, dy, dx }
}

async function virtualType(record, args) {
  const text = typeof args.text === 'string' ? args.text : ''
  if (!text) throw new Error('type needs text')
  const result = await sendVirtual(record.display, { op: 'type', text })
  return {
    ok: true,
    typed: result.typed,
    skipped: result.skipped || '',
    pointer: { ...record.pointer },
  }
}

async function virtualKey(record, args) {
  const key = typeof args.key === 'string' ? args.key.trim() : ''
  if (!key) throw new Error('key needs a key or combo, e.g. "ctrl+s"')
  await sendVirtual(record.display, { op: 'key', key })
  return { ok: true, key, pointer: { ...record.pointer } }
}

async function virtualScreenshot(record, args = {}) {
  const result = await sendVirtual(record.display, { op: 'screenshot' }, 25000)
  if (!result.png) throw new Error('The virtual desktop returned an empty screenshot')
  // The helper queries the live X pointer while capturing, so keep our
  // record in sync even when an app (not the agent) moved the cursor.
  if (Number.isFinite(result.x) && Number.isFinite(result.y)) {
    record.pointer = { x: result.x, y: result.y }
  }

  const { nativeImage } = electron()
  let image = nativeImage.createFromBuffer(Buffer.from(result.png, 'base64'))
  if (image.isEmpty()) throw new Error('The virtual desktop screenshot could not be decoded')

  const maxWidth = clamp(
    Math.round(Number(args.maxWidth) || 1400),
    320,
    MAX_CAPTURE_WIDTH,
  )
  const format = args.format === 'png' ? 'png' : 'jpeg'
  const original = image.getSize()
  if (original.width > maxWidth) {
    image = image.resize({ width: maxWidth, quality: 'good' })
  }
  const size = image.getSize()
  const buffer = format === 'png' ? image.toPNG() : image.toJPEG(82)
  const thumb = size.width > 480 ? image.resize({ width: 480, quality: 'good' }) : image
  const thumbBuffer = thumb.toJPEG(72)

  const ext = format === 'png' ? 'png' : 'jpg'
  const path =
    typeof args.path === 'string' && args.path.trim()
      ? args.path
      : join(await ensureShotDir(), `virtual-${record.number}-${Date.now()}.${ext}`)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, buffer)
  const mime = format === 'png' ? 'image/png' : 'image/jpeg'

  return {
    ok: true,
    path,
    width: size.width,
    height: size.height,
    mime,
    dataUrl: `data:${mime};base64,${buffer.toString('base64')}`,
    thumbUrl: `data:image/jpeg;base64,${thumbBuffer.toString('base64')}`,
    display: {
      index: 0,
      id: record.display,
      label: `Virtual desktop ${record.display}`,
      bounds: { x: 0, y: 0, width: record.width, height: record.height },
      workArea: { x: 0, y: 0, width: record.width, height: record.height },
      scaleFactor: 1,
      primary: true,
    },
    pointer: { ...record.pointer },
    capturedAt: new Date().toISOString(),
    note:
      `Screenshot of isolated virtual desktop ${record.display} saved to ${path}. ` +
      `This image is ${size.width}x${size.height} pixels; the real desktop is ` +
      `${record.width}x${record.height} at origin (0,0). To convert a point seen at image ` +
      `pixel (ix,iy) to desktop coordinates, compute x = ix * ${(record.width / size.width).toFixed(3)} ` +
      `and y = iy * ${(record.height / size.height).toFixed(3)}. Do NOT use image pixels directly ` +
      `as desktop coordinates unless the sizes match. Pointer is at (${record.pointer.x},${record.pointer.y}).`,
  }
}

async function virtualOpenApp(record, args) {
  const result = await openApp(args, record.display)
  if (result.pid) record.apps.add(result.pid)
  return result
}

/**
 * One live-view frame: capture, downscale and JPEG-encode without touching
 * disk. The viewer polls this a few times a second and overlays the pointer,
 * so the headless Xvfb desktop is watchable while agents work on it.
 */
async function virtualFrame(record, args = {}) {
  const result = await sendVirtual(record.display, { op: 'screenshot' }, 25000)
  if (!result.png) throw new Error('The virtual desktop returned an empty frame')
  if (Number.isFinite(result.x) && Number.isFinite(result.y)) {
    record.pointer = { x: result.x, y: result.y }
  }

  const { nativeImage } = electron()
  let image = nativeImage.createFromBuffer(Buffer.from(result.png, 'base64'))
  if (image.isEmpty()) throw new Error('The virtual desktop frame could not be decoded')
  const maxWidth = clamp(Math.round(Number(args.maxWidth) || 960), 320, 1920)
  if (image.getSize().width > maxWidth) {
    image = image.resize({ width: maxWidth, quality: 'good' })
  }
  const size = image.getSize()
  const buffer = image.toJPEG(clamp(Math.round(Number(args.quality) || 70), 40, 90))

  return {
    ok: true,
    display: record.display,
    width: size.width,
    height: size.height,
    mime: 'image/jpeg',
    dataUrl: `data:image/jpeg;base64,${buffer.toString('base64')}`,
    pointer: { ...record.pointer },
    desktop: { width: record.width, height: record.height },
    apps: liveAppCount(record),
    capturedAt: Date.now(),
  }
}

/* ── Router ───────────────────────────────────────────────────────────────── */

async function invoke(command, args = {}) {
  const a = args && typeof args === 'object' ? args : {}
  switch (command) {
    case 'computer_info':
      return info()
    case 'computer_screenshot':
      return screenshot(a)
    case 'computer_move':
      return move(a)
    case 'computer_click':
      return click(a)
    case 'computer_sequence':
      return sequence(a)
    case 'virtual_sequence':
      throw new Error('Sequences are not available on virtual desktops yet.')
    case 'computer_close_app':
      return closeApp(a)
    case 'virtual_close_app':
      throw new Error('Closing windows is not available on virtual desktops yet.')
    case 'computer_ui_tree':
      return uiTree(a)
    case 'computer_click_element':
      return clickElement(a)
    case 'virtual_ui_tree':
    case 'virtual_click_element':
      throw new Error('The accessibility tree is not scoped to virtual desktops; use screenshots there.')
    case 'computer_drag':
      return drag(a)
    case 'virtual_drag':
      throw new Error('Dragging is not available on virtual desktops yet; use virtual_move and virtual_click.')
    case 'computer_scroll':
      return scroll(a)
    case 'computer_type':
      return typeText(a)
    case 'computer_key':
      return keyCombo(a)
    case 'computer_open_app':
      return openApp(a)
    case 'virtual_start':
      return virtualStart(a)
    case 'virtual_stop':
      return virtualStop(a)
    case 'virtual_list':
      return {
        ok: true,
        desktops: Array.from(virtualDesktops.values()).map((r) => ({
          id: r.id,
          width: r.width,
          height: r.height,
          pointer: { ...r.pointer },
          apps: liveAppCount(r),
          windowManager: r.windowManager ? r.windowManager.name : null,
          panel: r.panel ? r.panel.name : null,
        })),
      }
    case 'virtual_info':
      return virtualInfo(requireVirtual(a))
    case 'virtual_screenshot':
      return virtualScreenshot(requireVirtual(a), a)
    case 'virtual_frame':
      return virtualFrame(requireVirtual(a), a)
    case 'virtual_move':
      return virtualMove(requireVirtual(a), a)
    case 'virtual_click':
      return virtualClick(requireVirtual(a), a)
    case 'virtual_scroll':
      return virtualScroll(requireVirtual(a), a)
    case 'virtual_type':
      return virtualType(requireVirtual(a), a)
    case 'virtual_key':
      return virtualKey(requireVirtual(a), a)
    case 'virtual_open_app':
      return virtualOpenApp(requireVirtual(a), a)
    default:
      throw new Error(`Unknown computer command: ${command}`)
  }
}

module.exports = { invoke, shutdown }

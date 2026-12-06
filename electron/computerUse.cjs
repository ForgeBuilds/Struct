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
      ? 'Pointer coordinates are global screen pixels. Screenshots are per display; add the display origin to image coordinates before clicking on secondary displays.'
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
  const path =
    typeof args.path === 'string' && args.path.trim()
      ? args.path
      : join(await ensureShotDir(), `shot-${Date.now()}.${ext}`)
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
    display: displayInfo(display, displayIndex, layout.primary.id),
    pointer: { ...lastPointer },
    capturedAt: new Date().toISOString(),
    note:
      `Screenshot saved to ${path}. Image coordinates are relative to display ` +
      `${displayIndex} (origin ${display.bounds.x},${display.bounds.y}). ` +
      `Pointer is at ${lastPointer.x},${lastPointer.y}.`,
  }
}

function resolveAppTarget(value) {
  if (value.startsWith('~')) return join(homedir(), value.slice(1))
  return value
}

async function openApp(args) {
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
    const hint =
      code === 'ENOENT'
        ? `"${bin}" was not found. Use an installed command name, or pass the full path to the application.`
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
    case 'computer_scroll':
      return scroll(a)
    case 'computer_type':
      return typeText(a)
    case 'computer_key':
      return keyCombo(a)
    case 'computer_open_app':
      return openApp(a)
    default:
      throw new Error(`Unknown computer command: ${command}`)
  }
}

module.exports = { invoke, shutdown }

/*
 * Live-view bridge for virtual desktops.
 *
 * Xvfb has no window you can watch, so we mirror it: x11vnc exports the
 * display over RFB (TCP), and a tiny WebSocket↔TCP proxy lets the renderer's
 * noVNC client speak to it (browsers cannot open raw TCP). Everything binds
 * to 127.0.0.1; the VNC server is started with -localhost and no password,
 * so nothing is reachable from outside this machine.
 */
'use strict'

const { spawn } = require('node:child_process')
const net = require('node:net')
const { WebSocketServer } = require('ws')

const sessions = new Map() // display -> { child, wss, vncPort, wsPort }

/** Ask the OS for a free localhost port. */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function waitForPort(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const probe = () => {
      const socket = net.connect({ host: '127.0.0.1', port })
      socket.once('connect', () => {
        socket.destroy()
        resolve()
      })
      socket.once('error', () => {
        socket.destroy()
        if (Date.now() > deadline) reject(new Error(`x11vnc did not open port ${port} in time`))
        else setTimeout(probe, 120)
      })
    }
    probe()
  })
}

/** WebSocket↔TCP shim: one VNC connection per WebSocket. */
function startProxy(wsPort, vncPort) {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: wsPort })
  wss.on('connection', (socket) => {
    const target = net.connect({ host: '127.0.0.1', port: vncPort })
    target.on('data', (chunk) => {
      if (socket.readyState === socket.OPEN) socket.send(chunk, { binary: true })
    })
    socket.on('message', (data) => {
      if (!target.destroyed) target.write(data)
    })
    const close = () => {
      try {
        socket.close()
      } catch {
        /* already closed */
      }
      target.destroy()
    }
    socket.on('close', close)
    socket.on('error', close)
    target.on('close', close)
    target.on('error', close)
  })
  return wss
}

/**
 * Start mirroring a virtual display. Resolves to the WebSocket URL the
 * renderer's noVNC client connects to.
 */
async function start(args = {}) {
  if (process.platform !== 'linux') {
    throw new Error('VNC mirroring is only supported on Linux.')
  }
  const display = String(args.id || args.display || '').trim()
  if (!display) throw new Error('vnc_start needs the virtual desktop id (e.g. ":90")')

  const existing = sessions.get(display)
  if (existing) {
    return { ok: true, display, wsUrl: `ws://127.0.0.1:${existing.wsPort}`, reused: true }
  }

  const vncPort = await freePort()
  const wsPort = await freePort()

  const child = spawn(
    'x11vnc',
    [
      '-display', display,
      '-rfbport', String(vncPort),
      '-localhost',
      '-forever',
      '-shared',
      '-nopw',
      '-quiet',
      '-noipv6',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  )

  let stderr = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-2000)
  })

  const spawnFailure = new Promise((_, reject) => {
    child.once('error', (error) => {
      reject(
        error && error.code === 'ENOENT'
          ? new Error('x11vnc is not installed. Install it with "sudo apt install x11vnc".')
          : error,
      )
    })
  })

  try {
    await Promise.race([waitForPort(vncPort, 8000), spawnFailure])
  } catch (error) {
    try {
      child.kill()
    } catch {
      /* already gone */
    }
    const detail = stderr.trim()
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}${detail ? `\n${detail}` : ''}`,
    )
  }

  const wss = startProxy(wsPort, vncPort)
  await new Promise((resolve, reject) => {
    wss.once('error', reject)
    if (wss.address()) resolve(undefined)
    else wss.once('listening', () => resolve(undefined))
  })

  sessions.set(display, { child, wss, vncPort, wsPort })
  child.on('exit', () => {
    const session = sessions.get(display)
    if (session && session.wss === wss) {
      sessions.delete(display)
      try {
        wss.close()
      } catch {
        /* already closed */
      }
    }
  })

  return { ok: true, display, wsUrl: `ws://127.0.0.1:${wsPort}`, vncPort }
}

/** Stop mirroring a display (or all displays when no id is given). */
function stop(args = {}) {
  const display = String(args.id || args.display || '').trim()
  const targets = display ? [display] : [...sessions.keys()]
  for (const target of targets) {
    const session = sessions.get(target)
    if (!session) continue
    sessions.delete(target)
    try {
      session.wss.close()
    } catch {
      /* already closed */
    }
    try {
      session.child.kill()
    } catch {
      /* already gone */
    }
  }
  return { ok: true }
}

function shutdown() {
  stop({})
}

module.exports = { start, stop, shutdown, startProxy }

/*
 * Machine scan for MCP servers that does NOT depend on any app's config file.
 *
 * - Lists MCP-capable apps installed on the machine (path detection only).
 * - Lists package runners that can start MCP servers (npx, uvx, bunx, docker).
 * - Finds already-running local MCP HTTP servers: listening ports owned by
 *   processes whose command line looks MCP-related are probed with a real
 *   `initialize` + `tools/list` handshake on http://host:port/mcp.
 *
 * Everything is read-only except the probe requests, which the renderer only
 * triggers after the user explicitly clicks "Scan this computer".
 */
const { execFile } = require('node:child_process')
const { existsSync } = require('node:fs')
const { join } = require('node:path')
const os = require('node:os')
const http = require('node:http')

function run(cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) =>
      resolve(err ? '' : String(stdout))
    )
  })
}

/** PATH lookup that also honours Windows PATHEXT. */
function which(bin) {
  const path = process.env.PATH || ''
  const dirs = [
    ...(process.platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : []),
    ...path.split(process.platform === 'win32' ? ';' : ':').filter(Boolean),
  ]
  const exts =
    process.platform === 'win32'
      ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean)
      : ['']
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, bin + ext)
      try {
        if (existsSync(candidate)) return candidate
      } catch {}
    }
  }
  return null
}

/** pid → command line for every process we can see. */
async function processMap() {
  const map = new Map()
  if (process.platform === 'win32') {
    const out = await run('powershell', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress',
    ])
    try {
      const parsed = JSON.parse(out || '[]')
      for (const row of Array.isArray(parsed) ? parsed : [parsed]) {
        if (row && row.ProcessId != null) map.set(Number(row.ProcessId), String(row.CommandLine || ''))
      }
    } catch {}
    return map
  }
  const out = await run('ps', process.platform === 'darwin' ? ['-axo', 'pid=,command='] : ['-eo', 'pid=,args='])
  for (const line of out.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/)
    if (m) map.set(Number(m[1]), m[2])
  }
  return map
}

/** Local TCP ports currently listening, with the owning pid when the OS reports it. */
async function listeningPorts() {
  const rows = []
  if (process.platform === 'linux') {
    const out = await run('ss', ['-ltnp'])
    for (const line of out.split('\n')) {
      const parts = line.trim().split(/\s+/)
      if (parts[0] !== 'LISTEN' || !parts[3]) continue
      const local = parts[3]
      const port = Number(local.slice(local.lastIndexOf(':') + 1))
      if (!port) continue
      const pidMatch = line.match(/pid=(\d+)/)
      rows.push({ port, pid: pidMatch ? Number(pidMatch[1]) : null })
    }
  } else if (process.platform === 'darwin') {
    const out = await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pn'])
    let pid = null
    for (const line of out.split('\n')) {
      if (line.startsWith('p')) pid = Number(line.slice(1)) || null
      else if (line.startsWith('n')) {
        const name = line.slice(1)
        const port = Number(name.slice(name.lastIndexOf(':') + 1))
        if (port) rows.push({ port, pid })
      }
    }
  } else if (process.platform === 'win32') {
    // netstat's State column is localized; ask PowerShell for structured rows.
    const out = await run('powershell', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-NetTCPConnection -State Listen | Select-Object LocalPort,OwningProcess | ConvertTo-Json -Compress',
    ])
    try {
      const parsed = JSON.parse(out || '[]')
      for (const row of Array.isArray(parsed) ? parsed : [parsed]) {
        const port = Number(row.LocalPort)
        if (port) rows.push({ port, pid: Number(row.OwningProcess) || null })
      }
    } catch {
      const fallback = await run('netstat', ['-ano', '-p', 'tcp'])
      for (const line of fallback.split('\n')) {
        const parts = line.trim().split(/\s+/)
        if (parts[0] !== 'TCP' || !parts[1] || !/LISTEN/i.test(parts[3] || '')) continue
        const port = Number(parts[1].slice(parts[1].lastIndexOf(':') + 1))
        if (port) rows.push({ port, pid: Number(parts[4]) || null })
      }
    }
  }
  // One row per port (ss/netstat list IPv4 and IPv6 separately).
  const byPort = new Map()
  for (const row of rows) if (!byPort.has(row.port)) byPort.set(row.port, row)
  return [...byPort.values()]
}

/** POST a JSON-RPC message and collect the raw response. */
function postJson(host, port, path, body, headers = {}, timeoutMs = 1000) {
  return new Promise((resolve) => {
    const payload = JSON.stringify(body)
    const req = http.request(
      {
        host,
        port,
        path,
        method: 'POST',
        timeout: timeoutMs,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Content-Length': Buffer.byteLength(payload),
          ...headers,
        },
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          text += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers, text }))
      }
    )
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(null))
    req.write(payload)
    req.end()
  })
}

/** Accept plain JSON or an SSE stream (Streamable HTTP servers use both). */
function parseMcpMessage(text) {
  const trimmed = String(text || '').trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {}
  const dataLines = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
  for (let i = dataLines.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(dataLines[i])
      if (parsed && (parsed.result || parsed.error)) return parsed
    } catch {}
  }
  return null
}

/** Keep potentially secret flags out of the UI. */
function safeCommand(cmd) {
  return String(cmd || '')
    .replace(/((?:--?(?:api[-_]?key|token|secret|password)(?:=|\s+)))(\S+)/gi, '$1•••')
    .replace(/\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*)=(\S+)/g, '$1=•••')
    .slice(0, 300)
}

async function probePort(entry, procs) {
  for (const host of ['127.0.0.1', '::1']) {
    const init = await postJson(
      host,
      entry.port,
      '/mcp',
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'Struct', version: '1.18.0' },
        },
      },
      {},
      900
    )
    if (!init) continue
    const initMsg = parseMcpMessage(init.text)
    if (!initMsg || !initMsg.result) continue
    const sessionId = init.headers && init.headers['mcp-session-id']
    const extra = sessionId ? { 'mcp-session-id': String(sessionId) } : {}
    await postJson(
      host,
      entry.port,
      '/mcp',
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      extra,
      500
    )
    const list = await postJson(
      host,
      entry.port,
      '/mcp',
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      extra,
      1200
    )
    const listMsg = list ? parseMcpMessage(list.text) : null
    const rawTools = listMsg && listMsg.result ? listMsg.result.tools : null
    const tools = Array.isArray(rawTools)
      ? rawTools.map((tool) => tool && tool.name).filter((name) => typeof name === 'string')
      : []
    return {
      url: `http://${host.includes(':') ? `[${host}]` : host}:${entry.port}/mcp`,
      port: entry.port,
      pid: entry.pid,
      command: safeCommand(procs.get(entry.pid) || ''),
      serverName:
        initMsg.result.serverInfo && typeof initMsg.result.serverInfo.name === 'string'
          ? initMsg.result.serverInfo.name
          : '',
      tools,
    }
  }
  return null
}

function installedApps() {
  const home = os.homedir()
  const config = process.env.XDG_CONFIG_HOME || join(home, '.config')
  const appData = process.env.APPDATA || join(home, 'AppData', 'Roaming')
  const macSupport = join(home, 'Library', 'Application Support')
  const defs = [
    { id: 'claude', name: 'Claude Desktop', paths: [join(config, 'Claude'), join(macSupport, 'Claude'), join(appData, 'Claude')] },
    { id: 'claude-code', name: 'Claude Code', paths: [join(home, '.claude'), join(home, '.claude.json')] },
    { id: 'cursor', name: 'Cursor', paths: [join(home, '.cursor'), join(config, 'Cursor'), join(appData, 'Cursor')] },
    { id: 'vscode', name: 'VS Code', paths: [join(config, 'Code'), join(macSupport, 'Code'), join(appData, 'Code')] },
    { id: 'windsurf', name: 'Windsurf', paths: [join(home, '.codeium', 'windsurf')] },
    { id: 'lmstudio', name: 'LM Studio', paths: [join(home, '.lmstudio')] },
    { id: 'continue', name: 'Continue', paths: [join(home, '.continue')] },
    { id: 'zed', name: 'Zed', paths: [join(config, 'zed')] },
  ]
  return defs.map((app) => ({
    id: app.id,
    name: app.name,
    installed: app.paths.some((p) => {
      try {
        return existsSync(p)
      } catch {
        return false
      }
    }),
  }))
}

function availableRuntimes() {
  return [
    { id: 'npx', name: 'npx' },
    { id: 'uvx', name: 'uvx' },
    { id: 'bunx', name: 'bunx' },
    { id: 'docker', name: 'docker' },
    { id: process.platform === 'win32' ? 'python' : 'python3', name: 'python' },
  ]
    .map((runtime) => ({ ...runtime, path: which(runtime.id) }))
    .filter((runtime) => runtime.path)
}

async function scanMachine() {
  const procs = await processMap()
  const ports = await listeningPorts()
  const candidates = ports.filter((entry) => {
    const cmd = procs.get(entry.pid) || ''
    return /mcp|modelcontextprotocol/i.test(cmd)
  })
  const probed = await Promise.all(candidates.map((entry) => probePort(entry, procs)))
  return {
    platform: process.platform,
    apps: installedApps(),
    runtimes: availableRuntimes(),
    servers: probed.filter(Boolean),
  }
}

module.exports = { scanMachine }

/* Neo — native llama.cpp runtime: hardware probe, Hugging Face GGUF
 * discovery + download, runtime install and `llama-server` lifecycle.
 *
 * Everything that touches the network or the filesystem lives here (the
 * main process) so the renderer never has to deal with CORS, file locking
 * or a half-written model file.
 */
const { app } = require('electron')
const { spawn } = require('node:child_process')
const {
  createWriteStream,
  existsSync,
  chmodSync,
  createReadStream,
  readFileSync,
  readdirSync,
} = require('node:fs')
const {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  lstat,
  readlink,
  statfs,
  writeFile,
  symlink,
  link,
} = require('node:fs/promises')
const os = require('node:os')
const { basename, dirname, isAbsolute, join, resolve, sep } = require('node:path')
const { pipeline } = require('node:stream/promises')
const { Transform } = require('node:stream')
const { tmpdir } = require('node:os')
const crypto = require('node:crypto')
const zlib = require('node:zlib')
const { promisify } = require('node:util')

const gunzip = promisify(zlib.gunzip)
const inflateRaw = promisify(zlib.inflateRaw)

const LLAMA_CPP_REPO = 'ggml-org/llama.cpp'
const USER_AGENT = 'Struct/1.0 (+https://github.com/Lumorix-studios/Struct)'
const modelDownloads = new Map()

/** Port the managed `llama-server` listens on. Matches the provider's default. */
const DEFAULT_PORT = 18080
const MAX_LOG_LINES = 200

/** Live `llama-server` process plus the last lines it printed. */
const server = {
  proc: null,
  port: 0,
  modelId: null,
  modelPath: null,
  startedAt: 0,
  logs: [],
}

/** Append one line of server output, keeping the tail bounded. */
function pushLog(line) {
  const text = String(line).trim()
  if (!text) return
  server.logs.push(text)
  if (server.logs.length > MAX_LOG_LINES) {
    server.logs.splice(0, server.logs.length - MAX_LOG_LINES)
  }
}

/* ── paths ─────────────────────────────────────────────────────────────── */

/** Root for everything this module owns (runtime + downloaded models). */
function dataRoot() {
  return join(app.getPath('userData'), 'llamacpp')
}
function runtimeDir() {
  return join(dataRoot(), 'runtime')
}
function modelsDir() {
  return join(dataRoot(), 'models')
}
function downloadsDir() {
  return join(dataRoot(), 'downloads')
}

/** Absolute path of the `llama-server` binary for the current platform. */
function serverBinaryPath() {
  const name = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'
  return join(runtimeDir(), name)
}

/* ── hardware probe ───────────────────────────────────────────────────── */

/**
 * Conservative hardware facts used to decide whether a model can run here.
 * `ramBytes` is physical memory, `freeDiskBytes` is the free space on the
 * volume that holds the model directory.
 */
async function detectHardware() {
  const cpus = os.cpus() || []
  const cpu = cpus[0] || {}
  let freeDiskBytes = 0
  try {
    await mkdir(modelsDir(), { recursive: true })
    const st = await statfs(modelsDir())
    freeDiskBytes = Number(st.bavail) * Number(st.bsize)
  } catch {
    freeDiskBytes = 0
  }
  // `cpus()[0].arch` is missing on some Node builds (notably Linux), so fall
  // back to the process architecture and normalise the common aliases.
  const reportedArch = cpu.arch || process.arch
  const arch =
    reportedArch === 'x86_64' ? 'x64' : reportedArch === 'aarch64' ? 'arm64' : reportedArch
  const features = Array.isArray(cpu.features) ? cpu.features : []
  return {
    platform: process.platform,
    arch,
    osArch: process.arch,
    cpuModel: cpu.model ? cpu.model.trim() : 'unknown',
    cpuCores: cpus.length,
    ramBytes: os.totalmem(),
    freeRamBytes: os.freemem(),
    freeDiskBytes,
    /** llama.cpp CPU builds need a 64-bit host (x86_64 / arm64). */
    supportedArch: (arch === 'x64' || arch === 'arm64') && runtimeAsset() !== null,
    /** True when the host exposes AVX2 (x64) — noticeably faster inference. */
    hasAvx2: detectAvx2(arch, features),
  }
}

/**
 * Node only exposes CPU flags on some platforms; on Linux read `/proc/cpuinfo`
 * so the hardware panel does not claim AVX2 is missing on every machine.
 */
function detectAvx2(arch, features) {
  if (arch !== 'x64') return false
  if (features.includes('avx2')) return true
  if (process.platform === 'linux') {
    try {
      return /\bavx2\b/.test(readFileSync('/proc/cpuinfo', 'utf8'))
    } catch {
      return false
    }
  }
  return false
}

/* ── HTTP helpers ─────────────────────────────────────────────────────── */

function httpRequest(url, options = {}) {
  const lib = url.startsWith('https:') ? require('node:https') : require('node:http')
  return new Promise((resolveP, reject) => {
    if (options.signal && options.signal.aborted) {
      reject(new Error('Request cancelled'))
      return
    }
    const req = lib.request(
      url,
      {
        method: options.method || 'GET',
        headers: { 'User-Agent': USER_AGENT, ...(options.headers || {}) },
        timeout: options.timeout === 0 ? 0 : options.timeout ?? 600000,
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume()
          const next = new URL(res.headers.location, url).href
          resolveP(httpRequest(next, options))
          return
        }
        resolveP(res)
      },
    )
    if (options.signal) {
      options.signal.addEventListener('abort', () => req.destroy(new Error('Request cancelled')), { once: true })
    }
    req.on('timeout', () => req.destroy(new Error('Request timed out')))
    req.on('error', reject)
    if (options.body) req.write(options.body)
    req.end()
  })
}

/** Fetch and parse a JSON document. */
async function readAll(res) {
  return new Promise((resolveP, reject) => {
    let data = ''
    res.setEncoding('utf8')
    res.on('data', (chunk) => { data += chunk })
    res.on('end', () => resolveP(data))
    res.on('error', reject)
  })
}

/** Optional Hugging Face token (HF_TOKEN / HUGGING_FACE_HUB_TOKEN env) for gated repos. */
function hfHeaders() {
  const token = process.env.HF_TOKEN || process.env.HUGGING_FACE_HUB_TOKEN || ''
  return token ? { Authorization: `Bearer ${token}` } : {}
}

function hfErrorMessage(status, text, repoId) {
  let detail = ''
  try {
    detail = String(JSON.parse(text)?.error ?? '')
  } catch {
    detail = text.slice(0, 160)
  }
  if (status === 404) {
    return `Repository not found on Hugging Face${repoId ? `: ${repoId}` : ''}. Check the owner/model spelling.${detail ? ` (${detail})` : ''}`
  }
  if (status === 401 || status === 403) {
    return `Hugging Face denied access (${status})${repoId ? ` for ${repoId}` : ''} — the repo may not exist (check the owner/model spelling), or it is gated/private: accept its license at huggingface.co and set the HF_TOKEN environment variable, then retry.${detail ? ` (${detail})` : ''}`
  }
  return `Hugging Face returned ${status}: ${detail || text.slice(0, 200)}`
}

async function jsonRequest(url, repoId) {
  const res = await httpRequest(url, { timeout: 30000, headers: hfHeaders() })
  const text = await readAll(res)
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(hfErrorMessage(res.statusCode, text, repoId))
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('Hugging Face returned invalid JSON.')
  }
}

/* ── archive extraction ─────────────────────────────────────────────────── */

/**
 * Extract a `.tar.gz` archive into `destDir`.
 *
 * We implement the (very small) subset of the tar format we need instead of
 * pulling in a dependency: 512-byte headers, ustar prefix/name split, regular
 * files, directories and long-name (`L`/`K`) extensions.
 */
async function extractTarGz(archivePath, destDir) {
  const raw = await readFile(archivePath)
  const buf = await gunzip(raw)
  let offset = 0
  let longName = null
  const entries = []

  while (offset + 512 <= buf.length) {
    const header = buf.subarray(offset, offset + 512)
    if (header.every((b) => b === 0)) break // end-of-archive marker
    const nameField = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '')
    const modeField = header.subarray(100, 108).toString('utf8').replace(/\0.*$/, '').trim()
    const sizeField = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim()
    const size = parseInt(sizeField, 8) || 0
    const typeFlag = String.fromCharCode(header[156]) || '0'
    const linkTarget = header.subarray(157, 257).toString('utf8').replace(/\0.*$/, '')
    const prefixField = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '')
    const magic = header.subarray(257, 263).toString('utf8')
    offset += 512

    let name = longName || nameField
    if (longName) longName = null
    if (magic.startsWith('ustar') && prefixField) name = `${prefixField}/${nameField}`

    const dataStart = offset
    offset += Math.ceil(size / 512) * 512

    if (typeFlag === 'L') {
      // GNU long name: the payload holds the real name of the next entry.
      longName = buf.subarray(dataStart, dataStart + size).toString('utf8').replace(/\0.*$/, '')
      continue
    }
    if (typeFlag === 'x' || typeFlag === 'g' || typeFlag === 'K') continue // pax headers
    const mode = parseInt(modeField, 8) || 0
    if (typeFlag === '0' || typeFlag === '\0' || typeFlag === '7') {
      entries.push({ name, size, dataStart, buf, mode })
    } else if (typeFlag === '5') {
      entries.push({ name, dir: true, mode })
    } else if (typeFlag === '2') {
      // Symlink — the llama.cpp archives ship the shared libraries as
      // symlinks to the versioned file, so these must be recreated.
      entries.push({ name, link: linkTarget, mode })
    } else if (typeFlag === '1') {
      entries.push({ name, hardlink: linkTarget, mode })
    }
  }

  for (const e of entries) {
    const target = safeJoin(destDir, e.name)
    if (e.dir) {
      await mkdir(target, { recursive: true })
      continue
    }
    await mkdir(dirname(target), { recursive: true })
    if (e.link !== undefined) {
      // Re-create the symlink; ignore "already exists" so a re-install works.
      await rm(target, { force: true })
      await symlink(e.link, target).catch(() => {})
      continue
    }
    if (e.hardlink !== undefined) {
      const source = safeJoin(destDir, e.hardlink)
      await rm(target, { force: true })
      await link(source, target).catch(() => {})
      continue
    }
    await writeFile(target, e.buf.subarray(e.dataStart, e.dataStart + e.size))
    // Preserve the executable bit for binaries.
    if (e.mode) {
      try {
        chmodSync(target, e.mode & 0o777)
      } catch {}
    }
  }
  return entries.length
}

/**
 * Extract a `.zip` archive into `destDir`.
 *
 * Only the entries we need are handled: stored (0) and deflated (8) files.
 * The central directory is read for the entry list; sizes come from it.
 */
async function extractZip(archivePath, destDir) {
  const buf = await readFile(archivePath)
  // Locate the end-of-central-directory record (signature 0x06054b50).
  let eocd = -1
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 22 - 65536; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('The downloaded archive is not a valid zip file.')

  const count = buf.readUInt16LE(eocd + 10)
  let ptr = buf.readUInt32LE(eocd + 16)

  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break
    const method = buf.readUInt16LE(ptr + 10)
    const compressedSize = buf.readUInt32LE(ptr + 20)
    const uncompressedSize = buf.readUInt32LE(ptr + 24)
    const nameLen = buf.readUInt16LE(ptr + 28)
    const extraLen = buf.readUInt16LE(ptr + 30)
    const commentLen = buf.readUInt16LE(ptr + 32)
    const localOffset = buf.readUInt32LE(ptr + 42)
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8')
    ptr += 46 + nameLen + extraLen + commentLen

    if (name.endsWith('/')) {
      await mkdir(safeJoin(destDir, name), { recursive: true })
      continue
    }

    // Read the local header to find the actual data offset.
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) continue
    const localNameLen = buf.readUInt16LE(localOffset + 26)
    const localExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const raw = buf.subarray(dataStart, dataStart + compressedSize)

    let data
    if (method === 0) data = raw
    else if (method === 8) data = await inflateRaw(raw)
    else throw new Error(`Unsupported zip compression method ${method}.`)

    const target = safeJoin(destDir, name)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, data)
    if (uncompressedSize && data.length !== uncompressedSize) {
      throw new Error('The extracted archive is corrupt.')
    }
  }
  return count
}

/** Join `base` with a relative archive path, refusing to escape `base`. */
function safeJoin(base, name) {
  const target = resolve(base, name)
  const baseResolved = resolve(base)
  if (target !== baseResolved && !target.startsWith(baseResolved + sep)) {
    throw new Error('The archive contains an unsafe path.')
  }
  return target
}

/* ── runtime installation ──────────────────────────────────────────────── */

/**
 * The llama.cpp build we install.
 *
 * The `latest` GitHub release has no binary assets, so we pin a known
 * build-numbered release. Bumping this constant is all it takes to ship a
 * newer runtime.
 */
const LLAMA_CPP_BUILD = 'b11765'

/** Vulkan loader + at least one ICD is installed (needed by the Vulkan build). */
function hasVulkan() {
  if (process.platform === 'linux') {
    const icdDir = '/usr/share/vulkan/icd.d'
    try {
      if (existsSync(icdDir) && readdirSync(icdDir).some((name) => name.endsWith('.json'))) {
        return true
      }
    } catch {}
    return (
      existsSync('/usr/lib/x86_64-linux-gnu/libvulkan.so.1') ||
      existsSync('/usr/lib/libvulkan.so.1')
    )
  }
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || 'C:\\Windows'
    return existsSync(join(systemRoot, 'System32', 'vulkan-1.dll'))
  }
  return false
}

/** A real GPU (not just a software Vulkan device) is present. */
function hasGpu() {
  // Metal is always available on the supported macOS build.
  if (process.platform === 'darwin') return true
  if (process.platform === 'linux') {
    try {
      for (const card of readdirSync('/sys/class/drm')) {
        if (!card.startsWith('card')) continue
        if (Number.isNaN(Number(card.slice(4))) || card.slice(4) === '') continue
        try {
          const vendor = readFileSync(`/sys/class/drm/${card}/device/vendor`, 'utf8').trim()
          // NVIDIA / AMD / Intel
          if (vendor === '0x10de' || vendor === '0x1002' || vendor === '0x8086') return true
        } catch {}
      }
    } catch {}
    return false
  }
  return process.platform === 'win32' && hasVulkan()
}

/** Physical cores beat logical ones for llama.cpp's compute threads. */
function physicalCores() {
  if (process.platform === 'linux') {
    try {
      const info = readFileSync('/proc/cpuinfo', 'utf8')
      const seen = new Set()
      for (const block of info.split('\n\n')) {
        const phys = block.match(/^physical id\s*:\s*(\d+)/m)
        const core = block.match(/^core id\s*:\s*(\d+)/m)
        if (phys && core) seen.add(`${phys[1]}:${core[1]}`)
      }
      if (seen.size > 0) return seen.size
    } catch {}
    // Hybrid x86 CPUs: P-cores + E-cores; half the logical count is a safe cap.
    return Math.max(1, Math.floor((os.cpus().length || 2) / 2))
  }
  return os.cpus().length || 4
}

/** Did the installed runtime ship the Vulkan backend? */
function runtimeHasVulkan() {
  try {
    return readdirSync(runtimeDir()).some((name) => /vulkan/i.test(name))
  } catch {
    return false
  }
}

/** GitHub release asset for the current platform/architecture. */
function runtimeAsset() {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  // Only prefer the Vulkan build when there is a real GPU to accelerate;
  // a software Vulkan device would be slower than the CPU build.
  const vulkan = hasVulkan() && hasGpu()
  if (process.platform === 'darwin') {
    if (arch !== 'arm64') return null // only the arm64 build is published
    return {
      name: `llama-${LLAMA_CPP_BUILD}-bin-macos-arm64.tar.gz`,
      url: `https://github.com/${LLAMA_CPP_REPO}/releases/download/${LLAMA_CPP_BUILD}/llama-${LLAMA_CPP_BUILD}-bin-macos-arm64.tar.gz`,
      kind: 'tar.gz',
      backend: 'metal',
    }
  }
  if (process.platform === 'win32') {
    if (arch !== 'x64') return null
    const variant = vulkan ? 'vulkan-x64' : 'cpu-x64'
    return {
      name: `llama-${LLAMA_CPP_BUILD}-bin-win-${variant}.zip`,
      url: `https://github.com/${LLAMA_CPP_REPO}/releases/download/${LLAMA_CPP_BUILD}/llama-${LLAMA_CPP_BUILD}-bin-win-${variant}.zip`,
      kind: 'zip',
      backend: vulkan ? 'vulkan' : 'cpu',
    }
  }
  if (process.platform === 'linux') {
    if (arch !== 'x64') return null
    const variant = vulkan ? 'ubuntu-vulkan-x64' : 'ubuntu-x64'
    return {
      name: `llama-${LLAMA_CPP_BUILD}-bin-${variant}.tar.gz`,
      url: `https://github.com/${LLAMA_CPP_REPO}/releases/download/${LLAMA_CPP_BUILD}/llama-${LLAMA_CPP_BUILD}-bin-${variant}.tar.gz`,
      kind: 'tar.gz',
      backend: vulkan ? 'vulkan' : 'cpu',
    }
  }
  return null
}

/** Is a usable `llama-server` already installed? */
function runtimeStatus() {
  const bin = serverBinaryPath()
  const asset = runtimeAsset()
  const wantsVulkan = asset?.backend === 'vulkan'
  const installedVulkan = runtimeHasVulkan()
  return {
    installed: existsSync(bin) && (!wantsVulkan || installedVulkan),
    build: LLAMA_CPP_BUILD,
    path: bin,
    asset,
    backend: asset?.backend ?? 'cpu',
    installedBackend: installedVulkan ? 'vulkan' : 'cpu',
    supported: asset !== null,
  }
}

/** Find the directory inside `root` that contains the `llama-server` binary. */
async function findServerDir(root) {
  const wanted = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'
  const queue = [root]
  while (queue.length) {
    const dir = queue.shift()
    let names = []
    try {
      names = await readdir(dir)
    } catch {
      continue
    }
    if (names.includes(wanted)) return dir
    for (const n of names) {
      const full = join(dir, n)
      try {
        const st = await stat(full)
        if (st.isDirectory()) queue.push(full)
      } catch {}
    }
  }
  return null
}

/**
 * Recursively copy a directory (fallback when `rename` cannot be used).
 *
 * Symlinks are recreated rather than dereferenced: the Linux runtime archive
 * links its shared libraries (`libggml.so` → `libggml.so.0`), and copying
 * the target bytes would both bloat the runtime and break the loader's
 * expectations about the SONAME layout.
 */
async function copyDir(from, to) {
  await mkdir(to, { recursive: true })
  for (const n of await readdir(from)) {
    const src = join(from, n)
    const dst = join(to, n)
    const st = await lstat(src)
    if (st.isSymbolicLink()) {
      let target = ''
      try {
        target = await readlink(src)
      } catch {
        continue
      }
      await rm(dst, { force: true, recursive: true })
      await symlink(target, dst)
      continue
    }
    if (st.isDirectory()) {
      await copyDir(src, dst)
      continue
    }
    await writeFile(dst, await readFile(src))
    try {
      chmodSync(dst, st.mode & 0o777)
    } catch {}
  }
}

/**
 * Download a plain file to `destPath`, reporting progress.
 *
 * Used for the runtime archive (the GGUF downloader has its own, richer
 * implementation that also validates checksums).
 */
async function downloadFile(url, destPath, onProgress) {
  const res = await httpRequest(url, { timeout: 0 })
  if (res.statusCode >= 400) {
    throw new Error(`The download server returned ${res.statusCode}.`)
  }
  const total = Number(res.headers['content-length']) || 0
  let received = 0
  let lastReport = 0
  res.on('data', (chunk) => {
    received += chunk.length
    const now = Date.now()
    if (now - lastReport >= 200) {
      lastReport = now
      onProgress({
        phase: 'downloading',
        received,
        total,
        percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0,
      })
    }
  })
  const out = createWriteStream(destPath)
  await pipeline(res, out)
  onProgress({ phase: 'downloading', received, total: total || received, percent: 100 })
  return destPath
}

/**
 * Download and unpack the llama.cpp runtime.
 *
 * The archive is unpacked into a staging directory first and only moved into
 * place once it is complete, so an interrupted install never leaves a
 * half-extracted runtime behind.
 */
async function installRuntime(onProgress) {
  // Replacing the runtime while llama-server is running would break it.
  if (server.proc && server.proc.exitCode === null) await stopServer()
  const asset = runtimeAsset()
  if (!asset) {
    throw new Error(
      `No llama.cpp build is available for ${process.platform}/${process.arch}.`,
    )
  }
  await mkdir(runtimeDir(), { recursive: true })
  await mkdir(downloadsDir(), { recursive: true })

  const archivePath = join(downloadsDir(), asset.name)
  await downloadFile(asset.url, archivePath, onProgress)

  const staging = await mkdtemp(join(tmpdir(), 'neo-llamacpp-'))
  try {
    onProgress({ phase: 'extracting', percent: 0 })
    if (asset.kind === 'zip') await extractZip(archivePath, staging)
    else await extractTarGz(archivePath, staging)

    // The archives may or may not wrap everything in a single directory
    // (`llama-b11765/...`); find the directory that holds `llama-server`.
    const source = await findServerDir(staging)
    if (!source) {
      throw new Error('The archive does not contain a llama-server binary.')
    }

    // Replace the runtime directory: move the old one aside, move the new
    // one in, then delete the old one.
    const previous = join(dataRoot(), 'runtime.old')
    await rm(previous, { recursive: true, force: true })
    if (existsSync(runtimeDir())) await rename(runtimeDir(), previous)
    try {
      await rename(source, runtimeDir())
    } catch {
      // Cross-device rename (staging may live on a different volume).
      await copyDir(source, runtimeDir())
    }
    await rm(previous, { recursive: true, force: true })

    const bin = serverBinaryPath()
    if (!existsSync(bin)) {
      throw new Error('The llama-server binary is missing after installation.')
    }
    try {
      chmodSync(bin, 0o755)
    } catch {}
    onProgress({ phase: 'done', percent: 100 })
    return { path: bin, build: LLAMA_CPP_BUILD }
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

/* ── Hugging Face: discovery ───────────────────────────────────────────── */

/**
 * Search Hugging Face for GGUF models.
 *
 * The `filter=gguf` query returns only repos that ship GGUF weights; the
 * `gguf` block of each repo's metadata carries the total weight size and
 * the architecture, which is what we need for the compatibility estimate.
 */

function licenseOf(tags) {
  if (!Array.isArray(tags)) return null
  const hit = tags.find((t) => typeof t === 'string' && t.startsWith('license:'))
  return hit ? hit.slice('license:'.length) : null
}

/**
 * List the GGUF files of a repo, with their byte size and (when the repo
 * publishes one) the sha256 of the file — used to validate the download.
 *
 * Only "regular" quantizations are offered: split shards (`-00001-of-00002`)
 * and BF16/FP16 weights are skipped because they are either unwieldy or
 * bigger than the machine can hold.
 */

/** Extract the quantization tag (e.g. `Q4_K_M`) from a GGUF file name. */
function quantizationOf(name) {
  const base = basename(name).replace(/\.gguf$/i, '')
  const m = base.match(/[.-](IQ\d(?:_\w+)?|Q\d(?:_[A-Z0-9]+)*|Q\d_\w+|F16|BF16|F32|TQ\d_\w+|MXFP\d+)\s*$/i)
  if (m) return m[1].toUpperCase()
  return null
}

function validRepoId(repoId) {
  return typeof repoId === 'string' &&
    /^[\w.-]+\/[\w.-]+$/.test(repoId) &&
    !repoId.split('/').some((part) => part === '.' || part === '..')
}

function isSplitShard(name) {
  return /-\d{5}-of-\d{5}\.gguf$/i.test(name)
}

async function searchModels(query, options = {}) {
  const url = new URL('https://huggingface.co/api/models')
  url.searchParams.set('filter', 'gguf')
  url.searchParams.set('sort', 'downloads')
  url.searchParams.set('direction', '-1')
  url.searchParams.set('limit', String(Math.min(Math.max(Number(options.limit) || 20, 1), 50)))
  if (query.trim()) url.searchParams.set('search', query.trim())
  const results = await jsonRequest(url.href)
  if (!Array.isArray(results)) throw new Error('Hugging Face returned an unexpected model list.')
  return results.flatMap((model) => {
    if (!model || typeof model.id !== 'string' || !validRepoId(model.id)) return []
    const tags = Array.isArray(model.tags) ? model.tags.filter((tag) => typeof tag === 'string') : []
    return [{
      id: model.id,
      downloads: Number(model.downloads) || 0,
      likes: Number(model.likes) || 0,
      pipelineTag: typeof model.pipeline_tag === 'string' ? model.pipeline_tag : null,
      license: licenseOf(tags),
      tags,
      totalSize: Number(model.usedStorage) || Number(model.safetensors?.total) || 0,
      architecture: typeof model.config?.model_type === 'string' ? model.config.model_type : null,
      contextLength: Number(model.config?.max_position_embeddings) || 0,
    }]
  })
}

function shardGroupKey(name) {
  return name.replace(/-\d{5}-of-\d{5}\.gguf$/i, '')
}

async function listModelFiles(repoId) {
  if (!validRepoId(repoId)) throw new Error('Use a Hugging Face model ID in owner/model format.')
  const encodedRepo = repoId.split('/').map(encodeURIComponent).join('/')
  const model = await jsonRequest(`https://huggingface.co/api/models/${encodedRepo}?blobs=true`, repoId)
  const siblings = Array.isArray(model.siblings) ? model.siblings : []
  const toEntry = (file) => {
    const name = typeof file.rfilename === 'string' ? file.rfilename : file.path
    if (typeof name !== 'string' || !name.toLowerCase().endsWith('.gguf')) return null
    return {
      name,
      size: Number(file.lfs?.size ?? file.size) || 0,
      sha256: typeof file.lfs?.sha256 === 'string'
        ? file.lfs.sha256
        : typeof file.lfs?.oid === 'string' && /^[a-f0-9]{64}$/i.test(file.lfs.oid)
          ? file.lfs.oid
          : null,
      quant: quantizationOf(name),
    }
  }
  // Group split shards (…-00001-of-00004.gguf, …) into ONE downloadable
  // entry: many repos publish only split quants, and dropping the shards
  // made those models look completely missing.
  const groups = new Map()
  const files = []
  for (const sibling of siblings) {
    const entry = toEntry(sibling)
    if (!entry) continue
    if (isSplitShard(entry.name)) {
      const key = shardGroupKey(entry.name)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(entry)
    } else {
      files.push(entry)
    }
  }
  for (const shards of groups.values()) {
    shards.sort((a, b) => a.name.localeCompare(b.name))
    const first = shards[0]
    files.push({
      name: first.name,
      size: shards.reduce((sum, s) => sum + s.size, 0),
      sha256: first.sha256,
      quant: first.quant,
      shards: shards.map((s) => ({ name: s.name, size: s.size, sha256: s.sha256 })),
      shardCount: shards.length,
    })
  }
  files.sort((a, b) => {
    const aFit = /Q4_K_M|Q4_K_S/i.test(a.quant || '') ? 0 : /Q5_K_M|Q5_K_S/i.test(a.quant || '') ? 1 : 2
    const bFit = /Q4_K_M|Q4_K_S/i.test(b.quant || '') ? 0 : /Q5_K_M|Q5_K_S/i.test(b.quant || '') ? 1 : 2
    return aFit - bFit || a.size - b.size
  })
  return {
    repoId,
    files,
    totalSize: files.reduce((total, file) => total + file.size, 0),
    architecture: typeof model.config?.model_type === 'string' ? model.config.model_type : null,
    contextLength: Number(model.config?.max_position_embeddings) || 0,
    license: licenseOf(model.tags),
  }
}

function estimateFit(fileSize, hardware, options = {}) {
  const size = Number(fileSize) || 0
  const totalRam = Number(hardware?.ramBytes) || 0
  const reservedRam = Math.max(2 * 1024 ** 3, totalRam * 0.15)
  const usableRam = Math.max(0, totalRam - reservedRam)
  const ram = Math.max(Number(hardware?.freeRamBytes) || 0, usableRam)
  const disk = Number(hardware?.freeDiskBytes) || 0
  const context = Math.max(2048, Number(options.contextLength) || 4096)
  const requiredRamBytes = Math.ceil(size * 1.2 + context * 1024 * 4)
  if (!size || !ram || !disk) {
    return { fileSize: size, requiredRamBytes, status: 'unknown', reason: 'Hardware or file-size information is unavailable.', canRun: true }
  }
  if (hardware.supportedArch === false) {
    return { fileSize: size, requiredRamBytes, status: 'impossible', reason: 'llama.cpp CPU runtime requires a 64-bit x64 or arm64 system.', canRun: false }
  }
  if (disk < size * 1.05) {
    return { fileSize: size, requiredRamBytes, status: 'impossible', reason: 'There is not enough free disk space for this model.', canRun: false }
  }
  if (ram < size) {
    return { fileSize: size, requiredRamBytes, status: 'impossible', reason: 'The model weights exceed available system memory; loading may fail.', canRun: false }
  }
  if (ram < requiredRamBytes) {
    return { fileSize: size, requiredRamBytes, status: 'risky', reason: 'This model may exhaust memory, especially with a long context.', canRun: true }
  }
  if (ram < requiredRamBytes * 1.35) {
    return { fileSize: size, requiredRamBytes, status: 'tight', reason: 'This should run, but leave other memory-heavy apps closed.', canRun: true }
  }
  return { fileSize: size, requiredRamBytes, status: 'ok', reason: null, canRun: true }
}

async function downloadModel(spec, onProgress) {
  if (
    !spec ||
    !validRepoId(spec.repoId) ||
    typeof spec.fileName !== 'string' ||
    !spec.fileName.toLowerCase().endsWith('.gguf') ||
    spec.fileName.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new Error('A valid Hugging Face repository and GGUF file are required.')
  }
  const id = typeof spec.id === 'string' && /^[\w.-]{1,100}$/.test(spec.id)
    ? spec.id
    : crypto.randomUUID()
  if (modelDownloads.has(id)) throw new Error('A download with this ID is already running.')
  // Split-shard quants download every shard; the first shard is the load
  // target (llama-server picks up the rest automatically).
  const shardSpecs = (
    Array.isArray(spec.shards) && spec.shards.length
      ? spec.shards
      : [{ name: spec.fileName, size: spec.size, sha256: spec.sha256 }]
  ).filter(
    (s) =>
      s &&
      typeof s.name === 'string' &&
      s.name.toLowerCase().endsWith('.gguf') &&
      !s.name.split('/').some((part) => !part || part === '.' || part === '..'),
  )
  if (!shardSpecs.length) throw new Error('No downloadable GGUF files were specified.')
  const repoPrefix = spec.repoId.replace('/', '--')
  const destNameFor = (name) => `${repoPrefix}--${basename(name)}`
  const firstDest = join(modelsDir(), destNameFor(shardSpecs[0].name))
  await mkdir(modelsDir(), { recursive: true })
  const controller = new AbortController()
  modelDownloads.set(id, controller)
  let received = 0
  let total = shardSpecs.reduce((sum, s) => sum + (Number(s.size) || 0), 0) || Number(spec.size) || 0
  const parts = []
  try {
    const encodedRepo = spec.repoId.split('/').map(encodeURIComponent).join('/')
    for (const shard of shardSpecs) {
      if (controller.signal.aborted) throw new Error('Model download cancelled.')
      const dest = join(modelsDir(), destNameFor(shard.name))
      const part = `${dest}.part`
      parts.push(part)
      const encodedFile = shard.name.split('/').map(encodeURIComponent).join('/')
      const res = await httpRequest(
        `https://huggingface.co/${encodedRepo}/resolve/main/${encodedFile}?download=true`,
        { timeout: 0, signal: controller.signal, headers: hfHeaders() },
      )
      if (res.statusCode < 200 || res.statusCode >= 300) {
        const message = (await readAll(res)).slice(0, 300)
        throw new Error(hfErrorMessage(res.statusCode, message, spec.repoId))
      }
      const hash = crypto.createHash('sha256')
      let lastReport = 0
      const progress = new Transform({
        transform(chunk, _encoding, callback) {
          received += chunk.length
          hash.update(chunk)
          const now = Date.now()
          if (now - lastReport >= 200) {
            lastReport = now
            onProgress({ id, phase: 'downloading', received, total, percent: total > 0 ? Math.min(100, Math.round(received / total * 100)) : 0 })
          }
          callback(null, chunk)
        },
      })
      await pipeline(res, progress, createWriteStream(part))
      if (controller.signal.aborted) throw new Error('Model download cancelled.')
      const digest = hash.digest('hex')
      if (typeof shard.sha256 === 'string' && shard.sha256 && digest.toLowerCase() !== shard.sha256.toLowerCase()) {
        throw new Error('Model download checksum did not match; the incomplete file was discarded.')
      }
      await rename(part, dest)
    }
    onProgress({ id, phase: 'done', received, total: total || received, percent: 100 })
    return { id: basename(firstDest), path: firstDest, size: received, fileName: basename(firstDest), repoId: spec.repoId }
  } catch (error) {
    for (const part of parts) await rm(part, { force: true }).catch(() => {})
    if (controller.signal.aborted) onProgress({ id, phase: 'cancelled', received, total, percent: total > 0 ? Math.min(100, Math.round(received / total * 100)) : 0 })
    throw error
  } finally {
    if (modelDownloads.get(id) === controller) modelDownloads.delete(id)
  }
}

function cancelDownload(id) {
  const controller = modelDownloads.get(id)
  if (!controller) return false
  controller.abort()
  return true
}

/* ── compatibility ─────────────────────────────────────────────────────── */

/**
 * Decide whether a model of `fileSize` bytes can run on this machine.
 *
 * The estimate is deliberately pessimistic: the weights have to fit in RAM
 * (llama.cpp memory-maps them, but the page cache still counts against the
 * machine) and the KV cache for the context window needs headroom on top.
 * A "risky" verdict is still allowed — the user may know better than we do
 * (swap, a GPU with VRAM, a smaller context) — but it is surfaced in the UI.
 */

/**
 * Download a GGUF file from Hugging Face.
 *
 * The file is written to `<downloads>/<id>.part` and only renamed to its
 * final name once it is complete, so an interrupted download can never be
 * mistaken for a usable model. Progress is reported through `onProgress`.
 */

/** Stop the running server (if any) and wait for it to exit. */
async function stopServer() {
  const proc = server.proc
  if (!proc || proc.exitCode !== null) {
    server.proc = null
    server.port = 0
    server.modelId = null
    server.modelPath = null
    return serverStatus()
  }
  try {
    proc.kill('SIGTERM')
  } catch {}
  // Give the process a moment to shut down cleanly, then force it.
  const exited = await new Promise((resolveP) => {
    const timer = setTimeout(() => resolveP(false), 4000)
    proc.once('exit', () => {
      clearTimeout(timer)
      resolveP(true)
    })
  })
  if (!exited) {
    try {
      proc.kill('SIGKILL')
    } catch {}
  }
  server.proc = null
  server.port = 0
  server.modelId = null
  server.modelPath = null
  return serverStatus()
}

/** Wait until the server answers on `/health`, or time out. */
async function waitForReady(port, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await httpRequest(`http://127.0.0.1:${port}/health`, { timeout: 2000 })
      await readAll(res)
      if (res.statusCode >= 200 && res.statusCode < 500) return true
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  return false
}

/**
 * Recover the Hugging Face repository and a readable model name from the
 * on-disk file name written by `downloadModel` (`owner--repo--file.gguf`).
 */
function describeModelFile(fileName) {
  const stem = fileName.replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/i, '')
  const parts = stem.split('--')
  let repoId = null
  let rest = stem
  if (parts.length >= 3 && parts[0] && parts[1]) {
    repoId = `${parts[0]}/${parts[1]}`
    rest = parts.slice(2).join('--')
  }
  const displayName = rest
    .replace(/[.-](IQ\d(?:_\w+)?|Q\d(?:_[A-Z0-9]+)*|F16|BF16|F32|TQ\d_\w+|MXFP\d+)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { repoId, displayName: displayName || stem, quant: quantizationOf(fileName) }
}

/**
 * List local GGUF model files installed in the model directory.
 */
async function listLocalModels() {
  const dir = modelsDir()
  const singles = []
  const groups = new Map()
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile() || !/\.gguf$/i.test(entry.name)) continue
      const info = await stat(join(dir, entry.name))
      const item = {
        id: entry.name,
        path: join(dir, entry.name),
        fileName: entry.name,
        ...describeModelFile(entry.name),
        size: info.size,
        modifiedAt: info.mtimeMs,
      }
      if (isSplitShard(entry.name)) {
        const key = shardGroupKey(entry.name)
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(item)
      } else {
        singles.push(item)
      }
    }
  } catch {
    // If we can't read the directory, return an empty list.
  }
  const files = [...singles]
  for (const shards of groups.values()) {
    shards.sort((a, b) => a.fileName.localeCompare(b.fileName))
    const first = shards[0]
    files.push({
      ...first,
      size: shards.reduce((sum, s) => sum + s.size, 0),
      shardCount: shards.length,
    })
  }
  return files.sort((a, b) => b.modifiedAt - a.modifiedAt)
}

/**
 * Start `llama-server` for a local model.
 *
 * The server speaks the OpenAI-compatible API, so the renderer can talk to it
 * exactly like any other provider.
 */
async function startServer(modelId, options = {}) {
  let status = runtimeStatus()
  if (!status.installed) {
    // Auto-install the managed llama.cpp runtime on first use so local
    // models work out of the box on machines that never had it before.
    // Users should not have to install the runtime themselves before they
    // can run a local model.
    await installRuntime(() => {})
    status = runtimeStatus()
    if (!status.installed) {
      throw new Error('The llama.cpp runtime failed to install.')
    }
  }
  const models = await listLocalModels()
  let model = models.find((m) => m.id === modelId)
  if (!model && typeof modelId === 'string' && isAbsolute(modelId) && /\.gguf$/i.test(modelId)) {
    // Model found by the system scan (or picked by path): load it in place.
    try {
      const st = await stat(modelId)
      if (st.isFile()) {
        model = {
          id: modelId,
          path: modelId,
          fileName: basename(modelId),
          size: st.size,
          modifiedAt: st.mtimeMs,
          ...describeModelFile(basename(modelId)),
        }
      }
    } catch {
      /* fall through to the not-found error below */
    }
  }
  if (!model) throw new Error('The model could not be found.')

  if (server.proc && server.proc.exitCode === null) await stopServer()

  const port = Number(options.port) || DEFAULT_PORT
  // Honour the requested context (the renderer sends the user's local context
  // setting); llama.cpp handles the model's own limit on top.
  const ctx = Math.min(Math.max(2048, Number(options.contextLength) || 32768), 262144)
  const threads = Math.max(
    1,
    Math.min(Number(options.threads) || physicalCores() || 4, 64),
  )

  const args = [
    '--model', model.path,
    '--port', String(port),
    '--host', '127.0.0.1',
    '--ctx-size', String(ctx),
    '--threads', String(threads),
    '--no-webui',
    // A stable model id keeps the chat's "model" field in sync with what the
    // server reports through /v1/models, no matter how the file is named.
    '--alias', 'local',
  ]
  const requestedLayers =
    options.gpuLayers !== undefined && options.gpuLayers !== null
      ? Number(options.gpuLayers) || 0
      : hasGpu()
        // Conservative partial offload: fits an 8 GB card even with a large
        // context, while still moving most compute off the CPU.
        ? Number(process.env.NEO_GPU_LAYERS) || 16
        : 0
  if (requestedLayers > 0) {
    args.push('--n-gpu-layers', String(Math.min(999, Math.max(0, requestedLayers))))
  }
  if (options.jinja) args.push('--jinja')

  server.logs = []
  server.modelId = model.id
  server.modelPath = model.path

  const proc = spawn(serverBinaryPath(), args, {
    cwd: runtimeDir(),
    env: {
      ...process.env,
      ...(process.platform === 'darwin'
        ? { DYLD_LIBRARY_PATH: runtimeDir() }
        : process.platform === 'win32'
          ? { PATH: `${runtimeDir()};${process.env.PATH || ''}` }
          : { LD_LIBRARY_PATH: runtimeDir() }),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  server.proc = proc
  server.port = port

  proc.stdout.on('data', (d) => {
    for (const line of String(d).split('\n')) pushLog(line)
  })
  proc.stderr.on('data', (d) => {
    for (const line of String(d).split('\n')) pushLog(line)
  })
  proc.on('error', (e) => pushLog(`Failed to start llama-server: ${e.message}`))
  proc.on('exit', (code, signal) => {
    pushLog(`llama-server exited (code ${code}, signal ${signal || 'none'})`)
    if (server.proc === proc) {
      server.proc = null
      server.port = 0
      server.modelId = null
      server.modelPath = null
    }
  })

  const ready = await waitForReady(port)
  if (!ready) {
    await stopServer()
    throw new Error('llama-server did not become ready in time.')
  }
  server.startedAt = Date.now()
  return serverStatus()
}

/**
 * Delete a local model file from the model directory.
 */
async function deleteLocalModel(id) {
  if (typeof id !== 'string' || id.length > 255 || !/^[^/\\]+\.gguf$/i.test(id)) {
    throw new Error('Invalid local model ID.')
  }
  // Windows keeps the GGUF locked while llama-server has it mapped.
  if (server.proc && server.proc.exitCode === null && server.modelId === id) {
    try {
      await stopServer()
    } catch {
      /* best effort */
    }
  }
  const dir = modelsDir()
  const modelPath = join(dir, id)
  // Deleting a split set's first shard removes the whole set.
  const targets = [modelPath]
  const shardBase = id.match(/^(.*)-\d{5}-of-\d{5}\.gguf$/i)
  if (shardBase) {
    try {
      for (const name of await readdir(dir)) {
        if (name.startsWith(`${shardBase[1]}-`) && /-\d{5}-of-\d{5}\.gguf$/i.test(name)) {
          targets.push(join(dir, name))
        }
      }
    } catch {
      /* directory unreadable: delete just the named file below */
    }
  }
  let removed = false
  let failure = ''
  for (const target of targets) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        await rm(target)
        if (target === modelPath) removed = true
        break
      } catch (error) {
        const code = error && error.code ? error.code : ''
        if (code === 'ENOENT') {
          // Already gone counts as deleted.
          if (target === modelPath) removed = true
          break
        }
        // Antivirus / mmap can hold the file for a moment on Windows.
        if ((code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') && attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 400))
          continue
        }
        failure = `${basename(target)}: ${code || (error && error.message) || 'unknown error'}`
        break
      }
    }
    if (failure) break
  }
  if (!removed && failure) {
    throw new Error(
      `Could not delete ${id} (${failure}). Stop the local model server, close any app using the file, and try again.`,
    )
  }
  return { id: removed ? id : null }
}

/** Get the status of the running llama-server. */
function serverStatus() {
  return {
    running: server.proc !== null && server.proc.exitCode === null,
    port: server.port || 0,
    url: server.port ? `http://127.0.0.1:${server.port}` : null,
    modelId: server.modelId || null,
    modelPath: server.modelPath || null,
    startedAt: server.startedAt || 0,
    logs: server.logs.slice(-80),
  }
}

/** Ask the running server which models it serves. */
async function listServerModels() {
  if (!server.port) return []
  try {
    const res = await httpRequest(`http://127.0.0.1:${server.port}/v1/models`, {
      timeout: 5000,
    })
    const text = await readAll(res)
    if (res.statusCode < 200 || res.statusCode >= 300) return []
    const data = JSON.parse(text)
    const list = Array.isArray(data?.data) ? data.data : []
    return list.map((m) => ({ id: String(m.id || ''), ownedBy: m.owned_by || null }))
  } catch {
    return []
  }
}


/* ── system-wide model scan ──────────────────────────────────────────────── */

const SCAN_SKIP_DIRS = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', '.tox', 'target', '.idea'])

/**
 * Find GGUF models already downloaded anywhere sensible on this machine:
 * Struct's managed folder, the Ollama store (via its manifests), LM Studio,
 * the Hugging Face cache, and the usual user folders. Split-shard sets are
 * collapsed into single entries. Read-only; external files are loaded in
 * place by startServer's absolute-path fallback, never copied or deleted.
 */
async function scanSystemModels() {
  const home = os.homedir()
  const results = []
  const seenReal = new Set()
  const seenOllama = new Set()
  let budget = 800

  const addGguf = async (path, source) => {
    if (budget <= 0) return
    let real
    try {
      real = await realpath(path)
    } catch {
      return
    }
    if (seenReal.has(real)) return
    let st
    try {
      st = await stat(real)
    } catch {
      return
    }
    if (!st.isFile() || st.size === 0) return
    seenReal.add(real)
    budget -= 1
    results.push({
      id: path,
      path,
      fileName: basename(path),
      size: st.size,
      modifiedAt: st.mtimeMs,
      source,
      quant: quantizationOf(basename(path)),
      displayName: describeModelFile(basename(path)).displayName,
    })
  }

  const walk = async (root, source, maxDepth) => {
    const stack = [{ dir: root, depth: 0 }]
    while (stack.length && budget > 0) {
      const { dir, depth } = stack.pop()
      let entries
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const e of entries) {
        if (budget <= 0) break
        const p = join(dir, e.name)
        if (e.isDirectory()) {
          if (depth < maxDepth && !SCAN_SKIP_DIRS.has(e.name)) {
            stack.push({ dir: p, depth: depth + 1 })
          }
        } else if (e.name.toLowerCase().endsWith('.gguf')) {
          await addGguf(p, source)
        }
      }
    }
  }

  await walk(modelsDir(), 'managed', 1)
  await walk(join(home, '.cache', 'lm-studio', 'models'), 'lmstudio', 4)
  await walk(join(home, '.lmstudio', 'models'), 'lmstudio', 4)
  await walk(join(home, '.cache', 'huggingface', 'hub'), 'huggingface', 5)
  await walk(join(home, 'Downloads'), 'folder', 3)
  await walk(join(home, 'Models'), 'folder', 4)
  await walk(join(home, 'models'), 'folder', 4)
  await walk(join(home, 'Documents'), 'folder', 3)

  // Ollama stores: user install (~/.ollama/models) and system-service
  // installs (/usr/share/ollama/.ollama/models, /var/lib/ollama/...), each
  // with either manifests/ or manifests-v2/ (tag files are symlinks to
  // manifest blobs; both contain the same JSON). Model layers live under
  // blobs/sha256-<hex>.
  const ollamaRoots = [
    process.env.OLLAMA_MODELS,
    join(home, '.ollama', 'models'),
    '/usr/share/ollama/.ollama/models',
    '/var/lib/ollama/.ollama/models',
    '/var/lib/ollama/models',
  ].filter(Boolean)
  const walkManifests = async (dir, manifestsRoot, ollamaRoot, depth) => {
    if (depth > 5) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        await walkManifests(p, manifestsRoot, ollamaRoot, depth + 1)
      } else if (e.isFile() || e.isSymbolicLink()) {
        const rel = p.slice(manifestsRoot.length + 1).split(sep)
        if (rel.length < 2) continue
        const modelName = `${rel[rel.length - 2]}:${rel[rel.length - 1]}`
        if (seenOllama.has(modelName)) continue
        try {
          const manifest = JSON.parse(await readFile(p, 'utf8'))
          const layer = (Array.isArray(manifest.layers) ? manifest.layers : []).find((l) =>
            String(l.mediaType || '').includes('model'),
          )
          if (!layer || !layer.digest) continue
          const hex = String(layer.digest).replace(/^sha256:/, '')
          const blobPath = join(ollamaRoot, 'blobs', `sha256-${hex}`)
          const st = await stat(blobPath).catch(() => null)
          seenOllama.add(modelName)
          results.push({
            id: `ollama:${modelName}`,
            path: blobPath,
            fileName: modelName,
            modelName,
            displayName: modelName,
            size: st?.size || Number(layer.size) || 0,
            modifiedAt: st?.mtimeMs || 0,
            source: 'ollama',
            quant: null,
          })
        } catch {
          /* unreadable manifest: skip it */
        }
      }
    }
  }
  for (const ollamaRoot of ollamaRoots) {
    for (const dirName of ['manifests', 'manifests-v2']) {
      const manifestsRoot = join(ollamaRoot, dirName)
      await walkManifests(manifestsRoot, manifestsRoot, ollamaRoot, 0)
    }
  }

  // Collapse split-shard sets (same directory + prefix) into one entry.
  const groups = new Map()
  const out = []
  for (const e of results) {
    if (e.source === 'ollama') {
      out.push(e)
      continue
    }
    const key = `${dirname(e.path)}|${shardGroupKey(e.fileName)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(e)
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.fileName.localeCompare(b.fileName))
    const first = group[0]
    out.push({
      ...first,
      size: group.reduce((sum, e) => sum + e.size, 0),
      shardCount: group.length > 1 ? group.length : undefined,
    })
  }
  const sourceOrder = { managed: 0, ollama: 1, lmstudio: 2, huggingface: 3, folder: 4 }
  out.sort((a, b) => (sourceOrder[a.source] ?? 9) - (sourceOrder[b.source] ?? 9) || b.modifiedAt - a.modifiedAt)
  return out.slice(0, 300)
}

module.exports = {
  dataRoot,
  runtimeDir,
  modelsDir,
  downloadsDir,
  serverBinaryPath,
  detectHardware,
  searchModels,
  listModelFiles,
  estimateFit,
  downloadModel,
  cancelDownload,
  quantizationOf,

  runtimeStatus,
  installRuntime,
  listLocalModels,
  scanSystemModels,
  deleteLocalModel,
  startServer,
  stopServer,
  serverStatus,
  listServerModels,
}

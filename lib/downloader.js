/**
 * Secure model downloader for sherpa-onnx presets.
 * - Downloads .tar.bz2 archives from GitHub official or configured mirror.
 * - Verifies exact byte size and official SHA-256 digest on every source.
 * - Lists archive members first and rejects path traversal / absolute entries.
 * - Extracts with platform tar into a staging folder, then moves the verified
 *   model folder into place and cleans temporary files.
 */
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { finished } from 'node:stream/promises'
import { existsSync, mkdirSync, rmSync, renameSync, createWriteStream, cpSync, statSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { candidateUrls, GITHUB_MIRROR_PREFIX, getPreset } from './presets.js'
import { inspectModelDirectory } from './model-inspect.js'

function tarExecutable() {
  if (process.platform === 'win32') {
    const p = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    if (existsSync(p)) return p
    return 'tar.exe'
  }
  return 'tar'
}

function safeArchiveEntry(entry) {
  const s = entry.trim()
  if (!s) return true
  if (/^([a-zA-Z]:[\\/]|\/|\\)/.test(s)) return false
  const parts = s.split(/[\\/]+/)
  return !parts.includes('..')
}

function findExtractedModelRoot(extractDir, preset) {
  if (inspectModelDirectory(extractDir, { familyHint: preset.family }).ok) return extractDir
  let entries = []
  try { entries = readdirSync(extractDir, { withFileTypes: true }) } catch { return null }
  const subdirs = entries.filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => join(extractDir, e.name))
  for (const d of subdirs) {
    if (inspectModelDirectory(d, { familyHint: preset.family }).ok) return d
  }
  // Depth 2 fallback (some archives wrap a single outer folder).
  for (const d of subdirs) {
    try {
      const inner = readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => join(d, e.name))
      for (const dd of inner) if (inspectModelDirectory(dd, { familyHint: preset.family }).ok) return dd
    } catch {}
  }
  return null
}

export class ModelDownloader {
  constructor({ subprocess, onChange = () => {}, logger = console }) {
    this.subprocess = subprocess
    this.onChange = onChange
    this.logger = logger
    this.current = {
      active: false,
      presetId: '',
      label: '',
      phase: 'idle', // idle | probing | downloading | verifying | extracting | done | failed | cancelled
      receivedBytes: 0,
      totalBytes: 0,
      percent: 0,
      speedBps: 0,
      sourceLabel: '',
      sourceUrl: '',
      targetDir: '',
      message: '',
      error: '',
      startedAt: 0,
    }
    this.abortController = null
    this.tarHandle = null
    this.runPromise = null
  }

  notify(force = false) {
    const now = Date.now()
    if (!force && this._lastNotify && now - this._lastNotify < 250) return
    this._lastNotify = now
    try { this.onChange() } catch {}
  }

  snapshot() {
    return { ...this.current }
  }

  async runTar(args, { signal, collectStdout = false, timeoutMs = 180000 } = {}) {
    const handle = this.subprocess.spawn({
      argv: [tarExecutable(), ...args],
      cwd: process.cwd(),
      stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' },
      graceMs: 5000,
      env: { ...process.env },
    })
    this.tarHandle = handle
    let out = ''
    let err = ''
    handle.stdout.setEncoding('utf8')
    handle.stdout.on('data', (d) => { if (collectStdout && out.length < 8 * 1024 * 1024) out += d })
    handle.stderr.setEncoding('utf8')
    handle.stderr.on('data', (d) => { if (err.length < 65536) err += d })
    const timer = setTimeout(() => { try { handle.terminate() } catch {} }, timeoutMs)
    if (timer.unref) timer.unref()
    let abortFn = null
    if (signal) {
      abortFn = () => { try { handle.terminate() } catch {} }
      signal.addEventListener('abort', abortFn, { once: true })
    }
    try {
      const outcome = await handle.done
      if (signal?.aborted) throw new Error('已取消')
      if (!outcome || outcome.exitCode !== 0) throw new Error(`tar 执行失败 (code=${outcome && outcome.exitCode})：${err.slice(0, 300)}`)
      return out
    } finally {
      clearTimeout(timer)
      if (signal && abortFn) signal.removeEventListener('abort', abortFn)
      this.tarHandle = null
    }
  }

  async probeUrls(preset, mirror, signal) {
    if (mirror !== 'auto') return candidateUrls(preset, mirror)
    const official = preset.url
    const mirrorUrl = `${GITHUB_MIRROR_PREFIX}${preset.url}`
    const probe = async (url) => {
      try {
        const r = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]) })
        try { await r.body?.cancel() } catch {}
        return r.ok || r.status === 405 || r.status === 403
      } catch {
        return false
      }
    }
    const [offOk, mirOk] = await Promise.all([probe(official), probe(mirrorUrl)])
    if (offOk && !mirOk) return [official, mirrorUrl]
    if (offOk && mirOk) return [official, mirrorUrl]
    if (mirOk) return [mirrorUrl, official]
    return [mirrorUrl, official]
  }

  async downloadFromUrl(preset, url, archivePath, signal) {
    const attemptAbort = new AbortController()
    const combined = AbortSignal.any([signal, attemptAbort.signal])
    const resp = await fetch(url, { redirect: 'follow', signal: combined })
    if (!resp.ok || !resp.body) throw new Error(`下载源返回 HTTP ${resp.status}`)

    const hash = createHash('sha256')
    const total = preset.bytes
    let received = 0
    let lastBytes = 0
    let lastDataTime = Date.now()
    let lastSpeedTime = Date.now()
    this.current.phase = 'downloading'
    this.current.totalBytes = total
    this.current.sourceUrl = url.startsWith(GITHUB_MIRROR_PREFIX) ? preset.url : url
    this.current.sourceLabel = url.startsWith(GITHUB_MIRROR_PREFIX) ? '国内镜像加速' : 'GitHub 官方'
    this.notify(true)

    const file = createWriteStream(archivePath)
    // Defensive listener so an unexpected/duplicate 'error' event can never become an
    // uncaught exception on the Host EventEmitter. Actual write errors are rejected
    // through once()/finished() below.
    file.on('error', () => {})
    const reader = resp.body.getReader()

    // 45-second inactivity watchdog per mirror attempt.
    const stallTimer = setInterval(() => {
      if (Date.now() - lastDataTime > 45000) attemptAbort.abort(new Error('下载超过 45 秒无数据，切换镜像'))
    }, 5000)
    if (stallTimer.unref) stallTimer.unref()

    try {
      while (true) {
        combined.throwIfAborted()
        const { done, value } = await reader.read()
        if (done) break
        if (!value || !value.length) continue
        const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength)
        hash.update(buf)
        lastDataTime = Date.now()
        received += buf.length

        if (!file.write(buf)) {
          // Rejects on WriteStream 'error' (ENOSPC, EACCES...) and on signal abort
          // (user cancel or stall watchdog), so neither can hang the download forever.
          await once(file, 'drain', { signal: combined })
        }

        const now = Date.now()
        if (now - lastSpeedTime >= 800) {
          const dt = Math.max(0.2, (now - lastSpeedTime) / 1000)
          this.current.speedBps = Math.round((received - lastBytes) / dt)
          lastBytes = received
          lastSpeedTime = now
          this.current.receivedBytes = received
          this.current.percent = Math.min(99, Math.floor((received / total) * 100))
          this.notify()
        }
      }
      file.end()
      await finished(file, { signal: combined })
      this.current.receivedBytes = received
      this.current.percent = 100
      this.current.phase = 'verifying'
      this.current.message = '正在校验文件大小与 SHA-256…'
      this.notify(true)

      const digest = hash.digest('hex')
      if (received !== preset.bytes || digest.toLowerCase() !== preset.sha256.toLowerCase()) {
        throw new Error(`文件校验失败（大小 ${received}/${preset.bytes} 或 SHA-256 不匹配）`)
      }
      return true
    } catch (e) {
      try { reader.cancel().catch(() => {}) } catch {}
      try { file.destroy() } catch {}
      // Give Windows a brief moment to release the file handle before staging cleanup.
      if (!file.closed) {
        await Promise.race([once(file, 'close').catch(() => {}), new Promise(r => setTimeout(r, 500))])
      }
      throw e
    } finally {
      clearInterval(stallTimer)
    }
  }

  start({ presetId, modelsDir, mirror = 'auto', onInstalled }) {
    const preset = getPreset(presetId)
    if (!preset) throw new Error(`未知的模型预设：${presetId}`)
    if (this.current.active) throw new Error('已有模型正在下载或解压，请等待完成或先取消')

    const targetDir = join(modelsDir, preset.targetDirName)
    // Fast path: already extracted and complete.
    const existing = inspectModelDirectory(targetDir, { familyHint: preset.family })
    if (existing.ok) {
      this.current = {
        active: false, presetId, label: preset.label, phase: 'done', receivedBytes: preset.bytes,
        totalBytes: preset.bytes, percent: 100, speedBps: 0, sourceLabel: '本地已有',
        sourceUrl: '', targetDir, message: '模型已存在且文件完整，无需重复下载', error: '', startedAt: Date.now(),
      }
      this.notify(true)
      if (onInstalled) onInstalled(targetDir)
      return { alreadyReady: true, targetDir }
    }

    mkdirSync(modelsDir, { recursive: true })
    const stagingRoot = join(modelsDir, `_staging-${preset.targetDirName}-${Date.now().toString(36)}`)
    mkdirSync(stagingRoot, { recursive: true })

    this.abortController = new AbortController()
    const signal = this.abortController.signal
    this.current = {
      active: true, presetId, label: preset.label, phase: 'probing', receivedBytes: 0,
      totalBytes: preset.bytes, percent: 0, speedBps: 0, sourceLabel: '', sourceUrl: '',
      targetDir, message: '正在探测可用下载源…', error: '', startedAt: Date.now(),
    }
    this._lastSpeedCalc = undefined
    this.notify(true)

    this.runPromise = (async () => {
      try {
        const urls = await this.probeUrls(preset, mirror, signal)
        signal.throwIfAborted()
        let downloaded = false
        const errors = []
        for (const url of urls) {
          if (signal.aborted) break
          const archivePath = join(stagingRoot, preset.archiveName)
          try { if (existsSync(archivePath)) rmSync(archivePath, { force: true }) } catch {}
          try {
            await this.downloadFromUrl(preset, url, archivePath, signal)
            downloaded = true
            break
          } catch (err) {
            if (signal.aborted) throw err
            errors.push(`${url.startsWith(GITHUB_MIRROR_PREFIX) ? '镜像源' : '官方源'}：${String((err && err.message) || err).slice(0, 160)}`)
          }
        }
        if (!downloaded) throw new Error(errors.join('；') || '所有下载源均失败')

        const archivePath = join(stagingRoot, preset.archiveName)
        const extractDir = join(stagingRoot, 'extract')
        mkdirSync(extractDir, { recursive: true })
        this.current.phase = 'extracting'
        this.current.message = '正在检查压缩包路径并解压…'
        this.notify(true)

        const listing = await this.runTar(['-tf', archivePath], { signal, collectStdout: true })
        for (const line of listing.split(/\r?\n/)) {
          if (!safeArchiveEntry(line)) throw new Error('压缩包包含不安全的路径项，已拒绝解压')
        }

        await this.runTar(['-xjf', archivePath, '-C', extractDir], { signal })
        signal.throwIfAborted()

        const modelRoot = findExtractedModelRoot(extractDir, preset)
        if (!modelRoot) throw new Error('解压完成但未找到完整的模型文件（请确认模型包未损坏）')

        this.current.message = '正在整理到模型目录…'
        this.notify(true)
        if (existsSync(targetDir)) rmSync(targetDir, { recursive: true, force: true })
        try {
          renameSync(modelRoot, targetDir)
        } catch (e) {
          if (e && (e.code === 'EXDEV' || e.code === 'EPERM' || e.code === 'EEXIST')) {
            cpSync(modelRoot, targetDir, { recursive: true })
          } else throw e
        }

        const finalCheck = inspectModelDirectory(targetDir, { familyHint: preset.family })
        if (!finalCheck.ok) throw new Error(`模型目录整理后检查未通过：${finalCheck.message}`)

        this.current.active = false
        this.current.phase = 'done'
        this.current.percent = 100
        this.current.message = `模型已准备完成：${targetDir}`
        this.current.error = ''
        this.notify(true)
        if (onInstalled) onInstalled(targetDir)
      } catch (err) {
        const cancelled = signal.aborted
        const msg = String((err && err.message) || err)
        this.current.active = false
        this.current.phase = cancelled ? 'cancelled' : 'failed'
        this.current.error = cancelled ? '' : msg
        this.current.message = cancelled ? '已取消下载' : `模型准备失败：${msg.slice(0, 300)}`
        this.notify(true)
      } finally {
        try { rmSync(stagingRoot, { recursive: true, force: true }) } catch {}
        this.abortController = null
      }
    })()

    return { started: true, targetDir }
  }

  cancel() {
    if (!this.current.active) return { cancelled: false }
    try { this.abortController?.abort() } catch {}
    try { this.tarHandle?.terminate() } catch {}
    return { cancelled: true }
  }

  async dispose() {
    try { this.cancel() } catch {}
    if (this.runPromise) {
      try { await Promise.race([this.runPromise, new Promise(r => setTimeout(r, 6000))]) } catch {}
    }
  }
}

/**
 * Host-side lifecycle manager for the local sherpa-onnx OfflineTts worker.
 * Runs one managed child process via ctx.subprocess.spawn, serializes synthesis
 * jobs, streams PCM16 chunks as they arrive, cancels promptly on consumer stop,
 * and releases model memory after an idle timeout.
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const WORKER_ENTRY = fileURLToPath(new URL('../worker/tts-worker.cjs', import.meta.url))

export function resolveSherpaModulePath(explicit = '') {
  const candidates = []
  if (explicit) candidates.push(explicit)
  // Packaged Electron Desktop: resources/app.asar/dsh/node_modules/sherpa-onnx-node
  if (process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', 'sherpa-onnx-node'))
  }
  candidates.push(join(dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', 'sherpa-onnx-node'))
  if (process.env.DSH_INSTALL_DIR) {
    // DSH_INSTALL_DIR may point to `.../node_modules/@deepseek-ai/dsh` or to `.../dsh`.
    candidates.push(resolve(process.env.DSH_INSTALL_DIR, '..', '..', 'sherpa-onnx-node'))
    candidates.push(join(process.env.DSH_INSTALL_DIR, 'node_modules', 'sherpa-onnx-node'))
    candidates.push(resolve(process.env.DSH_INSTALL_DIR, '..', 'sherpa-onnx-node'))
  }
  try {
    const req = createRequire(import.meta.url)
    candidates.push(dirname(req.resolve('sherpa-onnx-node/package.json')))
  } catch {}
  for (const c of candidates) {
    try { if (c && existsSync(join(c, 'package.json'))) return c } catch {}
  }
  return ''
}

export function cleanSpeechText(text) {
  return String(text || '')
    // Strip emoji / variation selectors / control chars that produce Unknown token warnings.
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0E}\u{FE0F}\u{200D}]/gu, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Strip JS stack frames and file:// noise so users see the actionable cause first. */
export function cleanErrorMessage(err, maxLen = 260) {
  const raw = String((err && err.message) || err || '未知错误')
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('at ') && !l.startsWith('node:'))
  return (lines[0] || '未知错误').slice(0, maxLen)
}

/** Split text at natural sentence/clause boundaries into pieces <= maxChars. */
export function splitForTts(text, maxChars = 220) {
  const cleaned = cleanSpeechText(text)
  if (!cleaned) return []
  if (cleaned.length <= maxChars) return [cleaned]
  const pieces = cleaned.split(/(?<=[。！？!?；;\n])\s*/u).filter(Boolean)
  const out = []
  let cur = ''
  const pushCur = () => { if (cur.trim()) out.push(cur.trim()); cur = '' }
  for (const piece of pieces) {
    if (piece.length > maxChars) {
      pushCur()
      const subs = piece.split(/(?<=[，,、：:])\s*/u).filter(Boolean)
      let subCur = ''
      for (const s of subs) {
        if (subCur.length + s.length > maxChars && subCur) {
          out.push(subCur.trim())
          subCur = s
        } else subCur += s
        while (subCur.length > maxChars) {
          out.push(subCur.slice(0, maxChars))
          subCur = subCur.slice(maxChars)
        }
      }
      if (subCur) cur = subCur
    } else if (cur.length + piece.length > maxChars && cur) {
      pushCur()
      cur = piece
    } else cur += piece
  }
  pushCur()
  return out
}

export class TtsWorkerManager {
  constructor({ subprocess, getSherpaPath, getSpec, idleTimeoutMs = () => 600000, onChange = () => {} }) {
    this.subprocess = subprocess
    this.getSherpaPath = getSherpaPath
    this.getSpec = getSpec // () => ({ inspection, numThreads, speed })
    this.idleTimeoutMs = idleTimeoutMs
    this.onChange = onChange

    this.worker = null
    this.gen = 0
    this.phase = 'off' // off | loading | ready | busy | error
    this.sampleRate = 24000
    this.numSpeakers = 0
    this.loadedSignature = ''
    this.loadedAt = 0
    this.lastUsed = Date.now()
    this.lastError = ''
    this.readyWaiters = []
    this.pending = new Map()
    this.activeCount = 0
    this.disposed = false
    this.stderrTail = ''
    this.loadPromise = null
    this.loadSignature = ''
    this.lockTail = Promise.resolve()
    this.reqSeq = 0

    this.idleTimer = setInterval(() => this.checkIdle(), 15000)
    if (this.idleTimer.unref) this.idleTimer.unref()
  }

  notify() {
    try { this.onChange() } catch {}
  }

  touch() {
    this.lastUsed = Date.now()
  }

  computeSignature(inspection, numThreads) {
    return JSON.stringify([
      inspection.family, inspection.modelPath, inspection.tokensPath, inspection.voicesPath,
      inspection.lexicon, inspection.dataDir, inspection.ruleFsts, inspection.kokoroLang, numThreads,
    ])
  }

  snapshot() {
    return {
      phase: this.phase,
      pid: this.worker ? (this.worker.pid || null) : null,
      sampleRate: this.sampleRate,
      numSpeakers: this.numSpeakers,
      loadedAt: this.loadedAt,
      lastUsed: this.lastUsed,
      lastError: this.lastError,
      stderrTail: this.stderrTail.slice(-800),
      activeCount: this.activeCount,
      signature: this.loadedSignature,
    }
  }

  handleMessage(msg) {
    if (msg.type === 'ready') {
      this.sampleRate = msg.sampleRate || this.sampleRate || 24000
      this.numSpeakers = msg.numSpeakers || 0
      this.phase = this.activeCount > 0 ? 'busy' : 'ready'
      this.lastError = ''
      const waiters = this.readyWaiters.splice(0)
      for (const w of waiters) w.resolve(msg)
      this.notify()
      return
    }
    if (msg.type === 'fatal') {
      this.failWorker(`本地推理进程启动失败：${String(msg.message).slice(0, 400)}`)
      return
    }
    if (msg.type === 'chunk' || msg.type === 'done' || msg.type === 'error') {
      const entry = this.pending.get(msg.id)
      if (!entry) return
      if (msg.type === 'chunk') {
        if (!entry.finished) entry.events.push({ kind: 'chunk', data: Buffer.from(msg.pcm, 'base64') })
      } else if (msg.type === 'done') {
        entry.finished = true
        entry.events.push({ kind: 'done', cancelled: Boolean(msg.cancelled) })
      } else if (msg.type === 'error') {
        entry.finished = true
        entry.events.push({ kind: 'error', error: new Error(msg.message || '本地语音合成失败') })
      }
      if (entry.finished) this.cleanupRequest(entry)
      if (entry.wake) { const w = entry.wake; entry.wake = null; w() }
    }
  }

  cleanupRequest(entry) {
    this.pending.delete(entry.id)
    if (entry.signal && entry.onAbort) entry.signal.removeEventListener('abort', entry.onAbort)
  }

  failWorker(message) {
    if (this.disposed) return
    this.lastError = message
    this.phase = 'error'
    this.worker = null
    this.loadedSignature = ''
    const err = new Error(message)
    for (const entry of [...this.pending.values()]) {
      entry.events.push({ kind: 'error', error: err })
      entry.finished = true
      this.cleanupRequest(entry)
      if (entry.wake) { const w = entry.wake; entry.wake = null; w() }
    }
    const waiters = this.readyWaiters.splice(0)
    for (const w of waiters) w.reject(err)
    this.notify()
  }

  spawnWorker(spec) {
    const sherpaPath = this.getSherpaPath()
    if (!sherpaPath) {
      throw new Error('未找到 DSH 内置的 sherpa-onnx-node 运行库，请确认本机 DSH 安装完整')
    }
    const myGen = ++this.gen
    const inspection = spec.inspection
    const boot = {
      sherpaPath,
      family: inspection.family,
      model: inspection.modelPath,
      tokens: inspection.tokensPath,
      voices: inspection.voicesPath || '',
      dataDir: inspection.dataDir || '',
      lexicon: inspection.lexicon || '',
      ruleFsts: inspection.ruleFsts || '',
      kokoroLang: inspection.kokoroLang || '',
      numThreads: spec.numThreads,
      speakerNames: inspection.speakers,
    }
    const signature = this.computeSignature(inspection, spec.numThreads)

    this.phase = 'loading'
    this.lastError = ''
    this.stderrTail = ''
    this.notify()

    const handle = this.subprocess.spawn({
      argv: [process.execPath, WORKER_ENTRY, JSON.stringify(boot)],
      cwd: inspection.dir || process.cwd(),
      stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
      graceMs: 5000,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    })
    this.worker = handle
    this.sampleRate = inspection.sampleRate || 24000

    let stdoutBuf = ''
    handle.stdout.setEncoding('utf8')
    handle.stdout.on('data', (chunk) => {
      if (this.gen !== myGen || this.disposed) return
      stdoutBuf += chunk
      if (stdoutBuf.length > 32 * 1024 * 1024) stdoutBuf = stdoutBuf.slice(-1024 * 1024)
      for (;;) {
        const nl = stdoutBuf.indexOf('\n')
        if (nl < 0) break
        const line = stdoutBuf.slice(0, nl).trim()
        stdoutBuf = stdoutBuf.slice(nl + 1)
        if (!line || line[0] !== '{') continue
        try { this.handleMessage(JSON.parse(line)) } catch {}
      }
    })
    handle.stderr.setEncoding('utf8')
    handle.stderr.on('data', (chunk) => {
      if (this.gen !== myGen) return
      this.stderrTail = (this.stderrTail + chunk).slice(-6000)
    })
    handle.done.then(
      (outcome) => {
        if (this.gen !== myGen || this.disposed) return
        const detail = this.stderrTail.split(/\r?\n/).filter(l => !/resampler|sample_rate|^\s*in_sample_rate/i.test(l) && l.trim()).slice(-3).join(' ').slice(0, 260)
        this.failWorker(`本地语音进程退出（code=${outcome && outcome.exitCode}）${detail ? '：' + detail : ''}`)
      },
      (err) => {
        if (this.gen !== myGen || this.disposed) return
        this.failWorker(`本地语音进程异常结束：${String((err && err.message) || err)}`)
      },
    )

    this.loadedSignature = signature
    this.loadedAt = Date.now()
    this.lastUsed = Date.now()
    return new Promise((resolveReady, rejectReady) => {
      let timer
      const wrappedResolve = (v) => { clearTimeout(timer); resolveReady(v) }
      const wrappedReject = (e) => { clearTimeout(timer); rejectReady(e) }
      timer = setTimeout(() => {
        const idx = this.readyWaiters.findIndex(x => x.resolve === wrappedResolve)
        if (idx >= 0) this.readyWaiters.splice(idx, 1)
        rejectReady(new Error('本地语音模型加载超时（90 秒）'))
      }, 90000)
      if (timer.unref) timer.unref()
      this.readyWaiters.push({ resolve: wrappedResolve, reject: wrappedReject })
    })
  }

  ensureLoaded(spec) {
    if (this.disposed) return Promise.reject(new Error('本地 TTS 插件正在卸载'))
    const current = spec || this.getSpec()
    const inspection = current.inspection
    if (!inspection || !inspection.ok) {
      return Promise.reject(new Error(`本地模型未就绪：${(inspection && inspection.message) || '请先选择或下载模型'}`))
    }
    const signature = this.computeSignature(inspection, current.numThreads)
    if (this.worker && this.phase !== 'off' && this.phase !== 'error' && this.loadedSignature === signature) {
      if (this.phase === 'ready') {
        this.lastUsed = Date.now()
        return Promise.resolve(this.snapshot())
      }
      if (this.loadPromise) return this.loadPromise
    }

    if (this.loadPromise) {
      if (this.loadSignature === signature) return this.loadPromise
      return this.loadPromise.catch(() => {}).then(() => this.ensureLoaded(current))
    }

    this.loadSignature = signature
    this.loadPromise = (async () => {
      try {
        if (this.worker) await this.stopWorker('reload-model')
        try {
          return await this.spawnWorker(current)
        } catch (err) {
          await this.stopWorker('load-failed')
          const reason = cleanErrorMessage(err)
          this.lastError = reason.startsWith('本地') ? reason : `本地模型加载失败：${reason}`
          this.phase = 'error'
          this.notify()
          throw new Error(this.lastError)
        }
      } finally {
        this.loadPromise = null
      }
    })()
    return this.loadPromise
  }

  preload() {
    return this.ensureLoaded(this.getSpec())
  }

  /**
   * Async-iterable synthesis stream; serializes concurrent callers and yields
   * Uint8Array PCM16 chunks. Stopping early cancels native generation.
   */
  synthesizeStream(chunks, options = {}) {
    const self = this
    const speed = options.speed || 1
    const sid = Number.isInteger(options.sid) ? options.sid : 0
    const signal = options.signal
    const jobId = 'job-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)

    async function* runJob() {
      if (signal?.aborted) return
      await self.ensureLoaded(self.getSpec())
      if (signal?.aborted) return

      self.activeCount++
      self.phase = 'busy'
      self.touch()
      self.notify()

      try {
        for (const text of chunks) {
          if (signal?.aborted) break
          self.touch()
          const reqId = 'req-' + (++self.reqSeq) + '-' + Math.random().toString(36).slice(2, 8)
          let completed = false
          const entry = { id: reqId, events: [], finished: false, wake: null, signal, onAbort: null }
          entry.onAbort = () => {
            if (entry.finished) return
            entry.finished = true
            self.sendToWorker({ cmd: 'cancel', jobId })
            self.pending.delete(entry.id)
            entry.events.push({ kind: 'done', cancelled: true })
            if (entry.wake) { const w = entry.wake; entry.wake = null; w() }
          }
          self.pending.set(reqId, entry)
          if (signal) signal.addEventListener('abort', entry.onAbort, { once: true })
          if (signal?.aborted) entry.onAbort()
          else self.sendToWorker({ cmd: 'synth', jobId, id: reqId, text, sid, speed })

          try {
            for (;;) {
              if (entry.events.length === 0) {
                if (entry.finished) break
                await new Promise(resolveWait => { entry.wake = resolveWait })
              }
              while (entry.events.length > 0) {
                const ev = entry.events.shift()
                if (ev.kind === 'chunk') {
                  self.touch()
                  yield ev.data
                } else if (ev.kind === 'done') {
                  completed = true
                  break
                } else if (ev.kind === 'error') {
                  completed = true
                  throw ev.error
                }
              }
              if (completed) break
            }
          } finally {
            if (!completed) self.sendToWorker({ cmd: 'cancel', jobId })
            self.cleanupRequest(entry)
          }
          if (signal?.aborted) break
        }
      } finally {
        self.activeCount = Math.max(0, self.activeCount - 1)
        self.touch()
        if (self.phase === 'busy') self.phase = self.worker ? 'ready' : 'off'
        self.notify()
      }
    }

    const prevLock = this.lockTail
    let releaseLock
    this.lockTail = new Promise(r => { releaseLock = r })

    return (async function* serialized() {
      try { await prevLock } catch {}
      if (signal?.aborted) { releaseLock(); return }
      try {
        yield* runJob()
      } finally {
        releaseLock()
      }
    })()
  }

  sendToWorker(obj) {
    const w = this.worker
    if (!w || !w.stdin || w.stdin.destroyed || !w.stdin.writable) return false
    try {
      w.stdin.write(JSON.stringify(obj) + '\n')
      return true
    } catch {
      return false
    }
  }

  checkIdle() {
    if (this.disposed || !this.worker || this.phase === 'loading') return
    if (this.activeCount > 0 || this.pending.size > 0) return
    const timeout = Number(this.idleTimeoutMs())
    if (!timeout || timeout <= 0) return
    if (Date.now() - this.lastUsed >= timeout) {
      void this.stopWorker('idle-timeout')
    }
  }

  async stopWorker(reason = 'manual') {
    const w = this.worker
    ++this.gen
    this.worker = null
    this.loadedSignature = ''
    const err = new Error(`本地语音进程已停止（${reason}）`)
    for (const entry of [...this.pending.values()]) {
      entry.events.push({ kind: 'error', error: err })
      entry.finished = true
      this.cleanupRequest(entry)
      if (entry.wake) { const ww = entry.wake; entry.wake = null; ww() }
    }
    const waiters = this.readyWaiters.splice(0)
    for (const wt of waiters) wt.reject(err)

    if (w) {
      try { if (w.stdin && w.stdin.writable) w.stdin.write(JSON.stringify({ cmd: 'shutdown' }) + '\n') } catch {}
      try { w.stdin && w.stdin.end() } catch {}
      try { w.terminate() } catch {}
      try {
        await Promise.race([
          w.done.catch(() => {}),
          new Promise(r => setTimeout(r, 4000)),
        ])
      } catch {}
    }
    if (!this.disposed) {
      this.phase = 'off'
      this.lastError = ''
      this.notify()
    }
  }

  async dispose() {
    this.disposed = true
    clearInterval(this.idleTimer)
    await this.stopWorker('dispose')
  }
}

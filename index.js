/**
 * DSH Local TTS (sherpa-onnx) — Host plugin.
 *
 * Registers a `host-local` provider into the official textToSpeech registry,
 * runs local ONNX models in a dedicated Node child process via sherpa-onnx-node,
 * and lets users switch between local open-source models and DeepSeek cloud TTS
 * from the bundle's settings panel. No text or audio ever leaves this machine
 * when the local provider is active.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { cpus, homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { MODEL_PRESETS, DOWNLOAD_SOURCES } from './lib/presets.js'
import { inspectModelDirectory, normalizeUserPath, scanModelSearchDirs } from './lib/model-inspect.js'
import { TtsWorkerManager, resolveSherpaModulePath, splitForTts } from './lib/worker-manager.js'
import { ModelDownloader } from './lib/downloader.js'
import { createLocalTtsProvider } from './lib/provider.js'

export const name = 'local-tts'
export const inject = ['webServer', 'subprocess']

const PREFIX = '/dsh-local-tts'

function sendJson(res, status, body) {
  try {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  } catch {}
}

function isLoopback(req) {
  const ip = (req.socket && req.socket.remoteAddress) || ''
  return ip === '127.0.0.1' || ip === '::ffff:127.0.0.1' || ip === '::1'
}

function readJsonBody(req, maxBytes = 65536) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
        rejectBody(new Error('请求内容过大'))
        try { req.destroy() } catch {}
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8')
        resolveBody(raw ? JSON.parse(raw) : {})
      } catch {
        rejectBody(new Error('请求 JSON 格式不正确'))
      }
    })
    req.on('error', () => rejectBody(new Error('请求读取失败')))
  })
}

function encodeWav(pcmBuffers, sampleRate) {
  const dataLength = pcmBuffers.reduce((sum, b) => sum + b.length, 0)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + dataLength, 4)
  header.write('WAVE', 8, 'ascii')
  header.write('fmt ', 12, 'ascii')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // mono
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36, 'ascii')
  header.writeUInt32LE(dataLength, 40)
  return Buffer.concat([header, ...pcmBuffers], 44 + dataLength)
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function withTimeout(promise, ms, message) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
    if (timer.unref) timer.unref()
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

export function apply(ctx, config = {}) {
  const providerId = typeof config.providerId === 'string' && config.providerId ? config.providerId : 'local-sherpa-tts'
  const dshHome = process.env.DSH_HOME
    || (process.env.DSH_PROFILE_DIR ? resolve(process.env.DSH_PROFILE_DIR, '..', '..') : join(homedir(), '.dsh'))
  const dataRoot = config.dataRoot || join(dshHome, 'local-tts')
  const modelsDir = config.modelsDir || join(dataRoot, 'models')
  const settingsPath = join(dataRoot, 'settings.json')
  mkdirSync(modelsDir, { recursive: true })

  const defaultThreads = Math.min(8, Math.max(2, (cpus() && cpus().length) || 4))
  const defaults = {
    engine: 'local',
    modelDirectory: typeof config.modelDirectory === 'string' ? config.modelDirectory : '',
    preferredModelFile: '',
    precision: 'auto',
    localVoice: '',
    speed: 1.0,
    numThreads: defaultThreads,
    idleTimeoutMs: 600000,
    mirror: 'auto',
    modelSearchDirs: Array.isArray(config.modelSearchDirs) ? config.modelSearchDirs.filter(x => typeof x === 'string') : [],
  }

  function sanitizePatch(patch, base) {
    const next = { ...base }
    if (patch.engine === 'local' || patch.engine === 'deepseek' || patch.engine === 'auto') next.engine = patch.engine
    if (typeof patch.modelDirectory === 'string') next.modelDirectory = patch.modelDirectory.slice(0, 1000)
    if (typeof patch.preferredModelFile === 'string') next.preferredModelFile = basename(patch.preferredModelFile.trim()).slice(0, 260)
    if (patch.precision === 'auto' || patch.precision === 'fp32' || patch.precision === 'int8') next.precision = patch.precision
    if (typeof patch.localVoice === 'string') next.localVoice = patch.localVoice.slice(0, 120)
    if (patch.speed !== undefined) next.speed = Math.round(clampNumber(patch.speed, 0.5, 2, defaults.speed) * 100) / 100
    if (patch.numThreads !== undefined) next.numThreads = Math.round(clampNumber(patch.numThreads, 1, 32, defaults.numThreads))
    if (patch.idleTimeoutMs !== undefined) next.idleTimeoutMs = Math.round(clampNumber(patch.idleTimeoutMs, 0, 3600000, defaults.idleTimeoutMs))
    if (patch.mirror === 'auto' || patch.mirror === 'official' || patch.mirror === 'mirror') next.mirror = patch.mirror
    if (Array.isArray(patch.modelSearchDirs)) {
      next.modelSearchDirs = patch.modelSearchDirs
        .filter(x => typeof x === 'string' && x.trim())
        .slice(0, 10)
        .map(x => normalizeUserPath(x).slice(0, 1000))
    }
    return next
  }

  function loadSettings() {
    try {
      const raw = JSON.parse(readFileSync(settingsPath, 'utf8'))
      if (raw && typeof raw === 'object') return sanitizePatch(raw, { ...defaults })
    } catch {}
    return { ...defaults }
  }

  let settings = loadSettings()
  if (!settings.modelDirectory) {
    const managed = scanModelSearchDirs([modelsDir], 10).find(m => m.ok)
    if (managed) settings.modelDirectory = managed.dir
  }

  let closed = false
  function logWarn(msg, e) {
    try {
      const logger = ctx.logger && ctx.logger('local-tts')
      if (logger) logger.warn(`${msg}: ${(e && e.message) || e}`)
    } catch {}
  }

  function saveSettings() {
    if (closed) return
    try {
      mkdirSync(dataRoot, { recursive: true })
      const tmp = `${settingsPath}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', 'utf8')
      renameSync(tmp, settingsPath)
    } catch (e) {
      logWarn('保存设置失败', e)
    }
  }

  let modelInfo = inspectModelDirectory(settings.modelDirectory, modelInspectOptions())
  let lastInspectAt = Date.now()

  function modelInspectOptions() {
    return {
      preferredModelFile: settings.preferredModelFile,
      precision: settings.precision,
    }
  }

  function refreshModel(force = false) {
    if (!force && Date.now() - lastInspectAt < 3000) return modelInfo
    lastInspectAt = Date.now()
    modelInfo = inspectModelDirectory(settings.modelDirectory, modelInspectOptions())
    if (!modelInfo.speakers.includes(settings.localVoice)) {
      settings.localVoice = modelInfo.defaultVoice || ''
    }
    if (provider) provider.notifyAvailability()
    return modelInfo
  }

  let lastLoggedWorkerError = ''
  const manager = new TtsWorkerManager({
    subprocess: ctx.subprocess,
    getSherpaPath: () => resolveSherpaModulePath(config.sherpaPath || ''),
    getSpec: () => ({ inspection: refreshModel(true), numThreads: settings.numThreads, speed: settings.speed }),
    idleTimeoutMs: () => settings.idleTimeoutMs,
    onChange: () => {
      if (manager.phase === 'error' && manager.lastError) {
        const key = `${manager.lastError}|${manager.stderrTail.length}`
        if (key !== lastLoggedWorkerError) {
          lastLoggedWorkerError = key
          logWarn('本地语音进程错误', manager.lastError + (manager.stderrTail ? `\n${manager.stderrTail.slice(-1200)}` : ''))
        }
      }
      scheduleBroadcast()
    },
  })

  const provider = createLocalTtsProvider({
    id: providerId,
    name: '本地开源模型 (sherpa-onnx)',
    getInspection: () => modelInfo,
    getSettings: () => settings,
    manager,
  })

  const downloader = new ModelDownloader({
    subprocess: ctx.subprocess,
    onChange: () => scheduleBroadcast(),
  })

  // ---------------- SSE state broadcast ----------------
  const sseClients = new Set()
  let broadcastTimer = null

  function buildStatus() {
    refreshModel(false)
    const tts = ctx.get('textToSpeech')
    const snap = tts ? tts.snapshot() : null
    const selectedProvider = snap ? snap.providers.find(p => p.id === snap.selected) : null
    const providers = snap
      ? snap.providers.map(p => ({
        id: p.id,
        name: p.name,
        location: p.location,
        phase: p.availability.phase,
        reason: p.availability.reason || '',
        message: p.availability.message || '',
        voice: p.voice,
        voices: [...p.voices],
        sampleRate: p.audio.sampleRate,
      }))
      : []

    const search = scanModelSearchDirs([modelsDir, ...(settings.modelSearchDirs || [])], 30)
    const presets = MODEL_PRESETS.map(p => {
      const found = search.find(r => r.ok && basename(r.dir).toLowerCase() === p.targetDirName.toLowerCase())
      return { ...p, installedDir: found ? found.dir : '' }
    })

    return {
      ok: true,
      providerId,
      engine: settings.engine,
      settings: { ...settings },
      activeProvider: snap ? snap.selected : '',
      activeVoice: selectedProvider ? selectedProvider.voice : '',
      ttsReady: Boolean(snap),
      providers,
      model: {
        ok: modelInfo.ok,
        family: modelInfo.family,
        dir: modelInfo.dir,
        modelFile: modelInfo.modelFile,
        onnxFiles: modelInfo.onnxFiles,
        sampleRate: modelInfo.sampleRate,
        speakersCount: modelInfo.speakers.length,
        defaultVoice: modelInfo.defaultVoice,
        speakers: modelInfo.speakers,
        missing: modelInfo.missing,
        message: modelInfo.message,
        onnxCommunityLayout: modelInfo.onnxCommunityLayout,
        hasChineseLexicon: modelInfo.hasChineseLexicon,
        hasEspeakData: modelInfo.hasEspeakData,
      },
      worker: manager.snapshot(),
      download: downloader.snapshot(),
      presets,
      sources: DOWNLOAD_SOURCES,
      modelsDir,
      dataRoot,
      searchResults: search,
      sherpaFound: Boolean(resolveSherpaModulePath(config.sherpaPath || '')),
      serverTime: Date.now(),
    }
  }

  function pushToClients() {
    if (closed || sseClients.size === 0) return
    let payload
    try { payload = `event: message\ndata: ${JSON.stringify(buildStatus())}\n\n` } catch { return }
    for (const res of [...sseClients]) {
      try { res.write(payload) } catch { sseClients.delete(res) }
    }
  }

  function scheduleBroadcast() {
    if (closed || broadcastTimer) return
    broadcastTimer = setTimeout(() => {
      broadcastTimer = null
      pushToClients()
    }, 150)
    if (broadcastTimer.unref) broadcastTimer.unref()
  }

  // ---------------- Engine switching via configEditor ----------------
  function findRowEntry(editor, rowId) {
    try {
      return editor.entries().find(e => e && e.options && e.options.id === rowId)
    } catch {
      return undefined
    }
  }

  async function applyPreferredLocalVoice() {
    const tts = ctx.get('textToSpeech')
    if (!tts || !settings.localVoice) return
    try {
      if (tts.snapshot().selected === providerId) await tts.configure({ voice: settings.localVoice })
    } catch (e) {
      logWarn('应用本地音色失败', e)
    }
  }

  let engineChain = Promise.resolve()
  function setEngineMode(mode) {
    const run = engineChain.then(() => doSetEngineMode(mode), () => doSetEngineMode(mode))
    engineChain = run.then(() => {}, () => {})
    return run
  }

  async function doSetEngineMode(mode) {
    try {
      refreshModel(true)
      const target = targetForMode(mode)
      await switchDefaultProvider(target)
      settings.engine = mode
      saveSettings()
    } finally {
      scheduleBroadcast()
    }
  }

  function targetForMode(mode) {
    if (mode === 'deepseek') return 'deepseek-tts'
    if (mode === 'local') return providerId
    return modelInfo.ok ? providerId : 'deepseek-tts'
  }

  async function switchDefaultProvider(target) {
    const tts = ctx.get('textToSpeech')
    if (tts && tts.snapshot().selected === target) {
      if (target === providerId) await applyPreferredLocalVoice()
      return
    }
    const editor = ctx.get('configEditor')
    if (!editor) throw new Error('当前环境缺少 configEditor 服务，无法自动切换朗读引擎')
    const entry = findRowEntry(editor, 'text-to-speech')
    if (!entry) throw new Error('未找到 text-to-speech 配置行，请确认朗读组件已启用（不要重复挂载官方 Read aloud 插件）')

    await withTimeout(
      editor.edit(entry, current => ({ ...current, defaultProvider: target })),
      45000,
      '切换朗读引擎超时，请重试',
    )
    if (target === providerId) {
      for (let i = 0; i < 20; i++) {
        const t = ctx.get('textToSpeech')
        if (t && t.snapshot().selected === providerId) break
        await new Promise(r => setTimeout(r, 100))
      }
      await applyPreferredLocalVoice()
    }
    scheduleBroadcast()
  }

  function scheduleAutoReconcile() {
    if (settings.engine !== 'auto') return
    const target = targetForMode('auto')
    const tts = ctx.get('textToSpeech')
    if (!tts || tts.snapshot().selected === target) return
    const run = engineChain.then(() => switchDefaultProvider(target).catch(e => logWarn('自动引擎切换失败', e)), () => {})
    engineChain = run.then(() => {}, () => {})
  }

  // ---------------- Register provider into textToSpeech (follows remounts) ----------------
  ctx.inject(['textToSpeech'], (scope) => {
    scope.effect(() => {
      const dispose = scope.textToSpeech.register(provider)
      scheduleBroadcast()
      // On fresh startup when local is already selected, apply saved local voice preference.
      const voiceTimer = setTimeout(() => {
        void applyPreferredLocalVoice()
        scheduleAutoReconcile()
      }, 300)
      if (voiceTimer.unref) voiceTimer.unref()
      return async () => {
        clearTimeout(voiceTimer)
        try { await dispose() } catch {}
        scheduleBroadcast()
      }
    }, 'local-tts: register local synthesis provider')

    const followAc = new AbortController()
    scope.effect(() => {
      void (async () => {
        try {
          for await (const snap of scope.textToSpeech.follow(followAc.signal)) {
            void snap
            scheduleBroadcast()
          }
        } catch {}
      })()
      return () => followAc.abort()
    }, 'local-tts: follow textToSpeech snapshots')
  })

  // ---------------- HTTP routes ----------------
  async function handlePost(urlPath, body) {
    if (urlPath === `${PREFIX}/engine`) {
      const mode = body && body.mode
      if (!['local', 'deepseek', 'auto'].includes(mode)) throw new Error('engine 模式必须是 local、deepseek 或 auto')
      await setEngineMode(mode)
      return { ok: true, status: buildStatus() }
    }

    if (urlPath === `${PREFIX}/settings`) {
      if (!body || typeof body !== 'object') throw new Error('请求参数格式不正确')
      const prevSignature = JSON.stringify([
        settings.modelDirectory, settings.preferredModelFile, settings.precision, settings.numThreads,
      ])
      settings = sanitizePatch(body, settings)
      refreshModel(true)
      const nextSignature = JSON.stringify([
        settings.modelDirectory, settings.preferredModelFile, settings.precision, settings.numThreads,
      ])
      saveSettings()
      scheduleAutoReconcile()
      if (prevSignature !== nextSignature && manager.activeCount === 0 && manager.worker) {
        void manager.stopWorker('settings-changed')
      }
      scheduleBroadcast()
      return { ok: true, status: buildStatus() }
    }

    if (urlPath === `${PREFIX}/voice`) {
      const voice = body && typeof body.voice === 'string' ? body.voice.trim() : ''
      if (!voice || voice.length > 120) throw new Error('音色参数无效')
      settings.localVoice = voice
      saveSettings()
      const tts = ctx.get('textToSpeech')
      if (tts && tts.snapshot().selected === providerId) {
        try { await tts.configure({ voice }) } catch (e) {
          scheduleBroadcast()
          throw new Error(`音色已记录，但暂时无法应用到当前朗读服务：${e.message}`)
        }
      }
      scheduleBroadcast()
      return { ok: true, status: buildStatus() }
    }

    if (urlPath === `${PREFIX}/inspect`) {
      const dir = body && typeof body.modelDirectory === 'string' ? body.modelDirectory : ''
      const preferredModelFile = body && typeof body.preferredModelFile === 'string' ? basename(body.preferredModelFile) : ''
      return { ok: true, inspection: inspectModelDirectory(dir, { preferredModelFile, precision: settings.precision }) }
    }

    if (urlPath === `${PREFIX}/download`) {
      const presetId = body && typeof body.presetId === 'string' ? body.presetId : ''
      const result = downloader.start({
        presetId,
        modelsDir,
        mirror: settings.mirror,
        onInstalled: (installedDir) => {
          settings.modelDirectory = installedDir
          refreshModel(true)
          saveSettings()
          scheduleAutoReconcile()
          scheduleBroadcast()
        },
      })
      scheduleBroadcast()
      return { ok: true, ...result, status: buildStatus() }
    }

    if (urlPath === `${PREFIX}/cancel-download`) {
      downloader.cancel()
      scheduleBroadcast()
      return { ok: true, status: buildStatus() }
    }

    if (urlPath === `${PREFIX}/worker`) {
      const action = body && body.action
      if (action === 'preload') {
        refreshModel(true)
        await manager.preload()
      } else if (action === 'unload') {
        await manager.stopWorker('user-unload')
      } else if (action === 'restart') {
        await manager.stopWorker('restart')
        refreshModel(true)
        await manager.preload()
      } else {
        throw new Error('worker action 必须是 preload、unload 或 restart')
      }
      scheduleBroadcast()
      return { ok: true, status: buildStatus() }
    }

    throw Object.assign(new Error('接口不存在'), { status: 404 })
  }

  const routePaths = ['status', 'stream', 'engine', 'settings', 'voice', 'inspect', 'download', 'cancel-download', 'worker', 'preview']
  for (const sub of routePaths) {
    const path = `${PREFIX}/${sub}`
    const isWrite = !['status', 'stream'].includes(sub)
    const route = {
      kind: 'exact',
      path,
      auth: isWrite ? 'required' : 'anonymous',
      handler: async (req, res) => {
        if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: '仅限本机回环访问' })
        if (sub === 'status') {
          if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'GET required' })
          return sendJson(res, 200, buildStatus())
        }
        if (sub === 'stream') {
          if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'GET required' })
          if (sseClients.size >= 16) return sendJson(res, 429, { ok: false, error: '连接数已达上限' })
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-transform',
            connection: 'keep-alive',
            'x-accel-buffering': 'no',
          })
          res.write('retry: 3000\n\n')
          sseClients.add(res)
          const cleanup = () => { sseClients.delete(res) }
          req.on('close', cleanup)
          res.on('close', cleanup)
          try { res.write(`event: message\ndata: ${JSON.stringify(buildStatus())}\n\n`) } catch {}
          return
        }
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST required' })
        if (sub === 'preview') {
          const disconnectAc = new AbortController()
          const onResClose = () => { if (!res.writableEnded) disconnectAc.abort() }
          res.on('close', onResClose)
          try {
            const body = await readJsonBody(req)
            refreshModel(true)
            if (!modelInfo.ok) return sendJson(res, 400, { ok: false, error: `本地模型未就绪：${modelInfo.message}` })
            const voice = body && typeof body.voice === 'string' && body.voice.trim() ? body.voice.trim() : (settings.localVoice || modelInfo.defaultVoice)
            const text = body && typeof body.text === 'string' && body.text.trim() ? body.text.trim().slice(0, 200) : '你好，这是本地开源模型的语音朗读试听。'
            let sid = modelInfo.speakers.indexOf(voice)
            if (sid < 0) sid = 0
            const chunks = splitForTts(text, 240)
            const signal = AbortSignal.any([disconnectAc.signal, AbortSignal.timeout(60000)])
            const pcm = []
            for await (const part of manager.synthesizeStream(chunks, { sid, speed: settings.speed, signal })) pcm.push(Buffer.from(part))
            if (signal.aborted || res.writableEnded) return
            const wav = encodeWav(pcm, manager.sampleRate || modelInfo.sampleRate || 24000)
            res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': wav.length, 'cache-control': 'no-store' })
            return res.end(wav)
          } catch (e) {
            if (disconnectAc.signal.aborted) return
            return sendJson(res, 500, { ok: false, error: `本地试听合成失败：${String((e && e.message) || e)}` })
          } finally {
            res.off('close', onResClose)
          }
        }
        try {
          const body = await readJsonBody(req)
          const result = await handlePost(path, body)
          sendJson(res, 200, result)
        } catch (e) {
          const status = e && e.status ? e.status : 400
          sendJson(res, status, { ok: false, error: String((e && e.message) || e) })
        }
      },
    }
    ctx.effect(() => ctx.webServer.register(route), `local-tts: route ${path}`)
  }

  const keepalive = setInterval(() => {
    for (const res of [...sseClients]) {
      try { res.write(': keep-alive\n\n') } catch { sseClients.delete(res) }
    }
  }, 20000)
  if (keepalive.unref) keepalive.unref()

  const modelWatch = setInterval(() => {
    refreshModel(true)
    // Reconcile unconditionally in auto mode (cheap no-op when already on target).
    scheduleAutoReconcile()
    scheduleBroadcast()
  }, 5000)
  if (modelWatch.unref) modelWatch.unref()

  ctx.effect(() => async () => {
    closed = true
    clearInterval(keepalive)
    clearInterval(modelWatch)
    if (broadcastTimer) clearTimeout(broadcastTimer)
    for (const res of [...sseClients]) { try { res.end() } catch {} }
    sseClients.clear()
    await downloader.dispose()
    await manager.dispose()
  }, 'local-tts: teardown')
}

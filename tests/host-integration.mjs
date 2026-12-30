/**
 * Full Host `apply(ctx)` integration test in a fresh Electron Node process.
 * Exercises the NEW index.js code over a real HTTP server with reactive ctx.inject
 * and simulated text-to-speech remounts on configEditor.edit, plus a real preset
 * download (SHA-256 + tar extract) into an isolated temporary directory.
 */
import assert from 'node:assert/strict'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'
import { scanModelSearchDirs } from '../lib/model-inspect.js'

function registerMockDeepSeek(registry) {
  registry.register({
    info: {
      id: 'deepseek-tts', name: 'DeepSeek 云端合成（mock）', location: 'cloud',
      audio: { encoding: 'pcm-s16le', sampleRate: 24000 }, maxCharacters: 5000, voices: ['stella', 'tide'],
    },
    availability: { snapshot: () => ({ phase: 'ready' }), subscribe: () => () => {} },
    async *synthesize() { yield Buffer.from([1, 0, 2, 0]) },
  })
}

function makeTtsRegistry() {
  const providers = new Map()
  const voices = new Map()
  const observers = new Set()
  let selected = 'local-sherpa-tts'
  const notify = () => { for (const fn of [...observers]) fn() }
  const reg = {
    register(provider) {
      if (providers.has(provider.info.id)) throw new Error('duplicate provider ' + provider.info.id)
      providers.set(provider.info.id, provider)
      notify()
      let disposed = false
      return async () => {
        if (disposed) return
        disposed = true
        if (providers.get(provider.info.id) === provider) { providers.delete(provider.info.id); notify() }
      }
    },
    async configure({ voice }) {
      const p = providers.get(selected)
      if (!p || !p.info.voices.includes(voice)) throw new Error('voice not offered: ' + voice)
      voices.set(selected, voice)
      notify()
    },
    snapshot() {
      return {
        selected,
        providers: [...providers.values()].map(p => ({
          ...p.info,
          voices: [...p.info.voices],
          audio: { ...p.info.audio },
          availability: p.availability ? p.availability.snapshot() : { phase: 'ready' },
          voice: (voices.get(p.info.id) && p.info.voices.includes(voices.get(p.info.id))) ? voices.get(p.info.id) : p.info.voices[0],
        })),
      }
    },
    follow(signal) {
      let wake = null
      let dirty = true
      const onChange = () => { dirty = true; if (wake) { const w = wake; wake = null; w() } }
      observers.add(onChange)
      signal.addEventListener('abort', onChange, { once: true })
      return (async function* () {
        try {
          while (!signal.aborted) {
            if (!dirty) await new Promise(r => { wake = r })
            dirty = false
            if (signal.aborted) break
            yield reg.snapshot()
          }
        } finally {
          observers.delete(onChange)
        }
      })()
    },
    setSelected(id) { selected = id; notify() },
  }
  return reg
}

function makeSubprocess() {
  return {
    spawn(spec) {
      const child = spawn(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, env: spec.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
      const done = new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('exit', (exitCode, signal) => resolve({ exitCode, signal }))
      })
      return {
        stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, pid: child.pid, done,
        terminate() { try { child.kill() } catch {} },
        waitForExit() { return done.then(() => true, () => true) },
      }
    },
  }
}

async function main() {
  const tmpRoot = mkdtempSync(join(tmpdir(), 'ltts-host-int-'))
  const modelsDir = join(tmpRoot, 'models')
  const modelRoot = process.env.LTT_MODEL_ROOT || ''
  const runDownloadTest = process.env.RUN_DOWNLOAD_TEST === '1'
  const foundModel = modelRoot ? scanModelSearchDirs([modelRoot], 10).find(r => r.ok) : null
  const localModelDir = foundModel ? foundModel.dir : ''

  const routes = new Map()
  const webServer = {
    register(route) {
      routes.set(route.path, route)
      return () => { routes.delete(route.path) }
    },
  }

  const services = {
    webServer,
    subprocess: makeSubprocess(),
    textToSpeech: makeTtsRegistry(),
    configEditor: null,
  }
  registerMockDeepSeek(services.textToSpeech)

  // Reactive ctx.inject scope management (mimics service replacement remounts).
  const injectScopes = [] // { disposers: Function[] }
  function mountInjectScope(cb) {
    const disposers = []
    const scope = {
      textToSpeech: services.textToSpeech,
      effect(fn) {
        const ret = fn()
        if (typeof ret === 'function') disposers.push(ret)
        return ret
      },
    }
    const rec = { disposers }
    injectScopes.push(rec)
    cb(scope)
  }
  async function unmountAllInjectScopes() {
    const all = injectScopes.splice(0)
    for (const rec of all.reverse()) {
      for (const d of rec.disposers.reverse()) { try { await d() } catch {} }
    }
  }

  let ttsConfig = { defaultProvider: 'local-sherpa-tts' }
  const ttsRowEntry = { options: { id: 'text-to-speech' } }

  services.configEditor = {
    entries: () => [ttsRowEntry],
    edit: async (entry, change) => {
      assert.equal(entry, ttsRowEntry)
      const next = change({ ...ttsConfig }, { ...ttsConfig })
      ttsConfig = next
      await unmountAllInjectScopes()
      services.textToSpeech = makeTtsRegistry()
      registerMockDeepSeek(services.textToSpeech)
      services.textToSpeech.setSelected(next.defaultProvider)
      for (const cb of callbacks) mountInjectScope(cb)
    },
  }

  const callbacks = []
  const effectDisposers = []
  const ctx = {
    get webServer() { return services.webServer },
    get subprocess() { return services.subprocess },
    get textToSpeech() { return services.textToSpeech },
    get: (name) => services[name],
    logger: () => ({ warn: (...args) => console.log('[host-log warn]', ...args) }),
    effect(fn) {
      const ret = fn()
      if (typeof ret === 'function') effectDisposers.push(ret)
    },
    inject(deps, cb) {
      callbacks.push(cb)
      mountInjectScope(cb)
    },
  }

  apply(ctx, { dataRoot: join(tmpRoot, 'data'), modelsDir, providerId: 'local-sherpa-tts' })

  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const route = routes.get(pathname)
    if (!route) { res.writeHead(404); res.end(); return }
    Promise.resolve(route.handler(req, res, undefined)).catch(e => {
      if (!res.writableEnded) { res.writeHead(500); res.end(String(e.message || e)) }
    })
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}/dsh-local-tts`

  const getJson = async () => (await fetch(`${base}/status`)).json()
  const postJson = async (sub, body) => {
    const r = await fetch(`${base}/${sub}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
    const d = await r.json()
    if (!r.ok || !d.ok) throw new Error(`${sub} failed (${r.status}): ${d.error}`)
    return d
  }

  try {
    console.log('1) Initial mount: local & cloud providers both registered')
    let st = await getJson()
    assert.equal(st.ttsReady, true)
    assert.ok(st.providers.some(p => p.id === 'local-sherpa-tts'))
    assert.ok(st.providers.some(p => p.id === 'deepseek-tts'))
    console.log('   ok: activeProvider=' + st.activeProvider + ' activeVoice=' + st.activeVoice)

    if (localModelDir) {
      console.log('2) Settings update to local model + preview WAV + disconnect abort')
      st = (await postJson('settings', { modelDirectory: localModelDir })).status
      assert.equal(st.model.ok, true)
      const expectSr = st.model.sampleRate

      const pv = await fetch(`${base}/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '你好，测试试听。' }) })
      assert.equal(pv.status, 200)
      assert.ok(pv.headers.get('content-type').includes('audio/wav'))
      const wavBuf = Buffer.from(await pv.arrayBuffer())
      assert.equal(wavBuf.subarray(0, 4).toString(), 'RIFF')
      assert.equal(wavBuf.readUInt32LE(24), expectSr)
      assert.ok(wavBuf.length > 10000)
      console.log(`   WAV ok: ${wavBuf.length} bytes at ${expectSr}Hz`)

      const longBody = '这是一段用来测试提前关闭连接的很长很长的中文文本，用来确保后台不会因为客户端关闭而继续合成完所有内容。'.repeat(6)
      const ac = new AbortController()
      const fp = fetch(`${base}/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: longBody }), signal: ac.signal }).catch(e => e)
      setTimeout(() => ac.abort(), 250)
      await fp
      await new Promise(r => setTimeout(r, 1500))
      st = await getJson()
      assert.equal(st.worker.activeCount, 0)
      console.log('   disconnect abort released synthesis: activeCount=0')
    } else {
      console.log('2) SKIP preview synthesis tests (set LTT_MODEL_ROOT to run real local-model synthesis tests)')
    }

    if (runDownloadTest) {
      console.log('3) Download preset into isolated temp modelsDir (opt-in: RUN_DOWNLOAD_TEST=1, network + SHA256 + tar extract)')
      await postJson('settings', { mirror: 'mirror', modelDirectory: '' })
      await postJson('download', { presetId: 'kokoro-v1_1-int8' })
      const deadline = Date.now() + 600000
      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 1500))
        st = await getJson()
        if (!st.download.active && (st.download.phase === 'done' || st.download.phase === 'failed')) break
      }
      assert.equal(st.download.phase, 'done', 'download failed: ' + (st.download.error || st.download.message))
      assert.ok(st.settings.modelDirectory.startsWith(modelsDir))
      assert.equal(st.model.ok, true)
      console.log('   downloaded & installed model ok at', st.settings.modelDirectory)
      const pv2 = await fetch(`${base}/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '刚下载的模型可以直接发声。', voice: st.model.defaultVoice }) })
      assert.equal(pv2.status, 200)
      console.log('   synthesized preview from freshly downloaded model ok')
    } else {
      console.log('3) SKIP real network download test (opt in with RUN_DOWNLOAD_TEST=1)')
    }

    console.log('4) Engine switching through configEditor.edit with simulated registry remounts')
    st = (await postJson('engine', { mode: 'deepseek' })).status
    assert.equal(st.activeProvider, 'deepseek-tts')
    assert.ok(st.providers.some(p => p.id === 'local-sherpa-tts'), 'local provider must stay registered after remount')

    if (st.model.ok && (st.model.defaultVoice || st.model.speakers[0])) {
      await postJson('voice', { voice: st.model.defaultVoice || st.model.speakers[0] })
    }
    st = (await postJson('engine', { mode: 'local' })).status
    assert.equal(st.activeProvider, 'local-sherpa-tts')
    assert.ok(st.providers.some(p => p.id === 'deepseek-tts'), 'cloud provider still present in mock after swap')
    console.log('   engine round-trip ok, activeProvider=' + st.activeProvider)

    console.log('ALL HOST INTEGRATION TESTS PASSED')
  } finally {
    await new Promise(r => server.close(r))
    await unmountAllInjectScopes()
    for (const d of effectDisposers.reverse()) { try { await d() } catch {} }
    await new Promise(r => setTimeout(r, 300))
    try { rmSync(tmpRoot, { recursive: true, force: true }) } catch {}
  }
}

main().then(() => process.exit(0)).catch(e => { console.error('HOST INT FAILED:', e.stack || e); process.exit(1) })

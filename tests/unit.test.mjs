import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspectModelDirectory, scanModelSearchDirs } from '../lib/model-inspect.js'
import { cleanSpeechText, cleanErrorMessage, splitForTts, resolveSherpaModulePath } from '../lib/worker-manager.js'
import { createLocalTtsProvider } from '../lib/provider.js'
import { ModelDownloader } from '../lib/downloader.js'
import { getPreset, candidateUrls } from '../lib/presets.js'

const ROOT = join(import.meta.dirname, '..')
const MODEL_ROOT = 'D:/dsh/models/tts'
const LEGACY_KOKORO = 'D:/dsh/ai/dsh-local-voice/models/kokoro-zh-v1.1'

test('cleanSpeechText removes emoji and control characters but keeps text', () => {
  assert.equal(cleanSpeechText('你好 😀 世界\u0000！'), '你好 世界 ！')
  assert.ok(!cleanSpeechText('测试 🎉🎉 完成').includes('🎉'))
  assert.equal(cleanSpeechText('  你好\t  世界  '), '你好 世界')
})

test('cleanErrorMessage strips stack frames and keeps actionable cause', () => {
  const msg = cleanErrorMessage(new Error('Please check your config!\n    at new OfflineTts (file:///foo/bar.js:10:1)\n    at main (file:///foo/baz.js:2:1)'))
  assert.equal(msg, 'Please check your config!')
  assert.ok(!msg.includes('file:///'))
})

test('splitForTts respects maxChars and splits at punctuation', () => {
  const long = '这是一个用于测试分段功能的句子，包含一些内容。'.repeat(40)
  const parts = splitForTts(long, 120)
  assert.ok(parts.length > 3)
  for (const p of parts) {
    assert.ok(p.length <= 120, `segment too long: ${p.length}`)
    assert.ok(p.trim().length > 0)
  }
  assert.deepEqual(splitForTts('   '), [])
})

test('inspectModelDirectory handles missing, relative and non-directory paths cleanly', () => {
  const empty = inspectModelDirectory('')
  assert.equal(empty.ok, false)
  assert.equal(empty.code, 'no-directory')

  const rel = inspectModelDirectory('./some-relative-dir')
  assert.equal(rel.ok, false)
  assert.equal(rel.code, 'not-absolute')
  assert.ok(rel.message.includes('绝对路径'))

  const missing = inspectModelDirectory('D:/definitely-not-existing-tts-model-dir-999')
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'not-found')
  assert.ok(missing.message.includes('不存在'))
})

test('inspectModelDirectory detects sherpa Kokoro FP32 metadata, speakers and default voice', (t) => {
  const dir = join(MODEL_ROOT, 'kokoro-multi-lang-v1_1')
  if (!existsSync(dir)) return t.skip('local test model not present')
  const info = inspectModelDirectory(dir)
  assert.equal(info.ok, true)
  assert.equal(info.family, 'kokoro')
  assert.equal(info.modelFile, 'model.onnx')
  assert.equal(info.sampleRate, 24000)
  assert.equal(info.speakers.length, 103)
  assert.equal(info.speakers[3], 'zf_001')
  assert.equal(info.defaultVoice, 'zf_001')
  assert.equal(info.hasChineseLexicon, true)
  assert.equal(info.hasEspeakData, true)

  const int8Dir = join(MODEL_ROOT, 'kokoro-int8-multi-lang-v1_1')
  if (existsSync(int8Dir)) {
    const ii = inspectModelDirectory(int8Dir, { precision: 'int8' })
    assert.equal(ii.ok, true)
    assert.equal(ii.modelFile, 'model.int8.onnx')
  }
})

test('inspectModelDirectory flags minimal Kokoro directory missing zh lexicon / espeak as non-blocking warning flags', (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'ltts-inspect-'))
  try {
    const dir = join(tmp, 'kokoro-min')
    mkdirSync(dir)
    writeFileSync(join(dir, 'model.onnx'), 'fake-onnx')
    writeFileSync(join(dir, 'tokens.txt'), 'a 1\n')
    writeFileSync(join(dir, 'voices.bin'), 'voices')
    const info = inspectModelDirectory(dir)
    assert.equal(info.ok, true) // non-blocking per design
    assert.equal(info.hasChineseLexicon, false)
    assert.equal(info.hasEspeakData, false)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('inspectModelDirectory detects Piper VITS layout and rule FSTs', (t) => {
  const dir = join(MODEL_ROOT, 'vits-piper-zh_CN-xiao_ya-medium-int8')
  if (!existsSync(dir)) return t.skip('local test model not present')
  const info = inspectModelDirectory(dir)
  assert.equal(info.ok, true)
  assert.equal(info.family, 'vits')
  assert.equal(info.sampleRate, 22050)
  assert.deepEqual(info.speakers, ['default'])
  assert.ok(info.lexicon.endsWith('lexicon.txt'))
  assert.ok(info.ruleFsts.includes('date.fst'))
})

test('inspectModelDirectory warns helpfully on onnx-community raw export layout', (t) => {
  if (!existsSync(LEGACY_KOKORO)) return t.skip('legacy model dir not present')
  const info = inspectModelDirectory(LEGACY_KOKORO)
  assert.equal(info.ok, false)
  assert.equal(info.family, 'kokoro')
  assert.equal(info.onnxCommunityLayout, true)
  assert.ok(info.message.includes('voices.bin'))
})

test('scanModelSearchDirs discovers model subfolders', (t) => {
  if (!existsSync(MODEL_ROOT)) return t.skip('model root not present')
  const results = scanModelSearchDirs([MODEL_ROOT])
  assert.ok(results.length >= 2)
  assert.ok(results.some(r => r.ok && r.family === 'kokoro'))
  assert.ok(results.some(r => r.ok && r.family === 'vits'))
})

test('provider exposes dynamic voices/sampleRate, failed availability when unready, and maps sid on synthesize', async () => {
  let ready = false
  const seen = []
  const mockManager = {
    async *synthesizeStream(chunks, opts) {
      seen.push({ chunks, opts })
      yield Buffer.from([1, 0, 2, 0])
    },
  }
  const provider = createLocalTtsProvider({
    id: 'test-local',
    getInspection: () => ({ ok: ready, message: '模型缺失', sampleRate: ready ? 24000 : 22050, speakers: ready ? ['v0', 'v1', 'zf_001'] : [], defaultVoice: 'zf_001' }),
    getSettings: () => ({ speed: 1.2 }),
    manager: mockManager,
  })

  assert.equal(provider.availability.snapshot().phase, 'failed')
  ready = true
  assert.equal(provider.availability.snapshot().phase, 'ready')
  assert.deepEqual(provider.info.voices, ['v0', 'v1', 'zf_001'])
  assert.equal(provider.info.audio.sampleRate, 24000)

  const out = []
  for await (const chunk of provider.synthesize({ text: '你好世界', voice: 'zf_001' }, new AbortController().signal)) out.push(chunk)
  assert.equal(out.length, 1)
  assert.equal(seen[0].opts.sid, 2)
  assert.equal(seen[0].opts.speed, 1.2)
})

test('ModelDownloader fast-path recognizes already-installed preset in isolated temp dir without network or side effects', (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'ltts-dl-test-'))
  try {
    const preset = getPreset('piper-xiaoya-int8')
    const modelDir = join(tmp, preset.targetDirName)
    mkdirSync(modelDir, { recursive: true })
    writeFileSync(join(modelDir, 'model.onnx'), 'dummy-onnx-bytes')
    writeFileSync(join(modelDir, 'tokens.txt'), 'a 0\n')
    assert.equal(inspectModelDirectory(modelDir).ok, true)

    const dl = new ModelDownloader({ subprocess: { spawn() { throw new Error('should not spawn tar for already installed preset') } } })
    let installedPath = ''
    const res = dl.start({ presetId: preset.id, modelsDir: tmp, onInstalled: p => { installedPath = p } })
    assert.equal(res.alreadyReady, true)
    assert.equal(installedPath, modelDir)
    assert.equal(dl.snapshot().phase, 'done')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('M1 regression: WriteStream open failure (ENOENT) rejects cleanly without uncaughtException on Host', async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'ltts-enoent-'))
  const origFetch = globalThis.fetch
  try {
    const bodyBytes = Buffer.from('hello world')
    globalThis.fetch = async () => new Response(new Uint8Array(bodyBytes), { status: 200 })
    const preset = {
      ...getPreset('piper-xiaoya-int8'),
      url: 'https://example.invalid/fake.tar.bz2',
      bytes: bodyBytes.length,
      sha256: createHash('sha256').update(bodyBytes).digest('hex'),
    }
    const dl = new ModelDownloader({ subprocess: {} })
    dl.current.totalBytes = preset.bytes
    const badArchivePath = join(tmp, 'non-existent-parent-dir-xyz', 'file.tar.bz2')
    await assert.rejects(
      dl.downloadFromUrl(preset, preset.url, badArchivePath, new AbortController().signal),
      /ENOENT/,
    )
  } finally {
    globalThis.fetch = origFetch
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('M1 regression: user cancel during stalled download rejects promptly instead of hanging', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ltts-abort-'))
  const origFetch = globalThis.fetch
  try {
    let pullCount = 0
    let rejectPending = null
    const stream = new ReadableStream({
      pull(controller) {
        pullCount++
        if (pullCount === 1) {
          controller.enqueue(new Uint8Array([1, 2, 3, 4]))
          return
        }
        return new Promise((_, reject) => { rejectPending = reject })
      },
      cancel() {},
    })
    globalThis.fetch = async (_url, opts) => {
      opts.signal.addEventListener('abort', () => {
        if (rejectPending) rejectPending(opts.signal.reason || new Error('aborted'))
      }, { once: true })
      return new Response(stream, { status: 200 })
    }
    const preset = { ...getPreset('piper-xiaoya-int8'), url: 'https://example.invalid/stall.tar.bz2', bytes: 1024 * 1024 }
    const dl = new ModelDownloader({ subprocess: {} })
    const ac = new AbortController()
    const started = Date.now()
    const p = assert.rejects(dl.downloadFromUrl(preset, preset.url, join(tmp, 'stall.tar.bz2'), ac.signal))
    setTimeout(() => ac.abort(), 80)
    await p
    assert.ok(Date.now() - started < 3000, 'abort took too long')
  } finally {
    globalThis.fetch = origFetch
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('preset URLs and manifest/locale resources are valid', () => {
  for (const m of candidateUrls(getPreset('kokoro-v1_1-fp32'), 'auto')) assert.ok(m.startsWith('https://'))
  assert.equal(candidateUrls(getPreset('kokoro-v1_1-fp32'), 'official')[0], getPreset('kokoro-v1_1-fp32').url)

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.ok(pkg.dsh.bundle.patch)
  assert.ok(pkg.dsh.client.platform === 'web')
  assert.ok(pkg.engines.dsh.includes('0.4.0-rc.2'))
  assert.ok(existsSync(join(ROOT, 'icon.svg')))
  assert.ok(readFileSync(join(ROOT, 'icon.svg')).length < 256 * 1024)
  for (const loc of ['zh', 'en']) {
    const l = JSON.parse(readFileSync(join(ROOT, 'locale', `${loc}.json`), 'utf8'))
    assert.ok(l.meta.title.length > 0)
    assert.ok(l.meta.description.length > 20)
    assert.equal(l.meta.detail, undefined)
  }
})

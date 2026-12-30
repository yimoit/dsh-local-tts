import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspectModelDirectory, scanModelSearchDirs, readOnnxSpeakerNames } from '../lib/model-inspect.js'
import { cleanSpeechText, cleanErrorMessage, splitForTts, resolveSherpaModulePath } from '../lib/worker-manager.js'
import { createLocalTtsProvider } from '../lib/provider.js'
import { ModelDownloader } from '../lib/downloader.js'
import { MODEL_PRESETS, getPreset, candidateUrls } from '../lib/presets.js'

const ROOT = join(import.meta.dirname, '..')
const require = createRequire(import.meta.url)
let tmpRoot
let kokoroDir
let piperDir
let legacyDir

function writeFakeOnnxWithSpeakerMetadata(filePath, names) {
  // Synthesize ModelProto metadata_props map entry: key "speaker_names" (field 1),
  // value string (field 2, tag 0x12, varint length) containing comma-separated names.
  const nameBytes = Buffer.from(names.join(','), 'utf8')
  const len = nameBytes.length
  const varint = len < 128 ? Buffer.from([len]) : Buffer.from([(len & 0x7f) | 0x80, (len >> 7) & 0x7f])
  const meta = Buffer.concat([Buffer.from('speaker_names', 'utf8'), Buffer.from([0x12]), varint, nameBytes])
  writeFileSync(filePath, Buffer.concat([Buffer.alloc(512, 0), meta]))
}

before(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'ltts-unit-'))
  // 1) Fake sherpa Kokoro directory with metadata, tokens, voices, lexicons and espeak dir.
  kokoroDir = join(tmpRoot, 'kokoro-multi-lang-v1_1')
  mkdirSync(join(kokoroDir, 'espeak-ng-data'), { recursive: true })
  writeFakeOnnxWithSpeakerMetadata(join(kokoroDir, 'model.onnx'), ['af_maple', 'af_sol', 'bf_vale', 'zf_001', 'zf_002', 'zm_009'])
  writeFileSync(join(kokoroDir, 'model.int8.onnx'), 'int8-weights-placeholder')
  writeFileSync(join(kokoroDir, 'tokens.txt'), '; 1\na 2\n')
  writeFileSync(join(kokoroDir, 'voices.bin'), Buffer.alloc(64, 1))
  writeFileSync(join(kokoroDir, 'lexicon-zh.txt'), '你好 ㄋ ㄧ 3\n')
  writeFileSync(join(kokoroDir, 'lexicon-us-en.txt'), 'hello h ə l oʊ\n')
  for (const f of ['date-zh.fst', 'number-zh.fst', 'phone-zh.fst']) writeFileSync(join(kokoroDir, f), 'fst')

  // 2) Fake VITS / Piper directory with sidecar json and rule FSTs.
  piperDir = join(tmpRoot, 'vits-test-voice')
  mkdirSync(piperDir, { recursive: true })
  writeFileSync(join(piperDir, 'zh_test.onnx'), 'vits-onnx-placeholder')
  writeFileSync(join(piperDir, 'zh_test.onnx.json'), JSON.stringify({ audio: { sample_rate: 22050 }, num_speakers: 1, speaker_id_map: {} }))
  writeFileSync(join(piperDir, 'tokens.txt'), 'a 1\nb 2\n')
  writeFileSync(join(piperDir, 'lexicon.txt'), 'a a\n')
  for (const f of ['date.fst', 'number.fst', 'phone.fst']) writeFileSync(join(piperDir, f), 'fst')

  // 3) onnx-community raw export layout (tokenizer.json + voices/*.bin, no voices.bin/tokens.txt).
  legacyDir = join(tmpRoot, 'legacy-onnx-community')
  mkdirSync(join(legacyDir, 'voices'), { recursive: true })
  writeFileSync(join(legacyDir, 'model.onnx'), 'raw-export')
  writeFileSync(join(legacyDir, 'tokenizer.json'), '{}')
  writeFileSync(join(legacyDir, 'voices', 'zf_001.bin'), Buffer.alloc(64, 2))
})

after(() => {
  if (tmpRoot) rmSync(tmpRoot, { recursive: true, force: true })
})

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

  const missing = inspectModelDirectory(join(tmpRoot, 'does-not-exist'))
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'not-found')
  assert.ok(missing.message.includes('不存在'))
})

test('readOnnxSpeakerNames parses embedded speaker_names metadata and Kokoro selection defaults to FP32', () => {
  assert.deepEqual(readOnnxSpeakerNames(join(kokoroDir, 'model.onnx')), ['af_maple', 'af_sol', 'bf_vale', 'zf_001', 'zf_002', 'zm_009'])

  const info = inspectModelDirectory(kokoroDir)
  assert.equal(info.ok, true)
  assert.equal(info.family, 'kokoro')
  assert.equal(info.modelFile, 'model.onnx')
  assert.equal(info.sampleRate, 24000)
  assert.equal(info.speakers.length, 6)
  assert.equal(info.defaultVoice, 'zf_001')
  assert.equal(info.hasChineseLexicon, true)
  assert.equal(info.hasEspeakData, true)
  assert.ok(info.lexicon.includes('lexicon-zh.txt'))
  assert.equal(info.kokoroLang, 'en')
  for (const f of ['date-zh.fst', 'number-zh.fst', 'phone-zh.fst']) assert.ok(info.ruleFsts.includes(f))

  const int8 = inspectModelDirectory(kokoroDir, { precision: 'int8' })
  assert.equal(int8.modelFile, 'model.int8.onnx')
})

test('minimal Kokoro directory without lexicon/espeak is ready with warning flags false', () => {
  const dir = join(tmpRoot, 'kokoro-min')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'model.onnx'), 'fake-onnx')
  writeFileSync(join(dir, 'tokens.txt'), 'a 1\n')
  writeFileSync(join(dir, 'voices.bin'), 'voices')
  const info = inspectModelDirectory(dir)
  assert.equal(info.ok, true)
  assert.equal(info.hasChineseLexicon, false)
  assert.equal(info.hasEspeakData, false)
  assert.equal(info.ruleFsts, '')
  assert.equal(info.kokoroLang, 'en')
  assert.deepEqual(info.speakers, []) // no metadata embedded -> provider falls back to ['default']
})

test('buildNativeConfig forwards Kokoro lang and text-normalization rule FSTs', () => {
  const { buildNativeConfig } = require('../worker/tts-worker.cjs')
  const kokoro = buildNativeConfig({
    family: 'kokoro', model: 'm.onnx', voices: 'voices.bin', tokens: 'tokens.txt',
    dataDir: 'espeak', lexicon: 'zh.txt,en.txt', kokoroLang: 'en', ruleFsts: 'd.fst,n.fst,p.fst', numThreads: 8,
  })
  assert.equal(kokoro.model.kokoro.lang, 'en')
  assert.equal(kokoro.model.kokoro.lexicon, 'zh.txt,en.txt')
  assert.equal(kokoro.ruleFsts, 'd.fst,n.fst,p.fst')
  assert.equal(kokoro.maxNumSentences, 1)
  const vits = buildNativeConfig({ family: 'vits', model: 'v.onnx', tokens: 'tokens.txt', ruleFsts: 'x.fst' })
  assert.equal(vits.model.vits.model, 'v.onnx')
  assert.equal(vits.ruleFsts, 'x.fst')
  assert.equal(vits.model.kokoro, undefined)
})

test('inspectModelDirectory detects VITS/Piper layout, sidecar sampleRate and rule FSTs', () => {
  const info = inspectModelDirectory(piperDir)
  assert.equal(info.ok, true)
  assert.equal(info.family, 'vits')
  assert.equal(info.modelFile, 'zh_test.onnx')
  assert.equal(info.sampleRate, 22050)
  assert.deepEqual(info.speakers, ['default'])
  assert.ok(info.lexicon.endsWith('lexicon.txt'))
  assert.ok(info.ruleFsts.includes('date.fst'))
})

test('inspectModelDirectory warns helpfully on onnx-community raw export layout', () => {
  const info = inspectModelDirectory(legacyDir)
  assert.equal(info.ok, false)
  assert.equal(info.family, 'kokoro')
  assert.equal(info.onnxCommunityLayout, true)
  assert.ok(info.message.includes('voices.bin'))
})

test('scanModelSearchDirs discovers model subfolders (and skips non-model dirs)', () => {
  mkdirSync(join(tmpRoot, '_notes'), { recursive: true })
  const results = scanModelSearchDirs([tmpRoot])
  assert.ok(results.length >= 3)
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

test('ModelDownloader fast-path recognizes installed preset in isolated temp dir without network', () => {
  const preset = getPreset('kokoro-v1_1-fp32')
  const dl = new ModelDownloader({ subprocess: { spawn() { throw new Error('should not spawn tar for installed preset') } } })
  let installedPath = ''
  const res = dl.start({ presetId: preset.id, modelsDir: tmpRoot, onInstalled: p => { installedPath = p } })
  assert.equal(res.alreadyReady, true)
  assert.equal(installedPath, kokoroDir)
  assert.equal(dl.snapshot().phase, 'done')
})

test('M1 regression: WriteStream open failure (ENOENT) rejects cleanly without uncaughtException on Host', async () => {
  const origFetch = globalThis.fetch
  try {
    const bodyBytes = Buffer.from('hello world')
    globalThis.fetch = async () => new Response(new Uint8Array(bodyBytes), { status: 200 })
    const spec = { url: 'https://example.invalid/fake.tar.bz2', bytes: bodyBytes.length, sha256: createHash('sha256').update(bodyBytes).digest('hex') }
    const dl = new ModelDownloader({ subprocess: {} })
    dl.current.totalBytes = spec.bytes
    const badArchivePath = join(tmpRoot, 'non-existent-parent-dir-xyz', 'file.tar.bz2')
    await assert.rejects(
      dl.downloadFromUrl(spec, spec.url, badArchivePath, new AbortController().signal),
      /ENOENT/,
    )
  } finally {
    globalThis.fetch = origFetch
  }
})

test('M1 regression: user cancel during stalled download rejects promptly instead of hanging', async () => {
  const origFetch = globalThis.fetch
  try {
    let rejectPending = null
    // Build a stream that emits one chunk then stalls until rejected on abort.
    let sentFirst = false
    const stalling = new ReadableStream({
      pull(controller) {
        if (!sentFirst) {
          sentFirst = true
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
      return new Response(stalling, { status: 200 })
    }
    const spec = { url: 'https://example.invalid/stall.tar.bz2', bytes: 1024 * 1024 }
    const dl = new ModelDownloader({ subprocess: {} })
    const ac = new AbortController()
    const started = Date.now()
    const p = assert.rejects(dl.downloadFromUrl(spec, spec.url, join(tmpRoot, 'stall.tar.bz2'), ac.signal))
    setTimeout(() => ac.abort(), 80)
    await p
    assert.ok(Date.now() - started < 3000, 'abort took too long')
  } finally {
    globalThis.fetch = origFetch
  }
})

test('preset licenses are permissive (Apache-2.0 / MIT only) and manifest/locale resources are valid', () => {
  assert.ok(MODEL_PRESETS.length >= 2)
  for (const p of MODEL_PRESETS) {
    assert.ok(p && (p.license === 'Apache-2.0' || p.license === 'MIT'), `unexpected preset license for ${p && p.id}`)
    assert.ok(!/xiaoya|huayan/i.test(p.id), 'non-commercial Piper voice must not be a bundled preset')
    assert.ok(p.sha256.length === 64 && p.bytes > 0)
  }
  for (const m of candidateUrls(getPreset('kokoro-v1_1-fp32'), 'auto')) assert.ok(m.startsWith('https://'))
  assert.equal(candidateUrls(getPreset('kokoro-v1_1-fp32'), 'official')[0], getPreset('kokoro-v1_1-fp32').url)

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.notEqual(pkg.private, true)
  assert.ok(pkg.license === 'MIT')
  assert.ok(pkg.dsh.bundle.patch)
  assert.ok(pkg.dsh.client.platform === 'web')
  assert.ok(pkg.engines.dsh.includes('0.4.0-rc.2'))
  assert.ok(existsSync(join(ROOT, 'LICENSE')))
  assert.ok(existsSync(join(ROOT, 'icon.svg')))
  assert.ok(readFileSync(join(ROOT, 'icon.svg')).length < 256 * 1024)
  for (const loc of ['zh', 'en']) {
    const l = JSON.parse(readFileSync(join(ROOT, 'locale', `${loc}.json`), 'utf8'))
    assert.ok(l.meta.title.length > 0)
    assert.ok(l.meta.description.length > 20)
    assert.equal(l.meta.detail, undefined)
  }
  // Explicit sherpa path resolution verifies a package directory deterministically.
  const fakeSherpa = join(tmpRoot, 'fake-sherpa-pkg')
  mkdirSync(fakeSherpa, { recursive: true })
  writeFileSync(join(fakeSherpa, 'package.json'), '{"name":"sherpa-onnx-node"}')
  assert.equal(resolveSherpaModulePath(fakeSherpa), fakeSherpa)
})

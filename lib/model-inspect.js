/**
 * Fast filesystem inspection of a local sherpa-onnx TTS model directory.
 * Never loads native libraries or allocates tensors; safe to call on user input.
 */
import { existsSync, openSync, readSync, closeSync, readdirSync, statSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

function readVarint(buf, start) {
  let value = 0
  let shift = 0
  let p = start
  while (p < buf.length && shift < 35) {
    const b = buf[p++]
    value |= (b & 0x7f) << shift
    if ((b & 0x80) === 0) return { value: value >>> 0, next: p }
    shift += 7
  }
  return { value: 0, next: p }
}

/**
 * Read `speaker_names` from ONNX ModelProto metadata_props (field 14, map entry
 * key `speaker_names`, string value) near the end of the file. Returns null when
 * the model does not embed speaker names.
 */
export function readOnnxSpeakerNames(modelPath) {
  let fd
  try {
    fd = openSync(modelPath, 'r')
    const size = statSync(modelPath).size
    const readLen = Math.min(size, 256 * 1024)
    const buf = Buffer.allocUnsafe(readLen)
    readSync(fd, buf, 0, readLen, size - readLen)
    const key = Buffer.from('speaker_names', 'utf8')
    const idx = buf.lastIndexOf(key)
    if (idx < 0) return null
    let p = idx + key.length
    if (buf[p] !== 0x12) return null
    p++
    const { value: len, next } = readVarint(buf, p)
    p = next
    if (!len || len > 1024 * 1024 || p + len > buf.length) return null
    const raw = buf.subarray(p, p + len).toString('utf8').trim()
    const names = raw.split(',').map(s => s.trim()).filter(Boolean)
    return names.length > 0 ? names : null
  } catch {
    return null
  } finally {
    if (fd !== undefined) { try { closeSync(fd) } catch {} }
  }
}

export function normalizeUserPath(input) {
  if (typeof input !== 'string') return ''
  let s = input.trim()
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) s = s.slice(1, -1).trim()
  if (!s) return ''
  if (s === '~') s = homedir()
  else if (s.startsWith('~/') || s.startsWith('~\\')) s = join(homedir(), s.slice(2))
  return isAbsolute(s) ? resolve(s) : ''
}

function isFile(p) {
  try { return statSync(p).isFile() } catch { return false }
}
function isDir(p) {
  try { return statSync(p).isDirectory() } catch { return false }
}

function chooseModelFile(dir, onnxFiles, { family, preferredModelFile, precision }) {
  const nonVocoder = onnxFiles.filter(f => !/vocoder/i.test(f))
  const pool = nonVocoder.length ? nonVocoder : onnxFiles
  if (preferredModelFile && onnxFiles.includes(preferredModelFile)) return preferredModelFile
  const exact = preferredModelFile && isFile(join(dir, basename(preferredModelFile))) ? basename(preferredModelFile) : null
  if (exact) return exact

  if (family === 'kokoro') {
    if (precision === 'int8') {
      for (const c of ['model.int8.onnx', 'model_int8.onnx']) if (pool.includes(c)) return c
      const anyInt8 = pool.find(f => /int8/i.test(f))
      if (anyInt8) return anyInt8
    }
    if (pool.includes('model.onnx')) return 'model.onnx'
    const nonInt8 = pool.find(f => !/int8/i.test(f))
    if (nonInt8) return nonInt8
    return pool[0] || null
  }
  if (pool.includes('model.onnx')) return 'model.onnx'
  const nonInt8 = pool.find(f => !/int8/i.test(f))
  return nonInt8 || pool[0] || null
}

function pickExisting(dir, names) {
  const found = names.filter(n => isFile(join(dir, n))).map(n => join(dir, n))
  return found
}

/** Pick text-normalization rule FSTs shipped alongside the model (Chinese set preferred). */
function pickRuleFsts(dir) {
  const zhSet = ['date-zh.fst', 'number-zh.fst', 'phone-zh.fst'].filter(f => isFile(join(dir, f)))
  const baseSet = ['date.fst', 'number.fst', 'phone.fst'].filter(f => isFile(join(dir, f)))
  const useSet = zhSet.length ? zhSet : baseSet
  return useSet.map(f => join(dir, f)).join(',')
}

/**
 * Inspect one directory (or a direct path to a .onnx file).
 * Returns a JSON-serializable descriptor consumed by provider metadata and UI.
 */
export function inspectModelDirectory(input, options = {}) {
  const rawInput = typeof input === 'string' ? input.trim() : ''
  const raw = normalizeUserPath(input)
  const base = {
    dir: raw,
    modelDirectory: raw,
    family: 'unknown',
    ok: false,
    code: 'no-directory',
    message: '',
    modelPath: '',
    modelFile: '',
    onnxFiles: [],
    tokensPath: '',
    voicesPath: '',
    dataDir: '',
    lexicon: '',
    ruleFsts: '',
    sampleRate: 24000,
    speakers: [],
    defaultVoice: '',
    missing: [],
    onnxCommunityLayout: false,
    hasChineseLexicon: false,
    hasEspeakData: false,
    kokoroLang: '',
  }
  if (!raw) {
    if (rawInput) return { ...base, code: 'not-absolute', message: `请填写绝对路径（例如 D:\\models\\... 或 /home/...），不支持相对路径：${rawInput.slice(0, 80)}` }
    return { ...base, message: '尚未选择本地模型目录' }
  }

  let dir = raw
  let explicitModel = ''
  if (isFile(raw) && raw.toLowerCase().endsWith('.onnx')) {
    explicitModel = raw
    dir = dirname(raw)
  } else if (!isDir(dir)) {
    return { ...base, code: 'not-found', message: `目录不存在或不可访问：${dir}` }
  }
  base.dir = dir
  base.modelDirectory = dir

  let entries
  try { entries = readdirSync(dir) } catch (e) { return { ...base, code: 'unreadable', message: `无法读取目录：${e.message}` } }

  const onnxFiles = entries.filter(f => f.toLowerCase().endsWith('.onnx') && isFile(join(dir, f))).sort()
  base.onnxFiles = onnxFiles

  const hasVoicesBin = entries.includes('voices.bin') && isFile(join(dir, 'voices.bin'))
  const hasVoicesFolder = isDir(join(dir, 'voices'))
  const hasTokenizerJson = entries.includes('tokenizer.json')
  const family = options.familyHint === 'kokoro' || options.familyHint === 'vits'
    ? options.familyHint
    : hasVoicesBin || (hasVoicesFolder && hasTokenizerJson)
      ? 'kokoro'
      : 'vits'
  base.family = family

  // Detect onnx-community Kokoro export layout (incompatible with sherpa OfflineTts without sherpa package files).
  base.onnxCommunityLayout = family === 'kokoro' && hasVoicesFolder && !hasVoicesBin

  const modelFile = chooseModelFile(dir, onnxFiles, {
    family,
    preferredModelFile: explicitModel ? basename(explicitModel) : (options.preferredModelFile || ''),
    precision: options.precision || 'auto',
  })
  if (modelFile) {
    base.modelFile = modelFile
    base.modelPath = join(dir, modelFile)
  }

  const missing = []
  if (!modelFile) missing.push('缺少 .onnx 模型文件')

  if (family === 'kokoro') {
    const tokens = join(dir, 'tokens.txt')
    const voices = join(dir, 'voices.bin')
    if (!isFile(tokens)) missing.push('缺少 tokens.txt')
    else base.tokensPath = tokens
    if (!isFile(voices)) {
      if (hasVoicesFolder) missing.push('缺少合并后的 voices.bin（当前是 voices/*.bin 散文件目录，sherpa-onnx 需要合并格式）')
      else missing.push('缺少 voices.bin')
    } else base.voicesPath = voices

    const dataDir = join(dir, 'espeak-ng-data')
    if (isDir(dataDir)) base.dataDir = dataDir
    base.hasEspeakData = isDir(dataDir)
    base.hasChineseLexicon = isFile(join(dir, 'lexicon-zh.txt'))
    // Chinese characters go through lexicon-zh; OOV Latin words fall back to espeak-ng.
    // Using English G2P for that fallback avoids badly mangled English words in mixed
    // zh/en text (Kubernetes / Settings / Docker etc. read by a Chinese voice).
    base.kokoroLang = 'en'
    // Chinese text-normalization rules (dates, numbers, phone numbers) shipped with the model.
    base.ruleFsts = pickRuleFsts(dir)

    // Chinese lexicon first, then US English for bilingual mixed text.
    const lexNames = ['lexicon-zh.txt', 'lexicon-us-en.txt']
    const lexFiles = pickExisting(dir, lexNames)
    if (lexFiles.length === 0) {
      const fallback = entries.filter(f => /^lexicon.*\.txt$/i.test(f)).sort().map(f => join(dir, f))
      if (fallback.length) base.lexicon = fallback.join(',')
    } else base.lexicon = lexFiles.join(',')

    base.speakers = readOnnxSpeakerNames(base.modelPath) || []
    base.sampleRate = 24000
    // Default Mandarin female voice when present; otherwise speaker 0.
    base.defaultVoice = base.speakers.includes('zf_001') ? 'zf_001' : (base.speakers[0] || 'default')
    if (base.onnxCommunityLayout && !isFile(tokens)) {
      missing.push('当前像 onnx-community 原始导出目录（tokenizer.json + voices/），请改用 sherpa-onnx 打包格式模型（含 tokens.txt、voices.bin、lexicon-zh.txt）')
    }
  } else {
    // VITS / Piper / MeloTTS
    const tokens = join(dir, 'tokens.txt')
    if (!isFile(tokens)) missing.push('缺少 tokens.txt')
    else base.tokensPath = tokens

    const lex = join(dir, 'lexicon.txt')
    if (isFile(lex)) base.lexicon = lex
    const dataDir = join(dir, 'espeak-ng-data')
    if (isDir(dataDir)) base.dataDir = dataDir

    // Chinese text-normalization rule FSTs (dates, numbers, phone numbers) when shipped.
    base.ruleFsts = pickRuleFsts(dir)

    // Read speaker metadata from sidecar .onnx.json if present.
    let sidecar = null
    if (base.modelPath && isFile(`${base.modelPath}.json`)) {
      try { sidecar = JSON.parse(readFileSync(`${base.modelPath}.json`, 'utf8')) } catch {}
    }
    if (sidecar) {
      if (sidecar.audio && Number.isInteger(sidecar.audio.sample_rate) && sidecar.audio.sample_rate > 0) {
        base.sampleRate = sidecar.audio.sample_rate
      }
      const map = sidecar.speaker_id_map
      if (map && typeof map === 'object' && Object.keys(map).length > 0) {
        const pairs = Object.entries(map).map(([name, id]) => [name, Number(id)]).filter(([, id]) => Number.isInteger(id)).sort((a, b) => a[1] - b[1])
        base.speakers = pairs.map(([name]) => name)
      }
    }
    if (!base.speakers.length) base.speakers = ['default']
    base.defaultVoice = base.speakers[0]
  }

  base.missing = missing
  base.ok = missing.length === 0
  base.code = base.ok ? 'ready' : 'missing-files'
  base.message = base.ok
    ? `模型就绪（${family === 'kokoro' ? 'Kokoro' : 'VITS/Piper'}，${base.speakers.length} 个发音人，${base.sampleRate} Hz）`
    : missing.join('；')
  return base
}

/** Scan parent search directories (depth 1) for candidate model folders. */
export function scanModelSearchDirs(searchDirs, limit = 30) {
  const found = []
  const seen = new Set()
  for (const root of searchDirs || []) {
    const dir = normalizeUserPath(root)
    if (!dir || !isDir(dir)) continue
    const candidates = [dir]
    try {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('_')) candidates.push(join(dir, e.name))
      }
    } catch { continue }
    for (const c of candidates) {
      if (found.length >= limit) return found
      const key = c.toLowerCase()
      if (seen.has(key)) continue
      const info = inspectModelDirectory(c)
      if (info.family === 'unknown' && !info.onnxFiles.length) continue
      if (!info.onnxFiles.length) continue
      seen.add(key)
      found.push({
        dir: info.dir,
        family: info.family,
        modelFile: info.modelFile,
        ok: info.ok,
        sampleRate: info.sampleRate,
        speakersCount: info.speakers.length,
        defaultVoice: info.defaultVoice,
        message: info.message,
      })
    }
  }
  return found
}

/**
 * Built-in downloadable model presets for sherpa-onnx OfflineTts.
 * Every archive size and SHA-256 digest below was read from the official
 * GitHub release metadata (k2-fsa/sherpa-onnx, tag `tts-models`).
 */

const GITHUB_BASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models'

export const DOWNLOAD_SOURCES = {
  auto: '自动选择（探测官方直连与国内镜像）',
  official: 'GitHub 官方直连',
  mirror: '国内镜像加速（gh-proxy.com，仍校验官方 SHA-256）',
}

export const GITHUB_MIRROR_PREFIX = 'https://gh-proxy.com/'

export const MODEL_PRESETS = [
  {
    id: 'kokoro-v1_1-fp32',
    label: 'Kokoro v1.1 中文多语言（FP32 高精度 · 推荐）',
    shortLabel: 'Kokoro v1.1 FP32（推荐）',
    family: 'kokoro',
    archiveName: 'kokoro-multi-lang-v1_1.tar.bz2',
    url: `${GITHUB_BASE}/kokoro-multi-lang-v1_1.tar.bz2`,
    sha256: '6875844c082121da6e448dcb1e7f22f579042589e48611907a7d4913e88bed62',
    bytes: 364828737,
    targetDirName: 'kokoro-multi-lang-v1_1',
    diskEstimateBytes: 440 * 1000 * 1000,
    description: '103 个发音人（中文女声/男声 + 英文），中英混读自然。CPU 实测比 INT8 快约 3.7 倍，原生 24kHz。',
    recommended: true,
  },
  {
    id: 'kokoro-v1_1-int8',
    label: 'Kokoro v1.1 中文多语言（INT8 小体积下载）',
    shortLabel: 'Kokoro v1.1 INT8',
    family: 'kokoro',
    archiveName: 'kokoro-int8-multi-lang-v1_1.tar.bz2',
    url: `${GITHUB_BASE}/kokoro-int8-multi-lang-v1_1.tar.bz2`,
    sha256: '6ea79a9e7384721688b715d0fd4075a057559ca98e82b17760ead993918c777c',
    bytes: 147082503,
    targetDirName: 'kokoro-int8-multi-lang-v1_1',
    diskEstimateBytes: 230 * 1000 * 1000,
    description: '下载体积约 147MB（解压后约 210MB），音色与 FP32 相同。注意：部分 x86 CPU 上 INT8 推理比 FP32 慢。',
    recommended: false,
  },
  {
    id: 'piper-xiaoya-int8',
    label: 'Piper 小雅中文（14MB 超轻量 · 极速）',
    shortLabel: 'Piper 小雅（14MB 轻量）',
    family: 'vits',
    archiveName: 'vits-piper-zh_CN-xiao_ya-medium-int8.tar.bz2',
    url: `${GITHUB_BASE}/vits-piper-zh_CN-xiao_ya-medium-int8.tar.bz2`,
    sha256: 'eab027e194e70289233cf12308373611fa4e2e96ef2d97354ef433ab663d831f',
    bytes: 14016124,
    targetDirName: 'vits-piper-zh_CN-xiao_ya-medium-int8',
    diskEstimateBytes: 35 * 1000 * 1000,
    description: 'VITS / Piper 架构，仅 14MB 下载，CPU 上几乎即时出声。单一女声，22.05kHz，适合低配置或零延迟场景。',
    recommended: false,
  },
  {
    id: 'melo-tts-zh-en',
    label: 'MeloTTS 中英双语（VITS 多说话人）',
    shortLabel: 'MeloTTS 中英双语',
    family: 'vits',
    archiveName: 'vits-melo-tts-zh_en.tar.bz2',
    url: `${GITHUB_BASE}/vits-melo-tts-zh_en.tar.bz2`,
    sha256: '826530766943389dad1512371db97997f51676922039268178105d79b5db8217',
    bytes: 167218472,
    targetDirName: 'vits-melo-tts-zh_en',
    diskEstimateBytes: 220 * 1000 * 1000,
    description: 'MeloTTS 中英双语模型（sherpa-onnx VITS 格式），语速自然，适合中英混排回复。',
    recommended: false,
  },
]

export function getPreset(presetId) {
  return MODEL_PRESETS.find(p => p.id === presetId)
}

/**
 * Build an ordered list of candidate URLs for one preset from a mirror preference.
 * Auto mode tries the mirror first or official first depending on probe results;
 * here we return the ordered candidate pool used after probing.
 */
export function candidateUrls(preset, mirror = 'auto') {
  if (mirror === 'official') return [preset.url]
  if (mirror === 'mirror') return [`${GITHUB_MIRROR_PREFIX}${preset.url}`]
  return [`${GITHUB_MIRROR_PREFIX}${preset.url}`, preset.url]
}

/** Candidate URLs ordered by a live HEAD probe (official first if it answers fast). */
export function orderedProbeUrls(preset, mirror = 'auto') {
  const mirrorUrl = `${GITHUB_MIRROR_PREFIX}${preset.url}`
  if (mirror === 'official') return [preset.url]
  if (mirror === 'mirror') return [mirrorUrl]
  return ['probe', preset.url, mirrorUrl]
}

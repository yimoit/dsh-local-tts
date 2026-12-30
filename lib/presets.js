/**
 * Built-in downloadable model presets for sherpa-onnx OfflineTts.
 * Every archive size and SHA-256 digest below was read from the official
 * GitHub release metadata (k2-fsa/sherpa-onnx, tag `tts-models`).
 *
 * License policy: bundled downloadable presets are limited to permissively
 * licensed weights (Apache-2.0 / MIT) so commercial users are not misled.
 * Users may still point `modelDirectory` at any compatible local model folder
 * they obtained themselves (then its own MODEL_CARD license governs).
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
    license: 'Apache-2.0',
    licenseUrl: 'https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh',
    archiveName: 'kokoro-multi-lang-v1_1.tar.bz2',
    url: `${GITHUB_BASE}/kokoro-multi-lang-v1_1.tar.bz2`,
    sha256: '6875844c082121da6e448dcb1e7f22f579042589e48611907a7d4913e88bed62',
    bytes: 364828737,
    targetDirName: 'kokoro-multi-lang-v1_1',
    diskEstimateBytes: 440 * 1000 * 1000,
    description: '103 个发音人（100 个中文女声/男声 + 3 个英文音色），原生 24kHz；自动启用数字/日期规则与英文 G2P，中英混读更稳定。CPU 实测比 INT8 快约 3.7 倍。',
    recommended: true,
  },
  {
    id: 'kokoro-v1_1-int8',
    label: 'Kokoro v1.1 中文多语言（INT8 小体积下载）',
    shortLabel: 'Kokoro v1.1 INT8',
    family: 'kokoro',
    license: 'Apache-2.0',
    licenseUrl: 'https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh',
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
    id: 'melo-tts-zh-en',
    label: 'MeloTTS 中英双语（VITS 多说话人）',
    shortLabel: 'MeloTTS 中英双语',
    family: 'vits',
    license: 'MIT',
    licenseUrl: 'https://huggingface.co/myshell-ai/MeloTTS-Chinese',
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

/** Ordered candidate URLs for one preset from a mirror preference. */
export function candidateUrls(preset, mirror = 'auto') {
  if (mirror === 'official') return [preset.url]
  if (mirror === 'mirror') return [`${GITHUB_MIRROR_PREFIX}${preset.url}`]
  return [`${GITHUB_MIRROR_PREFIX}${preset.url}`, preset.url]
}

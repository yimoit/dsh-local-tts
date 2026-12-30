# dsh-local-tts — Local TTS for DeepSeek Harness

为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 提供**本地开源模型语音朗读**，并能在设置面板里一键切换「本地模型 / DeepSeek 云端 / 自动」——就像官方「语音输入」可以在云端识别和本地 SenseVoice 之间切换一样。

底层使用 DSH 安装包内置的 `sherpa-onnx-node`（`OfflineTts` C++ 原生推理），**不需要安装 Python，不需要外部 TTS 服务，本地模式完全离线免费、不把文本发给任何云端**。

![CI](https://github.com/yimoit/dsh-local-tts/actions/workflows/ci.yml/badge.svg)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![npm](https://img.shields.io/npm/v/dsh-local-tts.svg)

---

## 功能特性

- **复用官方朗读体验**：直接使用官方 `read-aloud` 与 `ui-read-aloud` 提供的回复下方「朗读」按钮、分段合成、停止播放和 Markdown 过滤（代码块/表格默认跳过）。
- **设置里下拉切换引擎**：本地开源模型 / DeepSeek 云端 / 自动（本地就绪优先用本地）。切换通过官方 `configEditor.edit` 持久化，立即生效、重启保留；`text-to-speech` 行重挂时本地 provider 自动重注册。
- **零第三方运行时依赖**：插件代码只使用 Node 内置模块和 DSH 宿主基线，不往 profile 引入第三方 npm 包，不含原生编译脚本。
- **支持自己安装模型**：粘贴本地模型文件夹绝对路径即可使用（只检查文件完整性，不强制哈希）；也可添加「模型搜索父目录」，自动列出目录下所有模型快速切换。
- **宽松许可的内置预设下载**：内置 3 个 Apache-2.0 / MIT 许可模型包一键下载，带官方 SHA-256 与大小校验、国内镜像加速、断流自动换源、进度条和取消功能。
- **音色与朗读参数**：自动读取 ONNX 模型内嵌的 `speaker_names` 音色列表与原生采样率；支持语速（0.5~2.0x）、CPU 线程数、空闲自动释放内存（独立子进程运行，不卡 DSH Host 主进程）。
- **中英混读优化**：Kokoro 自动启用模型自带的 `date-zh.fst` / `number-zh.fst` / `phone-zh.fst` 规则 FST，并让英文词表外的词走英文 G2P（`lang=en`），修复中文语境下数字/日期被读成英文或吞字、英文词被中文规则读坏的问题。
- **独立本地试听**：在面板里选音色直接试听，与当前引擎互不影响；支持合成中取消，离开页面自动取消不会延迟发声。

## 兼容性

- **DSH 版本**：`>=0.4.0-rc.2 <0.5.0-0`（已在 Desktop `0.4.0-rc.2` 上实测）。
- **运行平台**：推理使用 DSH 自带的 `sherpa-onnx-node` 原生库（`sherpa-onnx-node` 在 DSH 支持的平台上有对应原生包即可运行）；模型一键下载解压使用系统 `tar`（Windows 10+、macOS、主流 Linux 均内置 `tar`，支持 `.tar.bz2`）。目前主要在 **Windows 11 x64** 上实测。

## 安装与启用

### 方式一：从 npm 安装（推荐，支持插件管理里一键更新版本）

在 DSH 侧边栏打开 **插件 → 添加插件**，输入包名：

```
dsh-local-tts
```

或在终端用 DSH CLI 安装到目标 profile（具体子命令以 `dsh plugin --help` 为准）：

```bash
dsh plugin --profile desktop add dsh-local-tts@latest
```

### 方式二：从 GitHub 直接安装

在「插件 → 添加插件」输入：

```
github:yimoit/dsh-local-tts
```

> 国内网络直连 GitHub 克隆可能不稳定，建议优先使用 npm 安装。

### 方式三：本地目录开发安装

把本仓库克隆到本地，在 DSH「插件 → 添加插件 → 本地目录」选择本目录，或通过维护者工具执行 `install_bundle` 指向本目录绝对路径。

### 启用注意事项（重要）

启用 **`dsh-local-tts`** 后，**请保持官方「语音朗读 (Read aloud)」（`@deepseek-ai/dsh-read-aloud-bundle`）的总开关为关闭状态**。

- 原因：本 bundle 的 `cordis.patch.yml` 已经插入了官方朗读所需的 4 行组件（`text-to-speech`、`text-to-speech-deepseek`、`read-aloud`、`ui-read-aloud`），与官方包插入的**行 ID 相同**。两者同时开启**不会弹出报错**，而是会**共用同一批组件行、互相覆盖设置**。
- 因此你在官方「语音朗读」页看到「总开关关闭但组件显示运行中」、或者页面里仍写「按字符计费」的官方固定说明文案，都是共享组件导致的正常现象——**实际用哪个引擎发声，以「本地 TTS 语音朗读」详情页顶部状态条为准**。
- 在本插件详情页下方的「包含的组件」列表里，请保持 5 行全部开启，**不要单独关闭其中某一行**。

## 使用方法

1. 打开 **插件 → 本地 TTS 语音朗读**，在详情页的 **「本地语音设置」** 面板中操作：
   - 在「内置模型包」里选择一个预设点击 **「下载模型」**（或在「模型目录」输入框粘贴你自己下载解压好的模型目录绝对路径，点 **「检测并应用」**）；
   - 确认顶部 **「朗读引擎」** 下拉为 **「本地开源模型（免费离线，不上传文本）」**；
   - 选择喜欢的本地音色（Kokoro 有 103 个发音人，名称带 `中文女声` / `中文男声` / `英语女声` 等标注），点击 **「▶ 试听当前音色」** 试听，按喜好调节语速。
2. 回到对话页，等助手回复完成后点击回复下方的 **「朗读」** 即可离线朗读。再点一次停止。

> **找不到「朗读」按钮？** 官方逻辑是只在当前引擎 `ready` 时显示按钮。如果按钮消失，请回来看本面板顶部状态条：通常是本地模型目录缺文件，或切到了 DeepSeek 云端但还没登录 DeepSeek / 配 API Key。

## 内置可下载模型预设（全部宽松许可）

所有预设均来自上游 `k2-fsa/sherpa-onnx` 官方 GitHub Release（tag `tts-models`），下载后强制核对官方发布的大小与 SHA-256 哈希；走镜像加速通道时同样逐字节校验，解压包内保留上游原始 `LICENSE` 文件。

| 预设 | 下载大小 | 许可证 | 特点 |
| --- | --- | --- | --- |
| **Kokoro v1.1 FP32（推荐）** | 约 365 MB | Apache-2.0 | 103 个发音人（中/英文音色），中英混读自然，原生 24kHz，本机 CPU 实测比 INT8 快约 3.7 倍 |
| **Kokoro v1.1 INT8** | 约 147 MB | Apache-2.0 | 下载体积小；注意在部分 x86 CPU 上 INT8 推理反而比 FP32 慢 |
| **MeloTTS 中英双语** | 约 167 MB | MIT | VITS 架构中英双语模型，语速自然 |

下载源默认「自动选择」（探测官方直连与国内镜像），也可手动指定「GitHub 官方直连」或「国内镜像加速（gh-proxy）」。`gh-proxy.com` 只是字节传输代理，文件必须通过官方 SHA-256 校验才会被解压使用。

## 使用你自己下载的模型

### 支持的目录格式（sherpa-onnx 打包格式）

**Kokoro 模型目录需包含**：
- `model.onnx`（FP32）或 `model.int8.onnx`（`int8` 权重）
- `tokens.txt`
- `voices.bin`（合并后的音色向量文件）
- 强烈建议同时包含官方中文模型包自带的 `lexicon-zh.txt`（中文注音词表）、`lexicon-us-en.txt` 与 `espeak-ng-data/` 目录——缺前两者时插件虽然允许加载但会给出黄色提示，中文可能发音不准或失败。

**VITS / Piper / MeloTTS 模型目录需包含**：
- `.onnx` 模型文件（若目录内有多个 `.onnx`，可在面板下拉指定具体用哪个文件）
- `tokens.txt`
- 可选：`lexicon.txt`、`espeak-ng-data/`、数字/日期规则 `date.fst` / `number.fst` / `phone.fst`（存在时自动启用文本归一化）。VITS 的采样率与多发音人映射会优先从旁边的 `<模型名>.onnx.json` 读取。

> **格式不兼容提醒**：HuggingFace `onnx-community` 的原始导出格式（`tokenizer.json` + `voices/*.bin` 散文件目录）**不是** sherpa-onnx 格式。填这种目录时面板会明确提示原因，请改用上方预设下载或 k2-fsa 官方打包的压缩包。

### 自备模型的许可证责任（请阅读）

你手动放进来的模型由你自行获取和管理，许可证以该模型的 `MODEL_CARD` 为准，**不受本插件 MIT 许可证覆盖**。同为 Piper 音色的模型许可差别很大，例如常见中文音色 **「小雅」（`zh_CN-xiao_ya-medium`）使用标贝 BZNSYP 数据集，仅限非商业用途**。商用场景请务必确认你使用的模型权重允许商用。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 性能与安全实测参考

- **速度（Windows x64 CPU 实测，8 线程）**：Kokoro v1.1 FP32 合成 6.5 秒语音约 2.3 秒；INT8 同文本约 8.5 秒。流式首包到达时间约 0.16~0.9 秒。
- **早停响应**：点击停止后约 35ms 内中断原生 `generateAsync` 推理，后续任务不受影响。
- **可懂度验证**：开发测试中多次使用 DSH 本地缓存的 SenseVoice 对合成 PCM 做回听识别，中文与混合英文短句识别字字一致、无乱码。
- **隐私与计费底线**：本地模型未就绪时 provider 返回 `failed`（而非 `unavailable`），不会触发官方回退或登录提示，也**不会偷偷改用付费 DeepSeek 云端**。本地模式下所有文本与音频均在本地子进程处理。

## 常见问题（FAQ）

- **怎么切回付费 DeepSeek 云端朗读？**
  面板顶部「朗读引擎」下拉选择 `DeepSeek 云端`。需要你的 DSH 已登录 DeepSeek 账号或配置了 DeepSeek API Key（未登录时面板会给出「去登录 DeepSeek」按钮）。切到云端后，已加载的本地模型会在空闲超时后自动释放内存，也可点面板底部「释放内存」立即腾出。
- **空闲自动释放内存是什么意思？**
  默认 10 分钟没有朗读请求时自动结束本地推理 worker 子进程以释放几百 MB 内存，模型文件保留在硬盘上。下次点「朗读」会自动唤醒并加载（Kokoro FP32 实测加载约 1~1.5 秒）。如果你追求每次都零延迟，可改为「常驻内存」。
- **官方详情页的音色下拉框在哪里？**
  官方的音色下拉框在**官方「语音朗读 (Read aloud)」详情页**（不在本插件详情页内），本插件详情页里有我们自己的音色下拉和试听按钮，直接用本页的即可（两处写的是同一个 `voice` 偏好）。
- **以后想停用本插件、改回官方 Read aloud 包怎么做？**
  **请先在面板把朗读引擎切到 `DeepSeek 云端`，再关闭本插件并开启官方包**。否则 profile 的 `cordis.patch.yml` 里残留的 `defaultProvider: local-sherpa-tts` 会在本插件卸载后指向不存在的 provider，导致官方喇叭不显示。（真遇到了也不用慌：在官方包的音色下拉前没有反应时，重新开启本插件切一次引擎，或手动把 profile 补丁里 `text-to-speech.defaultProvider` 改回 `deepseek-tts` 即可。）
- **能否和旧的 `dsh-local-voice`（按住 Ctrl+Shift 说话插件）共存？**
  可以，但不要同时启用 `dsh-local-voice` 的 TTS 部分把 `defaultProvider` 改成 `kokoro-local`。`dsh-local-voice` 的旧覆盖配置（如 `kokoro-local`）如果残留在 profile `cordis.patch.yml` 里，首次使用前请确认面板顶部显示的当前引擎是 `local-sherpa-tts`（本插件切换一次引擎即会自动修正该 profile 覆盖值）。
- **中英文混合朗读时英文单词/数字读得很怪？**
  先确认使用的版本已包含混读修复：Kokoro 会自动加载模型目录里的 `date-zh.fst` / `number-zh.fst` / `phone-zh.fst`（若存在）并传 `lang=en`，中文由 `lexicon-zh.txt` 处理，英文词由 `lexicon-us-en.txt` / espeak 英文 G2P 处理。改完后需重新加载插件/重启 DSH 才会生效。如果个别英文词仍带口音，可换音色试试：Kokoro v1.1 的 103 个音色里有 100 个中文音色和 3 个英文音色（`af_maple` / `af_sol` / `bf_vale`），中文音色读英文会有口音且不同音色差异明显，实测中文男声 `zm_010` 混读更清楚；英文音色读中文会明显跑调，不建议中英混排时使用。也可临时切 `DeepSeek 云端` 引擎对比。

## 开发与测试

本包零第三方依赖，测试分为「离线纯单测」和「可选真机模型测试」两类：

```bash
# 1. 离线单测与设计规范审计（不需要下载模型，CI 默认跑这组）
npm test

# 2. 发布前完整自检（含 npm pack --dry-run 文件白名单与体积检查）
npm run verify:release

# 3. 可选：真实子进程推理 + SenseVoice 回听冒烟测试
# 先下载好测试模型放到同一父目录，再设环境变量 LTT_MODEL_ROOT 指向它：
# 需要子目录：kokoro-multi-lang-v1_1 与 vits-piper-zh_CN-xiao_ya-medium-int8
# 使用 Electron 可执行文件并以 ELECTRON_RUN_AS_NODE=1 运行（Windows PowerShell 示例）：
$env:ELECTRON_RUN_AS_NODE = "1"
$env:LTT_MODEL_ROOT = "D:\models\tts"
& "C:\Path\To\DeepSeek Harness.exe" tests/worker-smoke.mjs

# 4. 可选：完整 Host apply() 集成测试（真实 HTTP、模拟 textToSpeech 重挂）
# 默认测引擎切换与鉴权路由；设 LTT_MODEL_ROOT 加测真实合成与断连取消；
# 额外设 RUN_DOWNLOAD_TEST=1 才会真实联网下载模型（约 147MB）测试 SHA256 与解压流程。
$env:ELECTRON_RUN_AS_NODE = "1"
$env:LTT_MODEL_ROOT = "D:\models\tts"
& "C:\Path\To\DeepSeek Harness.exe" tests/host-integration.mjs
```

目录结构说明：
- `index.js` — Host 入口：HTTP 路由与 SSE 状态推送、`configEditor` 引擎切换、`ctx.inject` 动态注册 provider。
- `client.js` — 浏览器设置面板：纯 `React.createElement` 与主题 token 样式，无外部打包依赖。
- `lib/presets.js` — 可下载预设清单、官方 URL、SHA-256 与大小。
- `lib/model-inspect.js` — 模型目录检查、ONNX 内嵌 `speaker_names` 元数据读取。
- `lib/worker-manager.js` — 子进程生命周期、FIFO 串行队列、取消与空闲卸载。
- `lib/downloader.js` — 多源测速下载、SHA-256 校验、防路径穿越解压。
- `worker/tts-worker.cjs` — 独立推理子进程入口（`OfflineTts` + `enableExternalBuffer: false`）。
- `scripts/verify-release.mjs` — CI / Release 共用的发布自检脚本。

维护者发布到 npm / GitHub 的完整步骤见 [PUBLISHING.md](PUBLISHING.md)。

---

## English overview

**dsh-local-tts** adds local open-source speech synthesis to DeepSeek Harness read-aloud, using the `sherpa-onnx-node` runtime already bundled with DSH — no Python, no external TTS server required.

### Highlights
- **Stock speaker button**: reuses the official `read-aloud` remote and `ui-read-aloud` action button.
- **Engine selector in settings**: switch between **Local model**, **DeepSeek cloud**, and **Auto** from the bundle detail page (`Plugins -> Local TTS -> Local TTS settings`). Switching persists through the official `configEditor` and survives restarts; local provider re-registers automatically when `text-to-speech` remounts.
- **Bring your own model folder**: point to any compatible sherpa-onnx **Kokoro** or **VITS/Piper** model directory (absolute path, `tokens.txt` required; Kokoro also needs `voices.bin`). Optional one-click download for 3 permissively licensed presets (Kokoro v1.1 FP32, Kokoro v1.1 INT8 — Apache-2.0; MeloTTS zh-en — MIT) with official SHA-256 verification.
- **Tunable playback**: 103 Kokoro voices auto-detected from ONNX metadata, speed `0.5–2.0x`, CPU thread count, idle memory unload, independent voice audition with cancellation.
- **Privacy & cost safety**: in local mode text never leaves your machine. If local model files are missing or invalid, read-aloud becomes unavailable rather than silently falling back to billed DeepSeek cloud synthesis.

### Compatibility & install
- Requires DSH `>=0.4.0-rc.2 <0.5.0-0` (tested on `0.4.0-rc.2`).
- Install via **Plugins → Add plugin**: enter `dsh-local-tts` from npm, or `github:yimoit/dsh-local-tts`.
- **Important**: keep the official `Read aloud` bundle (`@deepseek-ai/dsh-read-aloud-bundle`) master toggle **off** while this bundle is enabled — both insert the same component row IDs and share those rows (no error dialog, settings overwrite each other). Keep all 5 rows under *Included components* on this bundle's page enabled.

### License
Plugin code: **MIT** (see [LICENSE](LICENSE)). Bundled downloadable presets are Apache-2.0 or MIT weights from upstream `k2-fsa/sherpa-onnx` releases. User-supplied local models are governed by their own model licenses (note: some Piper voices such as `zh_CN-xiao_ya` use non-commercial datasets). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

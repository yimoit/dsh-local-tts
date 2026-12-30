# dsh-local-tts（本地 TTS 语音朗读）

参考官方「语音输入（SenseVoice 云端/本地可切换）」的思路，为 DeepSeek Harness 提供**可切换引擎的本地开源 TTS 语音朗读**插件：

- **复用官方喇叭按钮**：助手回复下方出现官方朗读按钮（分段朗读、点击停止、Markdown 过滤均由官方 `read-aloud` 与 `ui-read-aloud` 提供）。
- **设置里直接切换引擎**：在「插件 → 本地 TTS 语音朗读」详情页的设置面板中，可下拉切换 **本地开源模型 / DeepSeek 云端 / 自动**（立即生效并持久化，无需手改 `cordis.patch.yml`）。
- **本地推理免 Python、免外部服务**：直接使用 DSH 安装包内置的 `sherpa-onnx-node`（`OfflineTts` C++ 原生推理），在独立的 Node 子进程里跑 ONNX 模型（`enableExternalBuffer: false` 兼容 Electron V8 内存限制）。
- **支持你自己安装的模型**：既支持粘贴任意本地模型文件夹路径（只做文件完整性检查，不强制哈希），也提供 4 个官方打包模型预设一键下载（带官方 SHA-256 校验、镜像加速、断流自动换源）。
- **隐私与成本**：本地模式下所有文本与音频均在本机处理，不联网、不上传文本、不按字计费。

## 为什么本地 Kokoro 推荐 FP32 而不是 INT8

在本机（Windows x64 CPU）用内置 `sherpa-onnx-node` 实测：

- Kokoro v1.1 FP32（8 线程）：合成 6.5 秒语音约 **2.3 秒**，流式首包 **0.16~0.88 秒**。
- Kokoro v1.1 INT8（8 线程）：同样文本约 **8.5 秒**（部分 x86 CPU 上 INT8 算子反而更慢）。
- 连续多次合成同一文本，使用 DSH 本地 SenseVoice 回听识别，结果字字一致、无乱码。

## 模型目录格式要求（重要）

请使用 **sherpa-onnx 打包格式**的开源模型（官方仓库 `csukuangfj/...` 或 GitHub `k2-fsa/sherpa-onnx` 的 `tts-models` Release 压缩包）：

### 1. Kokoro（如 `kokoro-multi-lang-v1_1`）
目录内需包含：
- `model.onnx`（FP32，推荐）或 `model.int8.onnx`
- `tokens.txt`
- `voices.bin`（合并后的音色文件）
- 推荐同时包含 `espeak-ng-data/` 目录与 `lexicon-zh.txt` / `lexicon-us-en.txt`（中文分词注音与中英混读需要，官方压缩包已自带）

> 注意：HuggingFace `onnx-community` 原始导出目录（`tokenizer.json` + `voices/*.bin` 散文件，没有 `tokens.txt` / `voices.bin` / `lexicon-zh.txt`）**不是** sherpa-onnx 格式，插件检测到这种目录会给出明确提示。请使用官方打包压缩包。

### 2. VITS / Piper / MeloTTS
目录内需包含：
- `.onnx` 模型文件（如 `zh_CN-xiao_ya-medium.onnx`）
- `tokens.txt`
- 可选：`lexicon.txt`、`espeak-ng-data/`、规则文件 `date.fst` / `number.fst` / `phone.fst`（存在时插件会自动启用数字与日期归一化）

如果目录内有多个 `.onnx`，可以在设置面板里下拉指定具体使用哪个权重文件。

## 内置可下载预设（全部校验官方 SHA-256）

| 预设 | 压缩包大小 | 说明 |
| --- | --- | --- |
| Kokoro v1.1 FP32（推荐） | 约 365 MB | 103 个发音人，中英混读自然，CPU 上比 INT8 快 |
| Kokoro v1.1 INT8 | 约 147 MB | 下载体积小，但部分 CPU 上推理慢 |
| Piper 小雅中文 INT8 | 约 14 MB | 超轻量、秒出声音、单女声 |
| MeloTTS 中英双语 | 约 167 MB | VITS 架构中英双语 |

预设压缩包来自 `https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models`。下载器默认自动探测官方直连与 `gh-proxy.com` 镜像，无论走哪个源都校验官方发布的 SHA-256；解压前检查所有归档条目防止路径穿越。

## 安装与使用

1. 在 DSH「插件」中通过本地目录安装本仓库根目录（`install_bundle` 或「添加插件 → 选择本地目录」），并启用 **`dsh-local-tts`**。
2. **不要同时启用官方 `@deepseek-ai/dsh-read-aloud-bundle`**。本 bundle 的 `cordis.patch.yml` 已经插入了官方朗读所需的 4 行（`text-to-speech`、`text-to-speech-deepseek`、`read-aloud`、`ui-read-aloud`）。两者同时开启**不会弹出「行 ID 重复」报错**，而是因为插入的行 ID 相同而**共用同一批组件行**：结果两个插件包的总开关都显示开启、两边详情页设置互相覆盖，更加隐蔽。
   - 因此你会在官方「语音朗读 (Read aloud)」详情页看到「总开关关闭、4 个组件却运行中」，或看到官方固定的「按字符计费 / DeepSeek 语音指南」静态说明文案——这些都是共享组件行的正常现象，实际由哪个引擎发声以 **「本地 TTS 语音朗读」页顶部状态条** 为准。
   - 在本插件详情页下方的「包含的组件」列表里，请保持 5 行全部开启，**不要单独关闭其中某一行**（例如单独关掉 `local-tts` 会卸载本地 provider 和设置接口）。
3. 打开 **插件 → 本地 TTS 语音朗读 → 详情页**，在下方的「本地语音设置」面板里：
   - 选择本地模型目录（点「设为本地模型」切换已有模型，或点「下载模型」下载预设）；若当前引擎是 DeepSeek 云端，可点击预设上方提示条中的「切为本地模型朗读」一键切回本地；
   - 选择音色、语速（0.5~2.0 倍）、CPU 线程数，点击「试听当前音色」试听（试听独立于当前引擎，合成中也可点「取消合成」，离开页面自动取消，不会延迟发声）；
   - 确认朗读引擎为「本地开源模型」（顶部状态条显示「本地开源模型（免费离线）」）。
4. 回到对话页面，等助手回复完成后，点击回复下方的 **「朗读」** 按钮即可朗读。若找不到该按钮，说明当前引擎未就绪（如本地目录缺文件或云端未登录），请以本页顶部状态条提示为准。

## 常见问题

- **切回付费 DeepSeek 朗读**：在面板顶部「朗读引擎」下拉选择 `DeepSeek 云端`。插件会通过 DSH 官方 `configEditor.edit` 把 `text-to-speech.defaultProvider` 改为 `deepseek-tts` 并写入 profile patch，重启后依然保持。切到云端后本地模型默认驻留内存直到空闲超时，也可在面板点「释放内存」立即释放。
- **之后想彻底停用本插件、改回官方 `@deepseek-ai/dsh-read-aloud-bundle`**：**请先在面板把朗读引擎切到 `DeepSeek 云端`，再关闭本插件并开启官方包**。否则 profile 级 `cordis.patch.yml` 里的 `defaultProvider: local-sherpa-tts` 会覆盖官方包的默认值，而本插件关闭后 `local-sherpa-tts` 不再注册，官方喇叭会因 provider 缺失而不显示。（我们的面板遇到这种情况会给出提示，重新在下拉框选一次引擎也能恢复。）
- **显存/内存占用**：Kokoro FP32 模型加载后约占几百 MB 内存，运行在独立子进程中，不会阻塞 DSH Host 主进程。默认空闲 10 分钟自动卸载模型释放内存（可在面板改为常驻或 5/30 分钟），下次点击喇叭会自动唤醒（约 1~2 秒）。
- **官方音色下拉在哪里**：官方 `ui-read-aloud` 的音色下拉框和「按字符计费」说明位于**官方「语音朗读 (Read aloud)」详情页**（不在本插件详情页内）。本插件详情页提供我们自己的「本地音色」下拉与「试听当前音色」按钮，直接用本页的即可（两侧写的是同一个 `voice` 偏好）。
- **与旧 `dsh-local-voice` 的关系**：本插件不依赖 Python、不依赖 `misaki`，与旧插件互不依赖。旧插件（`dsh-local-voice`）默认处于禁用状态即可；它的 provider id 为 `kokoro-local`，与本插件的 `local-sherpa-tts` 不同，不会互相覆盖。

## 开发与测试

```powershell
# 单元测试（模型检查、分句、provider 元数据、写盘异常与取消回归、manifest）
node --test tests/unit.test.mjs tests/design-audit.test.mjs

# 真实子进程推理测试（使用 ELECTRON_RUN_AS_NODE=1 运行）
# ELECTRON_RUN_AS_NODE=1 <DSH Electron> tests/worker-smoke.mjs

# 完整 Host apply() 集成测试（真实 HTTP、模拟 textToSpeech 重挂、真实预设下载校验）
# ELECTRON_RUN_AS_NODE=1 <DSH Electron> tests/host-integration.mjs
```

本插件代码许可证为 MIT；下载的模型遵循各自模型仓库的许可证（如 Kokoro Apache-2.0、Piper 各数据集许可）。

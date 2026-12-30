# Third-party notices (第三方声明)

`dsh-local-tts` 自身的源代码以 **MIT License** 发布（见 `LICENSE`）。

本插件**不打包、不重新分发**任何神经网络模型权重或原生运行时二进制。插件代码只包含对上游公开 API 的调用逻辑，以及从上游官方发布地址下载文件并核对 SHA-256 的下载器。

## 运行时依赖（由 DeepSeek Harness 自带，不随本包分发）

| 组件 | 许可证 | 说明 |
| --- | --- | --- |
| DeepSeek Harness（宿主） | 遵循 DeepSeek Harness 自身许可 | 提供 `textToSpeech` 注册表、`read-aloud` Remote、官方朗读按钮、Loader 与 `configEditor` |
| `sherpa-onnx` / `sherpa-onnx-node` | **Apache-2.0**（https://github.com/k2-fsa/sherpa-onnx ） | 本机 CPU ONNX 推理引擎，由 DSH 安装包内置，本插件在独立子进程中调用其 `OfflineTts` |
| ONNX Runtime（`sherpa-onnx` 原生包附带） | **MIT**（https://github.com/microsoft/onnxruntime ） | 底层推理运行时 |

## 内置可下载模型预设（均选用宽松许可权重）

本插件内置的 3 个可下载预设均来自 `k2-fsa/sherpa-onnx` 官方 GitHub Release（tag `tts-models`），发布包内保留上游原始 `LICENSE` 文件：

1. **Kokoro v1.1（FP32 与 INT8 两个预设）** — `hexgrad/Kokoro-82M-v1.1-zh`
   - 模型权重许可证：**Apache-2.0**
   - 上游模型卡：https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh
   - 上游项目：https://github.com/hexgrad/kokoro
   - 备注：上游模型卡说明其中文说话人训练数据由龙猫数据（LongMaoData）正式、许可地提供；另有少量众包英文语音片段（详情见上游模型卡）。

2. **MeloTTS 中英双语** — `myshell-ai/MeloTTS-Chinese` 等（打包于 `vits-melo-tts-zh_en.tar.bz2`）
   - 许可证：**MIT**
   - 上游项目：https://github.com/myshell-ai/MeloTTS
   - 上游模型卡：https://huggingface.co/myshell-ai/MeloTTS-Chinese

## 用户自行提供的本地模型（重要提示）

用户可以在设置面板中自行填写本机已有的 **Kokoro / VITS / Piper** 模型目录。此时模型由用户自行获取和管理，**其许可证由模型自身的 `MODEL_CARD` 或许可文件决定，不由本插件的 MIT 许可证覆盖**。

请注意：同为开源引擎的 Piper，不同音色的训练数据集许可差别很大。例如常见的中文 Piper 音色 **「小雅」`zh_CN-xiao_ya-medium` 使用标贝 BZNSYP 数据集，其 `MODEL_CARD` 明确标注 `License: Non-commercial use`（仅限非商业用途）**，商业使用需向数据提供方取得授权。正因为此原因，本项目不把该音色放进内置可下载预设中。商用部署前请务必逐一核对你实际使用的模型权重的许可条款。

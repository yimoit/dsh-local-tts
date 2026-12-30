# Changelog

本项目的所有重要变更都会记录在此文件中。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)，版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### 修复
- Kokoro 本地模型自动加载模型目录自带的 `date-zh.fst` / `number-zh.fst` / `phone-zh.fst` 文本规则（此前只对 VITS 生效），修复中文语境下数字、日期、百分比、电话号码被读成英文或吞字的问题。
- Kokoro 推理传递 `lang=en` 给英文 G2P 回退，修复混排文本中词典外英文词（如 `Kubernetes`、`Docker`、`Settings`）被读坏的问题；同步将该字段纳入 worker 重载签名。

## [1.0.1] - 2026-12-30

### 变更
- 发布流程改用 npm Trusted Publishing（GitHub OIDC），`.github/workflows/release.yml` 不再依赖 `NPM_TOKEN`。
- 推送 `v*` tag 即自动校验 tag/版本、运行发布校验、`npm publish --provenance` 并创建 GitHub Release。

## [1.0.0] - 2026-12-30

首个开源版本。

### 新增
- 通过 `ctx.textToSpeech.register` 将本地 provider（默认 id `local-sherpa-tts`）注册进官方朗读注册表，复用官方回复下方的「朗读」按钮与分段播放逻辑。
- 基于 DSH 内置 `sherpa-onnx-node`（`OfflineTts`）的独立 Node 子进程推理，支持 Kokoro、VITS / Piper 本地 ONNX 模型（`enableExternalBuffer: false` 兼容 Electron V8 内存限制）。
- 流式 PCM16 合成输出；点击停止时快速取消（实测约 35ms 中断原生生成）；空闲超时自动卸载模型释放内存。
- 「本地语音设置」面板：下拉切换本地 / DeepSeek 云端 / 自动三种引擎（经官方 `configEditor.edit` 持久化并热重载），`ctx.inject` 保证 `text-to-speech` 重挂后本地 provider 自动重注册。
- 模型目录管理：支持用户填写任意本地模型目录绝对路径（不强制哈希）、从已配置搜索目录快速选择、自动识别 ONNX 内嵌 `speaker_names` 音色列表与采样率。
- 内置 3 个宽松许可（Apache-2.0 / MIT）的可下载模型预设（Kokoro v1.1 FP32 / INT8、MeloTTS 中英双语），官方 SHA-256 与大小双重校验，支持国内镜像与断流换源、下载取消、解压路径安全检查。
- 音色选择、语速（0.5~2.0x）、CPU 线程数调节；独立于当前引擎的本地音色试听（支持合成中取消、按音色语言匹配试听文本、离开页面自动取消）。

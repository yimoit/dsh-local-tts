# 开源发布操作指南（维护者专用）

本文件给项目维护者记录 GitHub 开源、npm 发布与 DSH 社区插件市场收录的步骤。**此文件不会打进 `npm pack` 包里。**

## 当前状态（2026-12-30）

- **GitHub**：<https://github.com/yimoit/dsh-local-tts>（公开，默认分支 `main`，已推送）。
- **npm**：包名 `dsh-local-tts` 在 npmjs 未被占用（`https://registry.npmjs.org/dsh-local-tts` 返回 404），但**尚未发布**。本机 npm 未登录，且默认 registry 是腾讯镜像，发布时必须显式指定 `--registry=https://registry.npmjs.org`。
- **DSH 社区**（开放插件市场 dshopen.org）：**尚未提交收录**。社区要求先有公开的 npm 版本（或退回用固定 GitHub 提交收录）。

## 0. 发布前校验

```powershell
node scripts/verify-release.mjs
```

脚本会检查 `package.json` / locale / icon、跑离线单元与设计测试（21 项），并对 `npm pack --dry-run` 做白名单校验（16 个文件，约 47 kB，不含模型权重、测试与工作流）。

## 1. GitHub

仓库与 `origin` 已配置好，日常只需：

```powershell
git add .
git commit -m "..."
git push origin main
```

`package.json` 的 `repository` / `homepage` / `bugs` 与 README 的徽章、安装命令均已指向 `yimoit/dsh-local-tts`；只有转移仓库所有者时才需要改用户名。

## 2. npm 首次发布（当前卡在这一步，需要 npmjs 账号凭据）

### 方式 A：本地手动首发（最快，只需登录一次）

```powershell
# 必须带 --registry，否则会登录到腾讯镜像
npm login --registry=https://registry.npmjs.org

npm publish --registry=https://registry.npmjs.org --access public
npm view dsh-local-tts version --registry=https://registry.npmjs.org
```

发布成功会显示 `+ dsh-local-tts@1.0.0`。

注意：手动发完 1.0.0 后**不要**再推 `v1.0.0` tag，否则 `release.yml` 会再次执行 `npm publish` 并因版本已存在而失败。可以在 GitHub Releases 页面手动建一个 Release，或者从下一个版本起改走方式 B。

### 方式 B：GitHub Actions 自动发布 + GitHub Release

在 npmjs.com → Access Tokens 生成一个对 `dsh-local-tts` 有 **Read and write / publish** 权限的 Granular Access Token（或 Automation Token），然后在本机加入仓库 Secret：

```powershell
gh secret set NPM_TOKEN -R yimoit/dsh-local-tts
# 粘贴 token，回车

git tag v1.0.0
git push origin v1.0.0
gh run list -R yimoit/dsh-local-tts --limit 3
```

`v*` tag 会触发 `.github/workflows/release.yml`：校验 tag 与 `package.json` 版本一致 → `verify-release.mjs` → `npm publish --provenance --access public` → 生成 GitHub Release 并附 `.tgz`。

> 也可以改用 npm 的 Trusted Publishing（OIDC）：在 npmjs.com 把 `yimoit/dsh-local-tts` 的 `release.yml` 配成 trusted publisher，并去掉 workflow 对 `NODE_AUTH_TOKEN` 的依赖；首次仍需要登录 npmjs.com 做配置。

### 之后的版本发布

```powershell
# 1) 改 package.json version（如 1.0.1），更新 CHANGELOG.md
node scripts/verify-release.mjs
git add . && git commit -m "release: v1.0.1" && git push origin main
git tag v1.0.1
git push origin v1.0.1
```

在 `NPM_TOKEN` Secret 配好的前提下，推 tag 即自动发布。

## 3. 验证用户侧安装

- DSH 桌面版打开 **插件 → 添加插件**，输入 `dsh-local-tts`（或 `dsh-local-tts@1.0.0`）。
- 注意：本机 PATH 里的 `dsh` 是旧版 `0.2.1-rc.5`，而本插件 `engines.dsh` 要求 `>=0.4.0-rc.2 <0.5.0`；请以桌面应用内「插件」页为准，或确认 `dsh --version` 为 0.4.x 后再用 CLI。
- 启用本插件时保持官方「语音朗读 (Read aloud)」总开关关闭，避免两个包共用行互相覆盖设置。

## 4. 收录到 DSH 社区（开放插件市场 dshopen.org）

社区索引仓库：<https://github.com/polang233/dsh-plugin-index>。收录要求：

- 公开的 npm 版本（或者固定 40 位 GitHub 提交 SHA；能发 npm 时建议发 npm）；
- `package.json` 声明了 `dsh.bundle.patch`，且补丁文件在发布包里；
- 公开源码仓库 + 明确许可证（`license` 字段与 LICENSE 文件）；
- 用途清楚。中英文简介由维护者来写。

npm 发布成功后，提交收录申请：

<https://github.com/polang233/dsh-plugin-index/issues/new?template=plugin-add.yml>

- **插件地址 / Plugin link**：`dsh-local-tts`（或 `https://github.com/yimoit/dsh-local-tts`）
- **简短说明 / Summary**：例如「DeepSeek Harness 本地开源 TTS 语音朗读插件：基于 sherpa-onnx 的 Kokoro/VITS/Piper 离线朗读助手回复，支持一键下载预设模型、音色试听、语速/线程设置，并可切换 DeepSeek 云端引擎；完全本机推理，不按字计费。」
- **插件实际效果 / Screenshots**：可选，1–6 张真实使用截图（不含 Logo、装饰边框或广告图；提交前遮住密钥与个人信息）。
- **补充信息**：Logo 可用仓库里的 `icon.svg`；已验证 DSH 0.4.0-rc.2（Windows 桌面版）与 `node scripts/verify-release.mjs`；CI 按 ubuntu/windows × Node 22/24 矩阵运行同一校验。也可说明与官方 Read aloud 插件的区别（本地离线推理、可切换云端/本地/自动引擎、可自选模型文件夹）。

提交后由维护者核对归属、用途、许可证、补丁与入口并做安全审查，通过后加「已审查」标签并收录；之后默认跟随 npm 的 `latest`，新版本需要重新审查。

### 备用：自己的自定义插件索引（可选）

如果想自己托管 `index.json`（官方 `dsh-plugin-market` 的 `format: 1` 规范），可在 CI 里用 `@deepseek-ai/dsh-plugin-market-index` 的 `parseMarketIndex(data, url)` 校验后部署到 GitHub Pages，再让用户在「插件 → 实验性插件 → 自定义插件市场 → 发现 → 添加索引源」填写该 HTTPS 地址。走社区收录用上面的 dshopen.org 即可，不必自己搭索引。

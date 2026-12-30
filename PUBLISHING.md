# 开源发布操作指南（维护者专用）

本文件给项目维护者记录 GitHub 开源、npm 发布与 DSH 社区插件市场收录的现状和步骤。**此文件不会打进 `npm pack` 包里。**

## 当前状态（2026-12-30）

- **GitHub**：<https://github.com/yimoit/dsh-local-tts>（公开，默认分支 `main`；推送 `v*` tag 触发发布）。
- **npm**：<https://www.npmjs.com/package/dsh-local-tts>，最新版本 `1.0.1`。已配置 **Trusted Publishing（GitHub OIDC）**：仓库 `yimoit/dsh-local-tts`、工作流 `release.yml`、权限 `npm publish` + `npm stage publish`，无需 `NPM_TOKEN`。
- **DSH 社区（开放插件市场 dshopen.org）**：收录申请已提交 <https://github.com/polang233/dsh-plugin-index/issues/1442>，等待维护者审核。
- 环境提示：本机 PATH 里的 `dsh` 是旧版 `0.2.1-rc.5`，桌面版实际是 `0.4.0-rc.2`；本机 npm 默认 registry 是腾讯镜像；本机 npm 11.11.0 没有 `npm stage` / `npm trust`，需要时用 `npx --yes npm@12.2.3 ...`。

## 0. 日常发布新版本（已自动化）

```powershell
# 1) 修改 package.json 的 version（如 1.0.2），更新 CHANGELOG.md
node scripts/verify-release.mjs
git add package.json CHANGELOG.md
git commit -m "chore: release v1.0.2"
git push origin main
git tag v1.0.2
git push origin v1.0.2
```

推送 `v*` tag 会触发 `.github/workflows/release.yml`（ubuntu-latest，Node 24）：

1. 校验 tag 与 `package.json` 版本一致（`v1.0.2` ↔ `1.0.2`）；
2. `node scripts/verify-release.mjs`（单元与设计测试 + `npm pack` 白名单校验）；
3. `npm publish --provenance --access public`：通过 GitHub OIDC 的 Trusted Publishing 认证（`id-token: write`），不使用任何 npm Token，自动生成并上传 provenance；
4. `npm pack` 并创建 GitHub Release（附 `.tgz`）。

查看状态：`gh run list -R yimoit/dsh-local-tts --limit 3` 或 `gh run watch <id> -R yimoit/dsh-local-tts`。

注意事项：

- npm 对刚发布的版本可能先返回 “Your package is being processed and may take a few minutes to become available.”（HTTP 202），通常 1–2 分钟后 `latest` 才更新；用 `npm view dsh-local-tts version --registry=https://registry.npmjs.org` 复核。
- 不要手动 `npm publish` 同一版本，否则 tag 触发的 CI 会因版本已存在而失败。
- 首次发布 `1.0.0` 时曾用网页 2FA 手动发布，留下 npm staged publishing 的 `0.0.0-stage` 占位版本；它不影响 `latest`，无需处理。
- `package.json` 的 `repository.url` 必须和 GitHub 仓库一致（`git+https://github.com/yimoit/dsh-local-tts.git`），否则 Trusted Publishing / provenance 校验会失败。

## 1. Trusted Publishing 维护

- 网页查看/修改：<https://www.npmjs.com/package/dsh-local-tts/settings>（Trusted Publisher、Publishing access 区域）。
- CLI（npm ≥ 11.15，本机可用 npx）：
  - 查看：`npx --yes npm@12.2.3 trust list dsh-local-tts --registry=https://registry.npmjs.org`
  - 新建/重建：`npx --yes npm@12.2.3 trust github dsh-local-tts --file release.yml --repo yimoit/dsh-local-tts --allow-publish --registry=https://registry.npmjs.org`（会要求浏览器 2FA）。
- 每个包只允许一个 Trusted Publisher 配置；要改仓库或工作流文件名，需先撤销再新建。
- 若想每个版本由人工审批后才上线：把工作流里的 `npm publish` 改成 `npm stage publish`，再在 npmjs.com 的 **Staged Packages** 或 `npm stage approve <stage-id>`（npm ≥ 11.15）中用 2FA 批准。当前配置同时允许直接 publish 与 stage publish，但工作流走直接 publish，所以推 tag 即自动上线。

## 2. GitHub 仓库

`origin` 已配置为 `https://github.com/yimoit/dsh-local-tts.git`。`package.json` 的 `repository` / `homepage` / `bugs` 与 README 的徽章、安装命令均指向 `yimoit/dsh-local-tts`；只有转移仓库所有者时才需要改用户名。

## 3. 验证用户侧安装

- DSH 桌面版打开 **插件 → 添加插件**，输入 `dsh-local-tts`（或 `dsh-local-tts@1.0.1`）。
- 启用本插件时保持官方「语音朗读 (Read aloud)」总开关关闭，避免两个包共用行互相覆盖设置。

## 4. DSH 社区收录（开放插件市场 dshopen.org）

社区索引仓库：<https://github.com/polang233/dsh-plugin-index>。收录要求：

- 公开的 npm 版本（或者固定 40 位 GitHub 提交 SHA；能发 npm 时建议发 npm）；
- `package.json` 声明了 `dsh.bundle.patch`，且补丁文件在发布包里；
- 公开源码仓库 + 明确许可证（`license` 字段与 LICENSE 文件）；
- 用途清楚；中英文简介由维护者来写。

**收录申请已提交：<https://github.com/polang233/dsh-plugin-index/issues/1442>**

- 插件地址：`dsh-local-tts` / <https://github.com/yimoit/dsh-local-tts>
- 提交时 npm 最新版本：`1.0.0`（随后已发布 `1.0.1`；收录后默认跟随 npm `latest`）
- 可在原 Issue 补充截图或回复新版本说明。

维护者会核对归属、用途、许可证、补丁与入口并做安全审查，通过后加「已审查」标签并收录；之后默认跟随 npm 的 `latest`，新版本需重新审查。超过 7 天没有回复的 Issue 可能被关闭，回复或重新提交即可。

### 备用：自己的自定义插件索引（可选）

如果想自己托管 `index.json`（官方 `dsh-plugin-market` 的 `format: 1` 规范），可在 CI 里用 `@deepseek-ai/dsh-plugin-market-index` 的 `parseMarketIndex(data, url)` 校验后部署到 GitHub Pages，再让用户在「插件 → 实验性插件 → 自定义插件市场 → 发现 → 添加索引源」填写该 HTTPS 地址。走社区收录用上面的 dshopen.org 即可，不必自己搭索引。

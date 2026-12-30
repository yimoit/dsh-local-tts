# 开源发布操作指南（维护者专用）

本文件给项目维护者记录从本地仓库到 GitHub 开源、npm 发布与 DSH 插件市场收录的完整步骤。**此文件不会打进 `npm pack` 包里。**

## 第 1 步：替换 GitHub 用户名占位符

代码和文档里的仓库占位符目前是 `your-github-username`。假设你的 GitHub 用户名是 `alice`，先全局替换为 `alice`：

```powershell
# 在仓库根目录用 PowerShell 一键替换（只改这几个纯文本文件）
$files = @('package.json', 'README.md', 'CHANGELOG.md', 'PUBLISHING.md')
foreach ($f in $files) {
  (Get-Content $f -Raw -Encoding UTF8).Replace('your-github-username', 'alice') | Set-Content $f -Encoding UTF8
}
```

同时按需检查：
- `LICENSE` 第 3 行 `Copyright (c) 2026 yifangchen` 是否改成你想公开的署名；
- `package.json` 的 `author` 是否保持 `yifangchen`（这里刻意只写 ID，没写你的 QQ 邮箱）。

## 第 2 步：在 GitHub 建仓并推送

### 方式 A：使用 GitHub CLI（`gh`）

本机当前未安装 `gh`，如未安装先运行 `winget install GitHub.cli` 后重开终端：

```powershell
gh auth login
git remote add origin https://github.com/alice/dsh-local-tts.git
gh repo create dsh-local-tts --public --source . --push --description "Local open-source TTS read-aloud for DeepSeek Harness (sherpa-onnx)"
gh repo edit alice/dsh-local-tts --add-topic dsh --add-topic dsh-plugin --add-topic dsh-bundle --add-topic tts --add-topic sherpa-onnx --add-topic kokoro --add-topic text-to-speech
```

### 方式 B：在 GitHub 网页手动建仓

1. 打开 https://github.com/new ，仓库名填 `dsh-local-tts`，可见性选 **Public**。
2. **不要勾选**「Add a README」「Add .gitignore」「Choose a license」（本地已有完整文件，勾选空初始化会产生无关的首提交导致 push 冲突）。
3. 推送：

```powershell
git remote add origin https://github.com/alice/dsh-local-tts.git
git push -u origin main
```

首次 HTTPS push 会弹出 Git Credential Manager 窗口，登录 GitHub 账号完成授权即可。之后每次打 tag 发布前同样先 `git push origin main`。

## 第 3 步：配置 npm 发布凭据（启用自动发布工作流）

仓库已内置 `.github/workflows/release.yml`：只要推送形如 `v1.0.0` 的 tag，GitHub Actions 会自动完成测试、打包检查、`npm publish --provenance` 和 GitHub Release（附 `.tgz`）。

配置步骤：

1. 在 https://www.npmjs.com 注册/登录账号（建议开启两步验证 2FA），并检查包名 `dsh-local-tts` 是否仍未被占用（截至 2026-12-30 在 npmmirror 查询为 404 未被占用）。
2. 在 npm 账号 **Access Tokens** 生成一个 **Granular Access Token** 或 **Automation Token**，权限勾选 **Read and write**（限定可发布 `dsh-local-tts` 包；如包尚未发布，先允许创建新包）。为自动化 Token 避开网页交互式 2FA 验证，也可以给 Token 选择 Bypass 2FA（针对 CI 场景）或用 `--otp` 手动首发。
3. 在 GitHub 仓库 **Settings → Secrets and variables → Actions → New repository secret** 新增：
   - Name: `NPM_TOKEN`
   - Secret: 刚生成的 npm Token
4. （推荐）同时开启仓库 **Settings → General → Features → Issues** 和 **Settings → Security → Code security → Private vulnerability reporting**，与 `SECURITY.md` 配套。

> 注意：npmmirror（淘宝镜像）只是只读同步源，不能直接往 `registry.npmmirror.com` publish；本包 `publishConfig.registry` 已锁定为 `https://registry.npmjs.org/`。发布后通常几分钟内会自动同步到 npmmirror。

## 第 4 步：发布 1.0.0（两种方式任选）

- **自动（推荐）**：

```powershell
git add .
git commit -m "chore: prepare open-source release metadata"
git push origin main

git tag v1.0.0
git push origin v1.0.0
# 到 GitHub 仓库 Actions 页查看 Release 工作流执行状态
```

- **手动首发验证**（首次想在自己电脑跑一遍看看）：

```powershell
npm login --registry=https://registry.npmjs.org
node scripts/verify-release.mjs
npm publish --access public --registry=https://registry.npmjs.org
# 随后打 tag 留档（之后继续走 GitHub Actions 自动发布）
git tag v1.0.0 && git push origin main --tags
```

## 第 5 步：验证用户侧安装与更新

让别人或另一台机器在 DSH 里测试：

- npm 安装（推荐，支持后续在插件管理里一键更新版本）：在 **插件 → 添加插件** 输入 `dsh-local-tts` 或 `dsh-local-tts@1.0.0`；CLI 为 `dsh plugin --profile desktop add dsh-local-tts@1.0.0`（具体子命令以本机 `dsh plugin --help` 为准，也可直接用 Plugins 页面操作）。
- GitHub 安装：在添加插件里输入 `github:alice/dsh-local-tts`。国内网络直连 GitHub 克隆可能不稳定，所以主推 npm 渠道。

**切记**：测试启用 `dsh-local-tts` 时，保持官方 `Read aloud`（`@deepseek-ai/dsh-read-aloud-bundle`）插件总开关关闭，避免两个包共享组件行互相覆盖设置。

## 第 6 步：收录到社区插件市场

- **开放插件市场 `dshopen.org`**：源码与收录仓库为 https://github.com/polang233/dsh-plugin-index 。先阅读该仓库 README 了解当前收录流程（通常是提交插件仓库地址的 Issue 或修改收录列表后提 PR）。收录后 CI 会自动抓取 npm/GitHub 的版本与 `engines.dsh` 生成索引，用户无需额外配置索引即可在插件市场搜到。
- **官方「自定义插件索引」插件**（`dsh-plugin-market`）：如果你想自己维护个人索引，可在 GitHub Pages 托管符合 `format: 1` 规范的 `index.json`（规范见 DSH 文档 `docs/user/guide/plugin-market.md` 的 index format 章节），在 CI 中用官方包 `@deepseek-ai/dsh-plugin-market-index` 导出的 `parseMarketIndex(data, url)` 校验通过后再部署，然后让用户在自定义插件索引设置里填该 JSON 的 HTTPS 地址。

# PlateLab · 配列编辑器 & 图纸生成器

作者：Microwave props 微波道具 · TYCIN

在线使用：<https://tycin4.github.io/PlateLab/>

PlateLab 是一个单文件、离线可用的键盘配列编辑器与定位板图纸生成器，支持定位板、轴下垫、轴座棉、填充棉、底棉和 3D 预览，可导出 DXF、DWG、PNG、STEP 等项目文件。

## 本地使用

直接用浏览器打开仓库根目录的 `index.html` 即可，无需安装依赖或启动服务器。本地运行 `pnpm run build` 后还会生成带中文文件名的 `配列编辑器&图纸生成器.html`，该副本不纳入仓库。

在线版与本地版使用不同的浏览器存储空间。迁移已保存的预设时，请先在原页面导出，再到目标页面导入。

## GitHub 预设同步

点击“GitHub 一键登录”，在 GitHub 授权窗口中确认授权，页面会自动返回 PlateLab 并开始同步。工具会在该 GitHub 账号下查找或创建一个名为 `platelab-presets.json` 的 Secret Gist，用于保存预设：

- 同一 GitHub 账号可在不同浏览器和设备上恢复预设
- 保存、重命名、删除和配列编辑器中的预设操作会自动同步
- 未登录时所有预设仍只保存在当前浏览器
- 可随时退出 GitHub 同步，本地预设不会因此删除；也可以随时在 GitHub 设置中撤销 PlateLab 的授权

授权使用标准 OAuth 授权码流程，只申请 `gist` 和 `read:user` 权限。Client Secret 只保存在服务端环境变量中，不会进入网页、仓库、地址栏或浏览器历史记录。授权完成后，访问凭据保存在当前浏览器的 `localStorage` 中，不会发送给 GitHub 以外的服务。Secret Gist 不会公开列出，但拿到链接的人仍可能访问，请勿在其中保存密码等敏感信息。

一键登录使用 `api/oauth/start.js` 与 `api/oauth/callback.js` 两个轻量服务端函数完成授权跳转和凭据交换。部署时设置以下服务端环境变量：

- `GITHUB_CLIENT_SECRET`：GitHub OAuth App 的 Client Secret，只配置在服务端
- `GITHUB_OAUTH_CALLBACK_URL`：OAuth App 中登记的完整回调地址，例如 `https://<project>.vercel.app/api/oauth/callback`

PlateLab 在线版使用 `https://platelab-oauth.vercel.app` 作为一键登录服务；服务地址配置在 `src/github.js` 的 `GITHUB_OAUTH_PROXY`。不要把 Client Secret 放入前端代码或提交到仓库。

## 开发与构建

```powershell
pnpm install
pnpm test
pnpm run build
pnpm run preview-test
pnpm run model-test
```

`pnpm run build` 会在本地同时生成：

- `index.html`：GitHub Pages 入口，也是唯一纳入仓库的成品
- `配列编辑器&图纸生成器.html`：本地使用的完整文件名版本，已被 Git 忽略

## GitHub Pages

仓库的 `main` 分支根目录可直接作为 GitHub Pages 发布源。推送更新后，在仓库 `Settings → Pages` 中选择 `Deploy from a branch`、分支 `main`、目录 `/ (root)` 即可。

## 规格说明

卫星轴开孔选项中的“公差宽松版”采用 MX 公制轮廓，外形接近 Cherry MX 2006 公制版；“佳达隆 KS-51 官方版”“Cherry MX 2000 英制版”“Cherry MX 2006 公制版”依据对应公开规格整理。TTC 与凯华选项在缺少公开定位板开孔图时采用 Cherry MX 2006 公制兼容基准，不代表厂商官方图纸。

图纸在投产后仍需结合具体轴体、卫星轴、轴座、PCB 和加工工艺核对。因不同批次、供应商和加工公差产生的适配问题，请以实物和供应商最终 2D 图为准。

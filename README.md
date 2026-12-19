# PlateLab · 配列编辑器 & 图纸生成器

作者：Microwave props 微波道具 · TYCIN

在线使用：<https://tycin4.github.io/PlateLab/>

PlateLab 是一个单文件、离线可用的键盘配列编辑器与定位板图纸生成器，支持定位板、轴下垫、轴座棉、填充棉、底棉和 3D 预览，可导出 DXF、DWG、PNG、STEP 等项目文件。

## 本地使用

直接用浏览器打开仓库根目录的 `index.html` 即可，无需安装依赖或启动服务器。本地运行 `pnpm run build` 后还会生成带中文文件名的 `配列编辑器&图纸生成器.html`，该副本不纳入仓库。

在线版与本地版使用不同的浏览器存储空间。迁移已保存的预设时，请先在原页面导出，再到目标页面导入。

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

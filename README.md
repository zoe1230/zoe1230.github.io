# zoe1230.github.io

Personal site of [Zhanhong Chen](https://zoe1230.github.io/).

```bash
npm ci
npm run docs:dev
```

Tutorial Markdown lives in [`zoe1230/notes`](https://github.com/zoe1230/notes) and is copied in at build time. Clone it as a sibling of this repository, or let GitHub Actions check it out to `.notes/`.

## 场景重建展示

导航中的“深度立体匹配”打开 `/reconstruction/`。展示代码位于
`public/reconstruction/`，资源生成、OSS 上传和预览工具位于
`scripts/reconstruction/`。部署流程继续沿用 `main` 的 GitHub Pages 工作流。

图片与点云单独存放在 OSS，不加入本站 Git 仓库。首次发布前，按
[`MAINTENANCE.txt`](scripts/reconstruction/MAINTENANCE.txt) 上传并验证资源，
再激活 `public/reconstruction/config.json` 中的 `assetBaseUrl`。
该值为空时，页面可浏览场景目录，但不能加载图像与点云。

在 StereoMeasure 项目的 `website` 目录中，可使用现有本地资源预览展示页：

```powershell
python scripts/reconstruction/preview.py --site public/reconstruction --assets .local-assets/releases/20261210-redacted-v2 --port 8896
```

打开 `http://127.0.0.1:8896/reconstruction/`。此命令仅临时使用本地资源，
不修改正式 OSS 配置。完整站点构建仍使用 `npm run docs:build`。
构建完成后，可在预览命令后增加 `--homepage .vitepress/dist`，同时浏览原主页和文章。

当前精选包含 67 个场景、97 次采集和 194 个长短焦视图。每场景最多两次常规
采集，另保留雪天和夜间代表记录。`curated-selection.json` 记录选择及条件标签。
`.local-assets/` 中的大资源仅用于本地预览或上传 OSS，已被 Git 和站点构建排除。

当前展示资源已按上游原图和标定映射脱敏；图像、深度、完整点云和预览使用同一遮挡范围。纵深支持 1200 米，网页默认 1000 米，交互点云自动加载。

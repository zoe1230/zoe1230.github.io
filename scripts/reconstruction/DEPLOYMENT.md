# 下一代深度立体匹配：正式部署

网页发布到 https://zoe1230.github.io/reconstruction/ ，图片和点云放在香港 OSS。
网页与资源是两部分：Bucket 的存储测试成功，不代表网站已发布。

| 项目 | 本次配置 |
| --- | --- |
| Bucket | `zoe1230-reconstruction` |
| 地域 | `cn-hongkong` |
| 公网域名 | `https://zoe1230-reconstruction.oss-cn-hongkong.aliyuncs.com` |
| 对象前缀 | `reconstruction/releases/20261210-redacted-v2/` |
| 正式资源目录 | `E:\AndroidPrj\StereoMeasure\website\.local-assets\releases\20261210-redacted-v2` |
| 内容 | 776 个图像/点云文件、catalog.json、release-manifest.json，约 1.55 GiB |

## 1. 公共读与防盗链

该专用 Bucket 用于发布已经脱敏、允许公开下载的展示资源。公共读允许匿名读取，
不等于公共写。不要选择公共读写；私有数据和审阅材料不放入此桶。
Referer 可以被伪造，因此防盗链只能减少外站引用，不能保护机密数据或保证费用上限。

控制台 → 该 Bucket → 数据安全 → 防盗链：

| 设置 | 值 |
| --- | --- |
| 防盗链 | 开启 |
| 白名单 | 下方三行，每行一个 |
| 黑名单 | 留空 |
| 空 Referer | 不允许 |
| 截断 QueryString | 允许 |

```text
https://zoe1230.github.io
https://zoe1230.github.io/*
*.console.aliyun.com
```

白名单填访问来源网站，不是 OSS Bucket 域名；不要填 `*` 或 `*.github.io`。
本地预览目前走同源代理，不需要将 localhost 加进正式白名单。
如果以后绑定独立网站域名，需要同时更新此白名单和 CORS 来源。

不允许空 Referer 后，直接在地址栏粘贴 OSS 文件链接、部分下载器或禁用 Referer 的
隐私插件可能返回 403；通过正常网页加载与点击下载应可工作。控制台部分直接预览
链接也可能不带 Referer，此时应从正式网页验收，不要误判文件损坏。
网页已显式设置 `strict-origin-when-cross-origin`；核验脚本也会附带正确的 Referer。

在阿里云费用与监控页面配置费用提醒、Bucket 公网流出流量和请求量告警。
告警不是自动停用或硬性费用封顶。未来如接入 CDN，应在 CDN 同时配置防盗链。

## 2. 跨域 CORS

控制台 → 该 Bucket → 数据安全 → 跨域设置 → 创建规则：

| 设置 | 值 |
| --- | --- |
| 来源 | `https://zoe1230.github.io`（不加路径、不加结尾斜杠） |
| 允许 Methods | `GET`、`HEAD` |
| 允许 Headers | `Range` |
| 暴露 Headers | `Content-Length`、`Content-Range`、`ETag`，每行一个 |
| 缓存时间 | `3600` 秒 |
| 返回 Vary: Origin | 当前单一来源可不勾选；增加来源后开启 |

CORS 让网页 JavaScript 能读取跨域点云；它不能阻止所有下载和流量盗刷。

## 3. 上传正式资源

可以沿用已测试成功的 OSS 控制台，无需立即安装命令行工具。

1. 在 Bucket 中创建并进入 `reconstruction/releases/`。
2. 使用上传文件夹，选择本机的 `20261210-redacted-v2` 文件夹。
3. 上传后的对象结构必须是 `reconstruction/releases/20261210-redacted-v2/catalog.json`
   和同层的 `scenes/`。不要多嵌套一层同名文件夹。
4. 共 778 个文件。仅上传该版本目录，不上传整个 `.local-assets/`、`privacy-review/`、旧版本或源码。
5. 文件继承专用桶的公共读权限；`preview.ply.gz` 的 Content-Encoding 必须留空，
   它由网页自行解压。图片保持 image/png，完整 PLY 可用 application/octet-stream。

若已有认证后的官方 ossutil 2.x，可改为以下命令，先预演再上传：

```powershell
Set-Location E:\AndroidPrj\StereoMeasure\website
pwsh -File scripts/reconstruction/deploy_oss.ps1
pwsh -File scripts/reconstruction/deploy_oss.ps1 -Upload -VerifyAndActivate
```

脚本跳过远端已存在对象，不删除远端文件。若相同版本已上传了错误内容，应使用新版本，
不要覆盖已发布的不可变资源。不要向聊天或仓库提供 AccessKey。

## 4. 上传后核验并激活

控制台上传完成后，在本机 PowerShell 7 中运行（Python 3.12）：

```powershell
Set-Location E:\AndroidPrj\StereoMeasure\website
pwsh -File scripts/reconstruction/deploy_oss.ps1 -VerifyAndActivate
```

若终端继承的本地代理不可用，且本机可以直接访问 OSS，可加 `-DirectNetwork`。
此选项只对本次 HTTPS 核验绕过代理，不修改系统代理设置。

脚本会跳过 Windows 应用商店的 Python 占位程序，检查解释器版本，并尝试本工作站已有的
`D:\minconda3\python.exe`（已验证为 Python 3.12.9）。也可明确指定解释器：

```powershell
pwsh -NoProfile -File scripts/reconstruction/deploy_oss.ps1 -Python D:\minconda3\python.exe -VerifyAndActivate -DirectNetwork
```

如果报退出码 `9009` 且路径指向 `Microsoft\WindowsApps\python.exe`，表示旧脚本调用了占位程序，
核验尚未向 OSS 发出请求。使用更新后的脚本和上述明确路径，无需调整防盗链。

核验包含所有本地资源的 SHA-256、目录范围、各类资源抽样 HEAD/CORS、
gzip 响应头以及远端 catalog/manifest 一致性。仅在全部通过后更新 config.json 的：

```text
https://zoe1230-reconstruction.oss-cn-hongkong.aliyuncs.com/reconstruction/releases/20261210-redacted-v2/
```

## 5. 发布网页

沿用现有 GitHub Actions 工作流。仓库为 `zoe1230/zoe1230.github.io`，分支为 `main`。
若首次配置 Pages，在仓库 Settings → Pages 中将 Source 设为 GitHub Actions。

在网站目录执行：

```powershell
pwsh -File commit_msgs/commit_v1.0.0.ps1 -CheckOnly
pwsh -File commit_msgs/commit_v1.0.0.ps1 -Push
```

脚本会检查 OSS 已激活、分支、远端、基线提交与暂存范围，构建网站，
逐个暂存明确列出的目标文件，核验后创建提交并推送。无关暂存文件或远端变化都会中止。
不把大资源、私有目录或 Android 工程改动加入网站提交。
脚本依赖你本机已经可用的 GitHub 认证与网络；不会下载 Git 或修改全局代理配置。
若 Git 报无法连接 `127.0.0.1:7892`，表示配置的本机代理没有响应。可启动对应代理服务，
或在本机支持直接访问 GitHub 时执行：

```powershell
pwsh -NoProfile -File commit_msgs/commit_v1.0.0.ps1 -Push -DirectNetwork
```

`-DirectNetwork` 仅为本次 Git 命令禁用代理，不会关闭 TLS 证书校验。
网站目录可能由沙箱账户创建。发布脚本仅通过每条 Git 命令的 `-c safe.directory=网站绝对路径`
信任当前仓库，不修改全局 Git 配置、目录所有者或权限；无需设置 `safe.directory=*`。

等待 Actions 的 `Deploy VitePress site to Pages` 成功后，打开正式地址，验证图片、
长短焦切换、轻量点云、完整细节和完整点云下载。GitHub Actions 失败不能视为部署成功。

## 当前检查状态（2026-12-10）

- 本地 194 个视图、全部轻量点云及代表性完整点云检查通过。
- 本地取景逻辑测试通过；网页已做桌面与窄屏交互检查。
- 用户已完成上传，并在本机成功运行完整发布核验：本地资源 SHA-256、远端抽样公共读/CORS、catalog 和 release-manifest 一致性全部通过。
- 用户终端的 Python 原先指向 WindowsApps 占位程序，退出码为 9009；部署脚本已增加真实解释器选择和版本检查。
- 本地 config.json 的 assetBaseUrl 已更新为正式 OSS 版本地址；v1.0.0 已提交并部署到正式页面。
- 当前终端未发现 ossutil 或其认证配置；可以直接使用控制台上传。
- 后续发布继续通过本机提交脚本执行，GitHub 直连可使用 `-DirectNetwork`。

## v1.0.1 加载优化

本次仅发布网页与小型首屏资源，现有 OSS 版本不变，无需重新上传、核验或调整防盗链。

- `public/reconstruction/quick/v1/` 包含 194 张同分辨率 WebP 浏览图和 194 份最多 12,000 点的二进制快速预览，共约 68 MB；单份快速点云约 180 KB。它们随网站发布，不包含原图或完整点云。
- 快速点云从已有预览中取样，保留原坐标及 RGB，不量化坐标。显示后自动补充原有较密预览，过程保持当前视角、缩放和显示设置；完整细节仍按需加载。
- 浏览图点击后才请求无损原图；图像查看器先显示浏览图，原图就绪后替换。深度 PNG 不做有损处理。
- 点云下载/解析与三维引擎并行；解析结果按最近访问顺序缓存，最多 12 项、48 MiB，切换时取消过期下载。
- `viewer.bundle.js` 由构建自动生成，约 485 KB；源代码和第三方许可证继续保留。
- 默认长焦场景首次显示的图像、深度图和快速点云约 0.46 MB，原版本约 3.14 MB。不包含网页脚本、导航缩略图和之后补充的点云，不能直接换算为实测秒数。

发布本次优化：

```powershell
pwsh -NoProfile -File E:\AndroidPrj\StereoMeasure\website\commit_msgs\commit_v1.0.1.ps1 -Push -DirectNetwork
```

重建首屏资源时需本机已有 FFmpeg（libwebp）；常规发布不需要重新生成：

```powershell
& D:\minconda3\python.exe scripts/reconstruction/build_quick_assets.py --assets .local-assets/releases/20261210-redacted-v2
node scripts/reconstruction/test_loading.mjs
node scripts/reconstruction/test_quick_assets.mjs .local-assets/releases/20261210-redacted-v2
```

后续更换原始 release 时，应为快速资源创建新版本目录，并同步 `image-sources.mjs` 的 `QUICK_RELEASE` 和路径。
版本不匹配时当前前端回退到原始资源，避免将旧快速预览用于新成果。

## v1.0.2 首屏与参考图优化

v1.0.1 已发布。新版本针对“深度图快、参考图慢”和刚打开页面卡顿进一步调整：

- 正式站参考图优先走 OSS 原对象的图片处理接口，提供 480/880 像素 WebP 候选，质量 80；浏览器按显示尺寸选择。处理失败依次回退到 Pages 浏览图和 OSS 原图。原图链接不加处理参数，深度 PNG 不压缩、不缩放。
- 首屏预加载只针对当前哈希选择的参考图。配置、目录与图片尺寸随 HTML 一起生成，消除主图之前的 config/catalog 请求链；提前预留图片空间。构建不修改 OSS 配套 catalog.json。
- 移除三维引擎的首屏预加载；点云区域接近视野、面板展开且页面可见时才自动启动。优先等参考图，最长让出 1.8 秒；用户主动点击可立即加载。切换场景时取消待启动任务。
- 横向缩略图按容器内可见范围加载，低优先级；失败不再回退到大原图。
- 补充点云保留视角时不再重复取景计算，单点云绘制不做无用的全点边界扫描。
- `?perf=1` 可启用浏览器控制台性能诊断，记录图片、WebGL、点云、LCP 和长任务；不上传、不保存用户浏览数据。

发布命令（仅更新网页，无需再次上传资源）：

```powershell
pwsh -NoProfile -File E:\AndroidPrj\StereoMeasure\website\commit_msgs\commit_v1.0.2.ps1 -Push -DirectNetwork
```

此脚本会在本机先通过 curl GET 核验代表性 OSS 处理图片确实返回 WebP，再构建、提交和推送。
当前 Agent 环境不能连接 OSS，不能把本地测试时间当成正式站网络速度。若这项线上核验失败，脚本会在提交前停止并显示原始错误。

参考的公开方法（2026-12-10 核对）：

- Google web.dev：缩短 LCP 图片请求链、优先加载主图：https://web.dev/articles/optimize-lcp
- Google web.dev：拆分/推迟主线程长任务：https://web.dev/articles/optimize-long-tasks
- 阿里云 OSS：公共读图片 URL 缩放处理：https://help.aliyun.com/zh/oss/user-guide/resize-images-4

官方说明（核对日期 2026-12-10）：

- 防盗链：https://help.aliyun.com/zh/oss/user-guide/hotlink-protection
- CORS：https://help.aliyun.com/zh/oss/user-guide/configure-cross-origin-resource-sharing
- 权限：https://help.aliyun.com/zh/oss/user-guide/permissions-and-access-control-overview
- 上传：https://help.aliyun.com/zh/oss/developer-reference/cp-upload-file
- 流量风险与监控：https://help.aliyun.com/zh/oss/user-guide/reduce-the-risks-of-unexpectedly-high-fees-caused-by-malicious-access-traffic
- GitHub Pages：https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages


## v1.0.3 静态展示资源与按需细节

此版本仅随网站发布，OSS 原图、深度图、完整点云和发布目录均保持不变，无需重新上传 OSS。

- `quick/v2/` 为全部 194 个视图生成 480/880 像素 WebP、桌面/手机点云预览图和 6 万点压缩预览；共 970 个资源文件与一份清单。仅从已校验 SHA-256 的脱敏发布目录派生。
- 参考图优先同源静态 WebP，失败后回退到 OSS WebP 和原图；点击放大仍读取无损原图。深度 PNG 保留原样。
- 点云静态图使用相同有效点、纵深和取景算法；横屏与手机分别取景。静态预览明确提供“进入三维交互”入口。
- 默认仅加载一次 6 万点预览，不再自动追加 12 万点文件。手动“加载完整细节”保持观察角度。压缩格式为 SMC2 字节平面＋gzip，所选 XYZRGB 字节完全保留；仍由 Worker 解码，不导出新标定参数。
- 在支持压缩的浏览器中，新预览失败后依次回退到 v1 小预览与 OSS 预览；不支持解压时直接使用 v1 小预览。v1 资源保留，避免影响旧缓存页面。
- 构建阶段检查全部 v2 资源与清单中的长度，缺失或不一致则终止。

重建和测试（在 website 目录执行）：

```powershell
node scripts/reconstruction/build_display_assets.mjs --assets .local-assets/releases/20261210-redacted-v2
node scripts/reconstruction/test_display_assets.mjs .local-assets/releases/20261210-redacted-v2
npm run docs:build
node --test scripts/reconstruction/test_startup.mjs scripts/reconstruction/test_loading.mjs scripts/reconstruction/test_framing.mjs
```

发布：

```powershell
pwsh -NoProfile -File E:\AndroidPrj\StereoMeasure\website\commit_msgs\commit_v1.0.3.ps1 -Push -DirectNetwork
```

检查记录见 `PERFORMANCE_v1.0.3.md`。这是本地已验证版本，运行提交脚本并等待 Pages 工作流完成后才会上线。
OSS 抽查响应没有明确的 Cache-Control；本轮没有修改远程元数据。后续可给不可变版本内的资源补齐 `public,max-age=31536000,immutable`，保留现有 Content-Type 和不设置 Content-Encoding 的约定。


## v1.0.4 渐进加载

`quick/stream-v1/` 为 194 个视图增加渐进点云文件。首段显示后继续用同一次请求补齐已有 6 万点，完整细节仍由用户选择。旧格式保留作为异常回退，OSS 无需修改。完整流比 v2 约大 7%，首批所需数据约为原来的 6%。

```powershell
node scripts/reconstruction/build_stream_assets.mjs
node scripts/reconstruction/test_stream_assets.mjs
npm run docs:build
pwsh -NoProfile -File E:\AndroidPrj\StereoMeasure\website\commit_msgs\commit_v1.0.4.ps1 -Push -DirectNetwork
```

新的逐段校验和限速结果见 PERFORMANCE_v1.0.4.md。线上验收应检查先出现 partial:true 的点云，再最终 partial:false；网络首字节延迟不包含在本地限速模型中。

## v1.0.5 当前发布方式：清理重复资源

本节为当前维护流程；前面的版本章节保留作为历史记录。仅更新网站，不需要重新上传 OSS。

- 删除 `quick/v1/*.webp`（194 个旧浏览图）及 `quick/v2/*.cloud.gz`（194 个重复整包点云）。
- 保留 v2 的 480/880 像素浏览图、桌面/手机点云静态图、渐进点云，以及 v1 的 12,000 点兼容预览。
- 当前点云回退顺序：渐进流 → v1 小点云 → OSS 预览；不支持解压时先用 v1，失败后用完整 PLY。手动完整细节仍走原路径。
- v1 生成器只生成兼容点云；v2 生成器只生成展示图。渐进生成器直接验证并读取脱敏发布目录，不再依赖 v2 整包点云。构建拒绝再次出现已淘汰资源，并检查兼容点云完整性。
- 已打开的旧版页面可能对已删除文件收到 404，再进入旧代码已有的回退流程；刷新页面即可使用新的加载顺序。当前图片路径、渐进点云路径保持不变。
- 删除仅缩小当前站点及工作树，不重写 Git 历史；历史版本中的资源仍占仓库对象空间。

常规发布只需执行下列提交脚本。仅在需要重建展示资源时，在 website 目录执行：

```powershell
& D:\minconda3\python.exe scripts/reconstruction/build_quick_assets.py --assets .local-assets/releases/20261210-redacted-v2
node scripts/reconstruction/build_display_assets.mjs --assets .local-assets/releases/20261210-redacted-v2
node scripts/reconstruction/build_stream_assets.mjs --assets .local-assets/releases/20261210-redacted-v2
node scripts/reconstruction/test_quick_assets.mjs .local-assets/releases/20261210-redacted-v2
node scripts/reconstruction/test_display_assets.mjs
node scripts/reconstruction/test_stream_assets.mjs .local-assets/releases/20261210-redacted-v2
npm run docs:build
```

只有生成 WebP 展示图需要 FFmpeg。常规构建和发布检查不依赖本地私有资源目录。

发布（脚本核验精确文件范围，包含明确列出的删除项）：

```powershell
pwsh -NoProfile -File E:\AndroidPrj\StereoMeasure\website\commit_msgs\commit_v1.0.5.ps1 -Push -DirectNetwork
```

体积和校验记录见 `CLEANUP_v1.0.5.md`。执行成功并等待 Pages 工作流完成后，线上才会更新。

## v1.0.6 当前发布补充

包含导航按需加载、场景切换取消、深度图无损 WebP，以及按运行资源白名单自动精简发布包。当前入口以本节为准，前文保留历史说明；不需要重新上传 OSS。

```powershell
pwsh -File E:\AndroidPrj\StereoMeasure\website\commit_msgs\commit_v1.0.6.ps1 -Push
```

构建会保留 Git 中的可维护源码，只精简 dist 输出；新媒体/Worker 路径需同步 scripts/reconstruction/package_assets.mjs。发布脚本构建后执行 test_package_assets.mjs 验证保留资源。

详细变化、包大小和旧页面刷新提示见 CLEANUP_v1.0.6.md；深度图像素一致性与性能边界见 IMAGE_OPTIMIZATION_20261211.md。

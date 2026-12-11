# v1.0.7 English interface

Based on the published website commit `e9e613bca1212503fa2fc615ea4f638716ddc15d` (v1.0.6), including its image optimization, request cancellation and deployment cleanup.

## Changes

- Home link: Deep Stereo Matching.
- Blog cards: From VAEs and Diffusion to PXDepth; Fine-Structure Monocular Depth Estimation. Cards explicitly mark the article language as Chinese. Article bodies are unchanged.
- Navigation, search, sidebar, appearance controls, page footer and diagram viewer use English labels.
- Reconstruction title: Next-Generation Deep Stereo Matching. Detail categories: Vegetation, Buildings, Towers & poles, Cables.
- Scene/capture selection, lens controls, winter filtering, image and point cloud controls, loading/retry messages, errors and accessibility descriptions use English.
- Scene labels and condition/scale warnings are translated only in the presentation layer. Published catalog bytes, release identifiers, geometry, original assets and deep-link URLs are unchanged.
- Search accepts Scene 28, Capture 83, winter and night. Existing capture identifiers remain valid.
- Title/detail grids, navigation and image viewer help text can wrap on narrow screens. Bundle and worker cache versions are updated consistently.

## Local validation — 2026-12-11

Applied the supplied patch to the original website checkout at the base commit above. `git apply --check` passed without conflicts. Existing untracked startup/thumbnail experiments were preserved and excluded from the 25-file release scope.

Passed on Windows with Node 22.17.1 and PowerShell 7:

- Complete `npm run docs:build` pipeline, including both article series from the existing `.notes` checkout. npm was invoked with `--script-shell="C:/Program Files/PowerShell/7/pwsh.exe"`; the default command-shell invocation exited early in this session. The release script now explicitly selects the current PowerShell 7 executable for npm scripts without changing npm configuration.
- All five test files: English labels/search/catalog immutability, startup, loading/cache, framing, and navigation/cancellation.
- 194 lossless depth images; 194 views / 776 display assets; progressive cloud resource and cancellation checks. The stream test reported `originalBytesVerified: false`, so it does not establish byte identity against external original clouds.
- Packed runtime integrity: 1,563 retained files match public sources byte for byte; 214 generated legacy/build-only files excluded (4,494,276 bytes); no unexpected runtime files remain. Workers, licenses and the 12,000-point compatibility fallback are retained.
- Browser checks on the complete local build: desktop home and reconstruction pages; 390 × 844 viewport for reconstruction and blog (375-pixel document width, no horizontal overflow); English Scene 28 search; reference/depth images and automatic quick cloud preview; Chinese article body and English diagram viewer controls. No console errors were recorded on the inspected article page.
- `git diff --check` and `commit_msgs/commit_v1.0.7.ps1 -CheckOnly`.

VitePress reported its non-fatal chunk-size warning (>500 kB). This validation does not repeat v1.0.6's controlled weak-network timing experiment or verify production OSS downloads. The local VitePress preview serves packaged quick assets; original/full-detail URLs require the existing asset-proxy preview or production hosting.

## Release preparation

The scoped commit script explicitly stages and verifies the 25 target files, reruns the complete build and regression checks, and verifies the remote base before an optional push. No commit or push was performed during preparation. The workflow publishes GitHub Pages after a push to `main`.

Run from the website directory in local PowerShell 7:

```powershell
.\commit_msgs\commit_v1.0.7.ps1 -CheckOnly
.\commit_msgs\commit_v1.0.7.ps1 -Push
```

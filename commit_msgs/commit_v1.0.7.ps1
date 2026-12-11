#Requires -Version 7.0
[CmdletBinding()]
param([switch]$Push, [switch]$CheckOnly, [switch]$DirectNetwork)
$ErrorActionPreference = 'Stop'
$env:GIT_PAGER = 'cat'
$env:PAGER = 'cat'
$env:LESS = 'FRX'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
$repo = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
function Invoke-RepositoryGit {
    param([string[]]$Arguments)
    # Trust only this reviewed repository for this command; leave global settings and ownership unchanged.
    $gitOptions = @('-c', 'core.pager=cat', '-c', "safe.directory=$repo")
    if ($DirectNetwork) {
        # Empty proxy values disable the proxy for these commands only.
        $gitOptions += @('-c', 'http.proxy=', '-c', 'remote.origin.proxy=')
    }
    $errorFile = [System.IO.Path]::GetTempFileName()
    $PSNativeCommandUseErrorActionPreference = $false
    try {
        $result = & git @gitOptions --no-pager -C $repo @Arguments 2> $errorFile
        $gitExitCode = $LASTEXITCODE
        $gitErrors = Get-Content -LiteralPath $errorFile -Raw -Encoding utf8
        if ($gitExitCode -ne 0) {
            $details = (@($result) + @($gitErrors)) -join "`n"
            throw "Git 操作失败：$($Arguments -join ' ')；退出码：$gitExitCode`n$details"
        }
        if ($gitErrors) { Write-Host $gitErrors.TrimEnd() }
        return $result
    } finally {
        Remove-Item -LiteralPath $errorFile -Force
    }
}
$scopePath = Join-Path $PSScriptRoot 'v1.0.7_scope.json'
$scope = Get-Content -LiteralPath $scopePath -Raw -Encoding UTF8 | ConvertFrom-Json
$paths = @($scope.paths)
if ($paths.Count -eq 0 -or @($paths | Sort-Object -Unique).Count -ne $paths.Count) { throw '提交清单为空或包含重复路径。' }
$deleted = @($scope.deleted)
if (@($deleted | Where-Object { $_ -notin $paths }).Count) { throw '删除清单超出提交范围。' }
$tracked = @(Invoke-RepositoryGit -Arguments @('ls-files'))
foreach ($relative in $paths) {
    $resolved = [System.IO.Path]::GetFullPath((Join-Path $repo $relative))
    if (-not $resolved.StartsWith($repo + [System.IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw "文件越界：$relative" }
    if ($relative -in $deleted) {
        if (Test-Path -LiteralPath $resolved) { throw "待删除资源仍存在：$relative" }
        if ($relative -notin $tracked) { throw "待删除文件未经 Git 跟踪：$relative" }
    } elseif (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) { throw "文件缺失：$relative" }
}
if ((Invoke-RepositoryGit -Arguments @('branch','--show-current')) -ne 'main') { throw '请在网站 main 分支执行。' }
if ((Invoke-RepositoryGit -Arguments @('remote','get-url','origin')) -ne 'https://github.com/zoe1230/zoe1230.github.io.git') { throw '远端仓库与发布目标不符。' }
$staged = @(Invoke-RepositoryGit -Arguments @('diff','--cached','--name-only','--diff-filter=ACDMRTUXB'))
$unrelated = @($staged | Where-Object { $_ -notin $paths })
if ($unrelated.Count) { $unrelated | Write-Output; throw '暂存区含无关文件；未执行暂存或提交。' }
$config = Get-Content -LiteralPath (Join-Path $repo 'public/reconstruction/config.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$expectedBase = 'https://zoe1230-reconstruction.oss-cn-hongkong.aliyuncs.com/reconstruction/releases/20261210-redacted-v2/'
if ($config.assetBaseUrl -ne $expectedBase) { throw '请先完成 OSS 上传和 -VerifyAndActivate；禁止发布资源地址为空的版本。' }
if ($config.release -ne '20261210-redacted-v2') { throw '资源版本不匹配。' }
if ((Invoke-RepositoryGit -Arguments @('rev-parse','HEAD')) -ne $scope.baseCommit) { throw 'HEAD 已变化，请重新审阅并生成提交范围。' }
if ($CheckOnly) { Write-Output "范围检查通过：$($paths.Count) 个目标文件。未暂存、提交或推送。"; return }
# Validate the remote before creating a commit; do not force-push or auto-merge.
if ($Push) {
    $remoteLine = Invoke-RepositoryGit -Arguments @('ls-remote','origin','refs/heads/main')
    if (($remoteLine -split '\s+')[0] -ne $scope.baseCommit) { throw '远端 main 已变化，请先整合并重新审阅。' }
}
Push-Location $repo
try {
    & node scripts/reconstruction/test_display_assets.mjs
    if ($LASTEXITCODE -ne 0) { throw '展示资源检查失败，未提交。' }
    & node scripts/reconstruction/test_stream_assets.mjs
    if ($LASTEXITCODE -ne 0) { throw '渐进点云检查失败，未提交。' }
    & npm --script-shell (Join-Path $PSHOME 'pwsh.exe') run docs:build
    if ($LASTEXITCODE -ne 0) { throw '网站构建失败，未提交。' }
    & node scripts/reconstruction/test_package_assets.mjs
    if ($LASTEXITCODE -ne 0) { throw '发布包资源完整性检查失败，未提交。' }
    & node --test scripts/reconstruction/test_startup.mjs scripts/reconstruction/test_loading.mjs scripts/reconstruction/test_framing.mjs scripts/reconstruction/test_navigation.mjs scripts/reconstruction/test_english_ui.mjs
    if ($LASTEXITCODE -ne 0) { throw '加载逻辑检查失败，未提交。' }
} finally { Pop-Location }
# Stage only the explicitly reviewed paths; never git add . or git add -A.
$pathspec = [System.IO.Path]::GetTempFileName()
try {
    [System.IO.File]::WriteAllBytes($pathspec, [System.Text.Encoding]::UTF8.GetBytes(($paths -join [char]0) + [char]0))
    $null = Invoke-RepositoryGit -Arguments @('add', ('--pathspec-from-file=' + $pathspec), '--pathspec-file-nul')
} finally { Remove-Item -LiteralPath $pathspec -Force }
$actual = @(Invoke-RepositoryGit -Arguments @('diff','--cached','--name-only','--diff-filter=ACDMRTUXB'))
$difference = @(Compare-Object ($paths | Sort-Object) ($actual | Sort-Object))
if ($difference.Count) { $difference | Format-Table -AutoSize; throw '暂存范围不符，已中止提交。' }
$null = Invoke-RepositoryGit -Arguments @('diff','--cached','--check')
$messagePath = Join-Path $PSScriptRoot 'COMMIT_MSG_v1.0.7.txt'
$null = Invoke-RepositoryGit -Arguments @('commit','--quiet','--file',$messagePath)
$commit = Invoke-RepositoryGit -Arguments @('rev-parse','HEAD')
$title = Get-Content -LiteralPath $messagePath -Encoding UTF8 -TotalCount 1
Write-Output "文件总数：$($actual.Count)"
Write-Output "提交标题：$title"
Write-Output "Commit：$commit"
if ($Push) { $null = Invoke-RepositoryGit -Arguments @('push','--quiet','origin','HEAD:main') }

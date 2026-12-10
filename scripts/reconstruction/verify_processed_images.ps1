#Requires -Version 7.0
[CmdletBinding()]
param([switch]$DirectNetwork)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$site = Join-Path $PSScriptRoot '../../public/reconstruction'
$config = Get-Content -LiteralPath (Join-Path $site 'config.json') -Raw -Encoding utf8 | ConvertFrom-Json
$catalog = Get-Content -LiteralPath (Join-Path $site 'catalog.json') -Raw -Encoding utf8 | ConvertFrom-Json
if (-not (Get-Command curl.exe -ErrorAction SilentlyContinue)) { throw '未找到 curl.exe，无法核验 OSS 图片处理。' }
foreach ($sample in @(@('scene_028_capture_083','tele'), @('snow_20261208140844_20261208140844','wide'))) {
    $capture = $catalog.captures | Where-Object id -eq $sample[0]
    if (-not $capture) { throw "缺少核验记录：$($sample[0])" }
    $view = $capture.views.($sample[1])
    $uri = [UriBuilder]::new($config.assetBaseUrl.TrimEnd('/') + '/' + $view.image)
    $uri.Query = 'v=' + [Uri]::EscapeDataString($config.release) + '&x-oss-process=' + [Uri]::EscapeDataString('image/resize,w_880,limit_1/format,webp/quality,q_80')
    $outputFile = [IO.Path]::GetTempFileName()
    try {
        $curlArguments = @('--fail','--silent','--show-error','--connect-timeout','15','--max-time','45',
            '-H','Referer: https://zoe1230.github.io/','-H','Origin: https://zoe1230.github.io',
            '--output',$outputFile,'--write-out','%{http_code} %{content_type}',$uri.Uri.AbsoluteUri)
        if ($DirectNetwork) { $curlArguments = @('--noproxy','*') + $curlArguments }
        $result = & curl.exe @curlArguments 2>&1
        if ($LASTEXITCODE -ne 0) { throw "OSS 图片处理核验失败：$($sample -join '/')`n$($result -join "`n")" }
        $bytes = [IO.File]::ReadAllBytes($outputFile)
        if ($bytes.Length -lt 12 -or [Text.Encoding]::ASCII.GetString($bytes,0,4) -ne 'RIFF' -or [Text.Encoding]::ASCII.GetString($bytes,8,4) -ne 'WEBP') {
            throw "OSS 没有返回 WebP 图片：$($sample -join '/')；$result"
        }
        Write-Output "OSS WebP 核验通过：$($sample -join '/')，$($bytes.Length) 字节。"
    } finally { Remove-Item -LiteralPath $outputFile -Force }
}

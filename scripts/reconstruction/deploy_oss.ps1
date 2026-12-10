#Requires -Version 7.0
[CmdletBinding()]
param(
    [switch]$Upload,
    [switch]$VerifyAndActivate,
    [switch]$DirectNetwork,
    [string]$Ossutil = 'ossutil',
    [string]$Python
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
$siteRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$arguments = @(
    (Join-Path $PSScriptRoot 'publish_oss.py'),
    '--release-dir', (Join-Path $siteRoot '.local-assets/releases/20261210-redacted-v2'),
    '--site', (Join-Path $siteRoot 'public/reconstruction'),
    '--bucket', 'zoe1230-reconstruction',
    '--region', 'cn-hongkong',
    '--public-origin', 'https://zoe1230-reconstruction.oss-cn-hongkong.aliyuncs.com'
)
if ($Upload) {
    if (-not (Get-Command $Ossutil -ErrorAction SilentlyContinue)) {
        throw '未找到 ossutil。请先安装并在本机认证，或使用 OSS 控制台上传后运行 -VerifyAndActivate。'
    }
    $arguments += @('--upload', '--ossutil', $Ossutil)
} elseif ($VerifyAndActivate) {
    $arguments += '--verify-only'
}
if ($VerifyAndActivate) { $arguments += '--activate' }
if ($DirectNetwork) { $arguments += '--direct-network' }
$logDirectory = Join-Path $siteRoot '.local-assets'
$null = New-Item -ItemType Directory -Path $logDirectory -Force
$logPath = Join-Path $logDirectory 'deployment-verification.log'
$runOutput = [System.Collections.Generic.List[string]]::new()
[System.IO.File]::WriteAllText($logPath, "Started: $(Get-Date -Format o)`nMode: Upload=$Upload VerifyAndActivate=$VerifyAndActivate DirectNetwork=$DirectNetwork`n", [System.Text.UTF8Encoding]::new($false))
$previousPythonUtf8 = $env:PYTHONUTF8
$PSNativeCommandUseErrorActionPreference = $false
$verificationExitCode = $null
try {
    $env:PYTHONUTF8 = '1'
    $candidates = if ($Python) { @($Python) } else {
        @(Get-Command python, python3 -All -CommandType Application -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
        if ($env:CONDA_PREFIX) { Join-Path $env:CONDA_PREFIX 'python.exe' }
        # Existing Python installation on this project's deployment workstation.
        'D:\minconda3\python.exe'
    }
    $pythonLocation = $null
    foreach ($candidate in ($candidates | Select-Object -Unique)) {
        # Do not launch Windows Store execution aliases, which can exit with 9009.
        if ($candidate -match '[\\/]Microsoft[\\/]WindowsApps[\\/]') { continue }
        try {
            $probe = @(& $candidate -c 'import sys; print(sys.executable); sys.exit(0 if sys.version_info >= (3, 12) else 1)' 2>&1)
            if ($LASTEXITCODE -eq 0 -and $probe.Count -gt 0 -and (Test-Path -LiteralPath $probe[0].ToString() -PathType Leaf)) {
                $pythonLocation = $probe[0].ToString()
                break
            }
        } catch {
            Add-Content -LiteralPath $logPath -Encoding utf8 -Value "Python candidate unavailable: $candidate; $($_.Exception.Message)"
        }
    }
    if (-not $pythonLocation) { throw '未找到可用的 Python 3.12+。请使用 -Python 指定真实的 python.exe 路径，不要使用 Windows 应用商店别名。' }
    Add-Content -LiteralPath $logPath -Encoding utf8 -Value "Python: $pythonLocation"
    Write-Host "Python: $pythonLocation"
    & $pythonLocation -u @arguments 2>&1 | ForEach-Object {
        $line = $_.ToString()
        $runOutput.Add($line)
        Add-Content -LiteralPath $logPath -Encoding utf8 -Value $line
        Write-Host $line
    }
    $verificationExitCode = $LASTEXITCODE
} catch {
    $line = $_.Exception.Message
    $runOutput.Add($line)
    Add-Content -LiteralPath $logPath -Encoding utf8 -Value $line
} finally { $env:PYTHONUTF8 = $previousPythonUtf8 }
if ($null -eq $verificationExitCode -or $verificationExitCode -ne 0) {
    $details = ($runOutput | Select-Object -Last 20) -join "`n"
    if (-not $details) { $details = "Python 未返回任何输出。请检查 python 是否为有效的 Python 3.12+ 安装，而非 Windows 应用商店别名。" }
    throw "OSS 核验未通过，未确认网站激活。退出码：$verificationExitCode`nPython: $pythonLocation`n$details`n日志：$logPath"
}

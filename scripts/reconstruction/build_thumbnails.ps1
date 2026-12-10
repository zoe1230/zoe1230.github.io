#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Assets,
    [string]$Site = (Join-Path $PSScriptRoot '../../public/reconstruction')
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$assetRoot = [IO.Path]::GetFullPath($Assets)
$siteRoot = [IO.Path]::GetFullPath($Site)
$catalog = Get-Content -LiteralPath (Join-Path $siteRoot 'catalog.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$outDir = Join-Path $siteRoot 'thumbnails'
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
$jpeg = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
$parameters = [Drawing.Imaging.EncoderParameters]::new(1)
$parameters.Param[0] = [Drawing.Imaging.EncoderParameter]::new([Drawing.Imaging.Encoder]::Quality, [long]78)
$count = 0
try {
    foreach ($capture in $catalog.captures) {
        if ($capture.id -notmatch '^[a-zA-Z0-9_-]+$') { throw 'Invalid capture ID' }
        foreach ($lens in @('wide', 'tele')) {
            $inputPath = [IO.Path]::GetFullPath((Join-Path $assetRoot $capture.views.$lens.image))
            if (!$inputPath.StartsWith($assetRoot.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Image outside asset root' }
            $inputImage = [Drawing.Image]::FromFile($inputPath)
            $scale = [Math]::Min(240.0 / $inputImage.Width, 160.0 / $inputImage.Height)
            $bitmap = [Drawing.Bitmap]::new([int]($inputImage.Width * $scale), [int]($inputImage.Height * $scale))
            $graphics = [Drawing.Graphics]::FromImage($bitmap)
            try {
                $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $graphics.DrawImage($inputImage, 0, 0, $bitmap.Width, $bitmap.Height)
                $bitmap.Save((Join-Path $outDir ($capture.id + '-' + $lens + '.jpg')), $jpeg, $parameters)
                $count++
            } finally { $graphics.Dispose(); $bitmap.Dispose(); $inputImage.Dispose() }
        }
    }
} finally { $parameters.Dispose() }
Write-Output "Created $count small navigation thumbnails. Full-size images unchanged."

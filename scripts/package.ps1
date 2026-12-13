#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
. (Join-Path $PSScriptRoot 'source-files.ps1')
$studioRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$studioVersion = (Get-Content -LiteralPath (Join-Path $studioRoot 'manifest.json') -Raw | ConvertFrom-Json).version
$studioVersionRoot = Join-Path $studioRoot ('.release\' + $studioVersion)
$studioPointer = Get-Content -LiteralPath (Join-Path $studioVersionRoot 'current.json') -Raw | ConvertFrom-Json
if ($studioPointer.version -ne $studioVersion -or $studioPointer.build_directory -notmatch '^build-[a-zA-Z0-9]+$') { throw '构建指针无效，请运行 npm run prepare-release' }
$studioReleaseRoot = [System.IO.Path]::GetFullPath((Join-Path $studioVersionRoot $studioPointer.build_directory))
if (-not $studioReleaseRoot.StartsWith($studioVersionRoot + [System.IO.Path]::DirectorySeparatorChar,[System.StringComparison]::OrdinalIgnoreCase)) { throw '构建路径超出版本目录' }
$studioVault = Join-Path $studioReleaseRoot '示例库'
$studioBlankVault = Join-Path $studioReleaseRoot '空白库'
& node (Join-Path $PSScriptRoot 'verify-vault.mjs') --vault $studioVault
if ($LASTEXITCODE -ne 0) { throw '示例库验证失败' }
& node (Join-Path $PSScriptRoot 'verify-vault.mjs') --vault $studioBlankVault --blank
if ($LASTEXITCODE -ne 0) { throw '空白库验证失败' }
$studioOutput = Join-Path $studioRoot ('发行\v' + $studioVersion)
[void][System.IO.Directory]::CreateDirectory($studioOutput)
$studioVaultZip = Join-Path $studioOutput ('创作手记_v' + $studioVersion + '_示例库.zip')
$studioBlankZip = Join-Path $studioOutput ('创作手记_v' + $studioVersion + '_空白库.zip')
$studioSourceZip = Join-Path $studioOutput ('创作手记_v' + $studioVersion + '_源码.zip')
$studioPluginZip = Join-Path $studioOutput ('创作手记_v' + $studioVersion + '_插件更新.zip')
$studioArchives = @($studioVaultZip,$studioBlankZip,$studioPluginZip,$studioSourceZip)
foreach ($studioTarget in @($studioArchives + (Join-Path $studioOutput '校验清单.json') + (Join-Path $studioOutput '交付说明.md'))) {
    if (Test-Path -LiteralPath $studioTarget) { throw ('正式交付文件已存在，保持原样：' + $studioTarget) }
}
[System.IO.Compression.ZipFile]::CreateFromDirectory($studioVault,$studioVaultZip,[System.IO.Compression.CompressionLevel]::Optimal,$true)
[System.IO.Compression.ZipFile]::CreateFromDirectory($studioBlankVault,$studioBlankZip,[System.IO.Compression.CompressionLevel]::Optimal,$true)
$studioPluginRoot = Join-Path $studioVault '.obsidian\plugins\creator-editorial-workspace'
$studioPluginFiles = @('main.js','styles.css','manifest.json','LICENSE')
$studioPluginArchive = [System.IO.Compression.ZipFile]::Open($studioPluginZip,[System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($studioPluginFile in $studioPluginFiles) {
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($studioPluginArchive,(Join-Path $studioPluginRoot $studioPluginFile),('creator-editorial-workspace/' + $studioPluginFile),[System.IO.Compression.CompressionLevel]::Optimal)
    }
} finally { $studioPluginArchive.Dispose() }
$studioArchive = [System.IO.Compression.ZipFile]::Open($studioSourceZip,[System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($studioRelative in (Get-StudioSourceFiles -Root $studioRoot)) {
        $studioAbsolute = [System.IO.Path]::GetFullPath((Join-Path $studioRoot $studioRelative))
        if (-not $studioAbsolute.StartsWith($studioRoot + [System.IO.Path]::DirectorySeparatorChar,[System.StringComparison]::OrdinalIgnoreCase)) { throw '源文件超出工程目录' }
        $studioEntry = '源代码/' + $studioRelative.Replace([char]92,[char]47)
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($studioArchive,$studioAbsolute,$studioEntry,[System.IO.Compression.CompressionLevel]::Optimal)
    }
} finally { $studioArchive.Dispose() }
$studioArchiveHashes = @($studioArchives | ForEach-Object { [ordered]@{ file = [System.IO.Path]::GetFileName($_); bytes = (Get-Item -LiteralPath $_).Length; sha256 = (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant() } })
$studioPluginHashes = @($studioPluginFiles | ForEach-Object { [ordered]@{ file = $_; sha256 = (Get-FileHash -LiteralPath (Join-Path $studioPluginRoot $_) -Algorithm SHA256).Hash.ToLowerInvariant() } })
$studioReceipt = [ordered]@{ version = $studioVersion; archives = $studioArchiveHashes; plugin_files = $studioPluginHashes }
[System.IO.File]::WriteAllText((Join-Path $studioOutput '校验清单.json'),($studioReceipt | ConvertTo-Json -Depth 8) + [Environment]::NewLine,[System.Text.UTF8Encoding]::new($false))
$studioGuide = @(
    ('# 创作手记 v' + $studioVersion),
    '',
    '首次使用请选择空白库；先体验完整流程请选择示例库。解压后在 Obsidian 中打开整个库，启用附带插件。',
    '',
    '已有创作手记库请选择插件更新包，只替换其中四个插件文件，保留笔记与 data.json，再重新启用插件。',
    '',
    '## 下载',
    ''
)
foreach ($studioArchiveFile in $studioArchiveHashes) { $studioGuide += ('- [' + $studioArchiveFile.file + '](' + $studioArchiveFile.file + ')') }
$studioGuide += @('', '源码包包含使用指南、更新说明、字段说明、资源说明和验收记录。', '', 'v1.0.0 的 Windows 桌面功能已通过用户验收；后续新增功能的验证范围请看交付与验收记录，其他系统、移动端和主题组合尚未完成专项验证。', '', '校验清单.json 保存四份压缩包的 SHA-256。可从源码目录运行 scripts/verify-release.ps1 核对。')
[System.IO.File]::WriteAllLines((Join-Path $studioOutput '交付说明.md'),$studioGuide,[System.Text.UTF8Encoding]::new($false))
Get-Item -LiteralPath $studioArchives | Select-Object Name,Length

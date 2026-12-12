#Requires -Version 7.0
param([string]$ReleaseDirectory)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
. (Join-Path $PSScriptRoot 'source-files.ps1')
$studioRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$studioVersion = (Get-Content -LiteralPath (Join-Path $studioRoot 'manifest.json') -Raw | ConvertFrom-Json).version
if (-not $ReleaseDirectory) { $ReleaseDirectory = Join-Path $studioRoot ('发行\v' + $studioVersion) }
$studioReceipt = Get-Content -LiteralPath (Join-Path $ReleaseDirectory '校验清单.json') -Raw | ConvertFrom-Json
if ($studioReceipt.version -ne $studioVersion -or $studioReceipt.archives.Count -ne 4 -or $studioReceipt.plugin_files.Count -ne 4) { throw '校验清单版本或数量不一致' }
function Get-StudioEntryHash {
    param($Entry)
    if (-not $Entry) { throw '压缩包缺少必需文件' }
    $studioStream = $Entry.Open(); $studioHasher = [System.Security.Cryptography.SHA256]::Create()
    try { return [System.BitConverter]::ToString($studioHasher.ComputeHash($studioStream)).Replace('-','').ToLowerInvariant() }
    finally { $studioStream.Dispose(); $studioHasher.Dispose() }
}
function Read-StudioEntry {
    param($Entry)
    if (-not $Entry) { throw '压缩包缺少必需文档' }
    $studioReader = [System.IO.StreamReader]::new($Entry.Open())
    try { return $studioReader.ReadToEnd() } finally { $studioReader.Dispose() }
}
$studioExpectedNames = @('空白库','示例库','插件更新','源码') | ForEach-Object { '创作手记_v' + $studioVersion + '_' + $_ + '.zip' }
foreach ($studioExpectedName in $studioExpectedNames) { if (@($studioReceipt.archives | Where-Object file -EQ $studioExpectedName).Count -ne 1) { throw '校验清单缺少正式文件或包含重复项' } }
foreach ($studioInfo in $studioReceipt.archives) {
    if ($studioInfo.file -notin $studioExpectedNames) { throw '未知发行包' }
    $studioArchivePath = Join-Path $ReleaseDirectory $studioInfo.file
    if ((Get-Item -LiteralPath $studioArchivePath).Length -ne $studioInfo.bytes -or (Get-FileHash -LiteralPath $studioArchivePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $studioInfo.sha256) { throw ('哈希或大小不一致：' + $studioInfo.file) }
    $studioZip = [System.IO.Compression.ZipFile]::OpenRead($studioArchivePath)
    try {
        foreach ($studioEntry in $studioZip.Entries) {
            if ($studioEntry.FullName -match '(^|/)\.\.(/|$)|^[A-Za-z]:|^/|\\|(^|/)(node_modules|\.test-runtime|\.release|data\.json|workspace[^/]*\.json)(/|$)|历史记录|阶段[123]') { throw ('发行包包含不应交付的路径：' + $studioEntry.FullName) }
        }
        if ($studioInfo.file -like '*_源码.zip') {
            $studioSources = @(Get-StudioSourceFiles -Root $studioRoot)
            if ($studioZip.Entries.Count -ne $studioSources.Count) { throw '源码文件数量不一致' }
            foreach ($studioRelative in $studioSources) {
                $studioEntryName = '源代码/' + $studioRelative.Replace([char]92,[char]47)
                if ((Get-StudioEntryHash ($studioZip.GetEntry($studioEntryName))) -ne (Get-FileHash -LiteralPath (Join-Path $studioRoot $studioRelative)).Hash.ToLowerInvariant()) { throw ('源码文件不一致：' + $studioRelative) }
            }
            foreach ($studioJsonName in @('package.json','manifest.json','package-lock.json')) {
                $studioJson = Read-StudioEntry ($studioZip.GetEntry('源代码/' + $studioJsonName)) | ConvertFrom-Json -AsHashtable
                if ($studioJson.version -ne $studioVersion) { throw ('源码版本不一致：' + $studioJsonName) }
                if ($studioJsonName -eq 'package-lock.json' -and $studioJson['packages']['']['version'] -ne $studioVersion) { throw '锁文件根版本不一致' }
            }
        } else {
            $studioPluginPrefix = 'creator-editorial-workspace/'
            if ($studioInfo.file -like '*_空白库.zip') { $studioBase = '空白库/'; $studioPluginPrefix = $studioBase + '.obsidian/plugins/creator-editorial-workspace/' }
            elseif ($studioInfo.file -like '*_示例库.zip') { $studioBase = '示例库/'; $studioPluginPrefix = $studioBase + '.obsidian/plugins/creator-editorial-workspace/' }
            elseif ($studioZip.Entries.Count -ne 4) { throw '插件更新包应只有四个文件' }
            foreach ($studioPluginFile in $studioReceipt.plugin_files) {
                if ($studioPluginFile.file -notin @('main.js','styles.css','manifest.json','LICENSE')) { throw '未知插件文件' }
                if ((Get-StudioEntryHash ($studioZip.GetEntry($studioPluginPrefix + $studioPluginFile.file))) -ne $studioPluginFile.sha256) { throw '库与更新包中的插件不一致' }
            }
            $studioManifest = Read-StudioEntry ($studioZip.GetEntry($studioPluginPrefix + 'manifest.json')) | ConvertFrom-Json
            if ($studioManifest.version -ne $studioVersion) { throw '插件版本不一致' }
            if ($studioInfo.file -notlike '*_插件更新.zip') {
                foreach ($studioDoc in @(@('00_开始使用.md','使用指南.md'),@('08_说明/使用指南.md','使用指南.md'),@('08_说明/字段与数据.md','字段说明.md'),@('08_说明/更新说明.md','更新说明.md'),@('08_说明/资源说明.md','资源说明.md'))) {
                    if ((Get-StudioEntryHash ($studioZip.GetEntry($studioBase + $studioDoc[0]))) -ne (Get-FileHash -LiteralPath (Join-Path $studioRoot $studioDoc[1])).Hash.ToLowerInvariant()) { throw ('库内文档未同步：' + $studioDoc[0]) }
                }
            }
            if ($studioInfo.file -like '*_空白库.zip') {
                foreach ($studioEntry in $studioZip.Entries) {
                    if ($studioEntry.FullName -match '^空白库/(02_素材|03_作品|04_发布|05_经验)/.+\.md$') {
                        if ((Read-StudioEntry $studioEntry) -match '(?m)^kind: "(content|material|publication|experience)"\r?$') { throw '空白库混入创作记录' }
                    }
                }
                if ((Read-StudioEntry ($studioZip.GetEntry('空白库/01_账号档案/账号档案.md'))) -notmatch 'display_name: "我的创作间"') { throw '空白库名称不是默认值' }
            }
        }
        Write-Output ($studioInfo.file + '：版本、SHA-256 与内容核对通过')
    } finally { $studioZip.Dispose() }
}
Write-Output ('创作手记 v' + $studioVersion + ' 四份正式发行包校验通过。')

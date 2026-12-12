function Get-StudioSourceFiles {
    param([string]$Root)
    $studioFiles = @('package.json','package-lock.json','tsconfig.json','manifest.json','README.md','LICENSE','使用指南.md','更新说明.md','字段说明.md','资源说明.md','交付与验收记录.md','CHANGELOG.md','CONTRIBUTING.md','.gitignore')
    $studioFiles += @(Get-ChildItem -LiteralPath (Join-Path $Root 'src'),(Join-Path $Root 'tests'),(Join-Path $Root 'scripts'),(Join-Path $Root '.github') -Recurse -File -Force | ForEach-Object { $_.FullName.Substring($Root.Length + 1) })
    return @($studioFiles | Sort-Object -Unique)
}

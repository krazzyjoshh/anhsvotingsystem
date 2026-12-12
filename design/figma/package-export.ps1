$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$designDirectory = $PSScriptRoot
$archivePath = Join-Path $designDirectory 'ANHS-Vote-Figma-package.zip'
$entries = [ordered]@{
    'README.md' = (Join-Path $designDirectory 'PACKAGE-README.md')
    'screens.json' = (Join-Path $designDirectory 'screens.json')
    'design-tokens.json' = (Join-Path $designDirectory 'design-tokens.json')
    'preview.html' = (Join-Path $designDirectory 'preview.html')
    'ANHS-Vote-overview.svg' = (Join-Path $designDirectory 'ANHS-Vote-overview.svg')
    'ANHS-Vote-Figma-import.svg' = (Join-Path $designDirectory 'ANHS-Vote-Figma-import.svg')
    'figma-import-preview.png' = (Join-Path $designDirectory 'figma-import-preview.png')
    'assets/branding/agusan-national-high-school.png' = (Join-Path $designDirectory '../../web/public/branding/agusan-national-high-school.png')
    'assets/branding/deped-seal.png' = (Join-Path $designDirectory '../../web/public/branding/deped-seal.png')
    'assets/branding/SOURCES.md' = (Join-Path $designDirectory '../../web/public/branding/SOURCES.md')
}

$screenFiles = @(Get-ChildItem -LiteralPath (Join-Path $designDirectory 'screens') -Filter '*.svg' -File | Sort-Object Name)
if ($screenFiles.Count -ne 20) { throw 'Expected exactly 20 SVG screens.' }
foreach ($screen in $screenFiles) { $entries.Add(('screens/' + $screen.Name), $screen.FullName) }
foreach ($sourcePath in $entries.Values) {
    if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) { throw "Missing package source: $sourcePath" }
}

$stream = [System.IO.File]::Open($archivePath, [System.IO.FileMode]::Create)
$archive = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($entryName in $entries.Keys) {
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $entries[$entryName], $entryName, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
} finally {
    $archive.Dispose()
    $stream.Dispose()
}

$verification = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
try {
    $screenCount = @($verification.Entries | Where-Object { $_.FullName -match '^screens/[^/]+\.svg$' }).Count
    if ($screenCount -ne 20 -or $verification.Entries.Count -ne $entries.Count) { throw 'ZIP inventory does not match the package sources.' }
    foreach ($entry in $verification.Entries) {
        if ($entry.Length -eq 0) { throw "Empty package entry: $($entry.FullName)" }
    }
    [pscustomobject]@{
        File = $archivePath
        Screens = $screenCount
        Entries = $verification.Entries.Count
        SizeMB = [math]::Round((Get-Item -LiteralPath $archivePath).Length / 1MB, 2)
        SHA256 = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash
    } | ConvertTo-Json
} finally {
    $verification.Dispose()
}

param([string]$ArchiveName = 'anhs-vote-dockhosting.zip')
$ErrorActionPreference = 'Stop'
if ([IO.Path]::GetFileName($ArchiveName) -ne $ArchiveName -or -not $ArchiveName.EndsWith('.zip')) {
    throw 'ArchiveName must be a ZIP filename.'
}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$outputDirectory = Join-Path $projectRoot 'deployment'
$archivePath = [System.IO.Path]::GetFullPath((Join-Path $outputDirectory $ArchiveName))
if (-not $archivePath.StartsWith($projectRoot + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'Deployment archive must stay inside the project directory.'
}
if (Test-Path -LiteralPath $archivePath) { throw 'Archive already exists. Choose a new ArchiveName to preserve the previous package.' }

$relativeFiles = @(
    'Dockerfile', '.dockerignore', '.gitignore', 'README.md', 'package.json', 'package-lock.json',
    'scripts/check-dev-ports.js', 'scripts/package-dockhosting.ps1', 'scripts/start-local-chain.sh',
    'server/package.json', 'server/package-lock.json', 'server/.env.example',
    'server/scripts/start-production.js', 'server/scripts/start-alwaysdata.js', 'server/scripts/reset-admin.js', 'server/scripts/diagnose.js',
    'web/package.json', 'web/package-lock.json', 'web/index.html', 'web/vite.config.js',
    'chain/target/idl/voting_system.json',
    'chain/target/deploy/voting_system.so',
    'chain/Anchor.toml', 'chain/Cargo.toml', 'chain/Cargo.lock', 'chain/rust-toolchain.toml',
    'chain/package.json', 'chain/yarn.lock', 'chain/tsconfig.json',
    'chain/programs/voting-system/Cargo.toml', 'chain/programs/voting-system/src/lib.rs',
    'chain/tests/voting-system.ts', 'chain/tests/receipt-voting.ts',
    'docs/DOCKHOSTING.md', 'docs/ALWAYSDATA.md', 'docs/WINDOWS_TRANSFER.md',
    'docs/RUN_AND_CONFIGURATION.md', 'docs/EMAIL_SETUP.md', 'docs/STUDENT_REGISTRATION.md',
    'docs/QA_REPORT.md', 'docs/SYSTEM_AUDIT_2026-11-17.md', 'docs/SETUP_AFTER_AUDIT.md',
    'docs/SOLANA_WALLET_AUDIT_2026-11-17.md'
)
$sourceDirectories = @('server/src', 'server/scripts', 'server/tests', 'web/src', 'web/public', 'web/tests', 'web/dist')
foreach ($directory in $sourceDirectories) {
    foreach ($file in (Get-ChildItem -LiteralPath (Join-Path $projectRoot $directory) -Recurse -File)) {
        if ($file.Name -like '.env*' -or $file.Name -like '*.sqlite*' -or $file.Name -like '*-keypair.json' -or
            $file.Name -eq 'id.json' -or $file.Name -like '*.pem' -or $file.Name -like '*.key') {
            continue
        }
        $relativeFiles += $file.FullName.Substring($projectRoot.Length + 1).Replace('\', '/')
    }
}

New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
$stream = [System.IO.File]::Open($archivePath, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
$archive = New-Object System.IO.Compression.ZipArchive($stream, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    $manifest = [System.Collections.Generic.List[string]]::new()
    foreach ($relative in ($relativeFiles | Sort-Object -Unique)) {
        $sourcePath = Join-Path $projectRoot $relative
        if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) { throw "Missing deployment source: $relative" }
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $archive, $sourcePath, $relative, [System.IO.Compression.CompressionLevel]::Optimal
        ) | Out-Null
        $manifest.Add((Get-FileHash -LiteralPath $sourcePath -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + $relative)
    }
    $entry = $archive.CreateEntry('SOURCE_SHA256SUMS')
    $writer = [IO.StreamWriter]::new($entry.Open(), [Text.UTF8Encoding]::new($false))
    try { $writer.Write(($manifest -join "`n") + "`n") } finally { $writer.Dispose() }
} finally {
    $archive.Dispose()
    $stream.Dispose()
}
Write-Output "Deployment source archive: $archivePath"
Write-Output 'Private configuration, election data, wallet keys, and node_modules are excluded.'

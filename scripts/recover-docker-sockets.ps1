# Recovery for Docker Desktop's inaccessible AF_UNIX runtime sockets on Windows.
# Run only after fully quitting Docker Desktop. Nothing is deleted; data volumes
# and the WSL disk are not touched. This is a workaround, not a Docker bug fix.
$ErrorActionPreference = 'Stop'
if (Get-Process -Name 'Docker Desktop', 'com.docker.backend' -ErrorAction SilentlyContinue) {
    throw 'Quit Docker Desktop first. Refusing to alter runtime directories while Docker processes exist.'
}

$dockerLocalRoot = [Environment]::GetFolderPath('LocalApplicationData')
$dockerRoamingRoot = [Environment]::GetFolderPath('ApplicationData')
if (-not $dockerLocalRoot -or -not $dockerRoamingRoot) {
    throw 'Cannot resolve Windows application-data directories.'
}
$dockerRepairStamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$dockerSettingsPath = Join-Path $dockerRoamingRoot 'Docker\settings-store.json'
if (Test-Path -LiteralPath $dockerSettingsPath) {
    $dockerSettingsBackup = "$dockerSettingsPath.backup-$dockerRepairStamp"
    if (Test-Path -LiteralPath $dockerSettingsBackup) { throw 'Settings backup already exists.' }
    Copy-Item -LiteralPath $dockerSettingsPath -Destination $dockerSettingsBackup
    Write-Output "Settings preserved: $dockerSettingsBackup"
}

foreach ($dockerRuntimeRelative in @('Docker\run', 'docker-secrets-engine')) {
    $dockerRuntimePath = Join-Path $dockerLocalRoot $dockerRuntimeRelative
    if (-not (Test-Path -LiteralPath $dockerRuntimePath)) { continue }
    $dockerRuntimeItem = Get-Item -LiteralPath $dockerRuntimePath -Force
    $dockerExpectedPath = [IO.Path]::GetFullPath($dockerRuntimePath)
    if ($dockerRuntimeItem.FullName -ne $dockerExpectedPath -or
        -not $dockerRuntimeItem.PSIsContainer -or
        ($dockerRuntimeItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Unexpected runtime directory: $dockerRuntimePath"
    }
    $dockerRuntimeBackupName = $dockerRuntimeItem.Name + '.backup-' + $dockerRepairStamp
    $dockerRuntimeBackupPath = Join-Path $dockerRuntimeItem.Parent.FullName $dockerRuntimeBackupName
    if (Test-Path -LiteralPath $dockerRuntimeBackupPath) { throw 'Runtime backup already exists.' }
    Rename-Item -LiteralPath $dockerRuntimePath -NewName $dockerRuntimeBackupName
    Write-Output "Runtime preserved: $dockerRuntimeBackupPath"
}

docker desktop start --detach
if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop start failed. Preserve the backups and inspect the backend log.' }
Write-Output 'Start requested. Verify docker version and docker compose ps; this message is not proof of engine readiness.'

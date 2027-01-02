#!/usr/bin/env pwsh
# Fellow 로컬 통합 개발 실행 스크립트 (PostgreSQL + 마이그레이션 + server + web)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
  Write-Host "[fellow] .env.example을 복사해 .env를 생성했습니다."
}

Write-Host "[fellow] PostgreSQL 17 (pgvector) 컨테이너를 시작합니다..."
docker compose -f deploy/docker-compose.dev.yml up -d --wait

Write-Host "[fellow] DB 마이그레이션을 실행합니다..."
Push-Location "$Root\server"
try {
  pnpm migrate
} finally {
  Pop-Location
}

Write-Host "[fellow] 백엔드(:3000)와 프론트엔드(:5173)를 동시에 실행합니다. 종료하려면 Ctrl+C를 누르세요."
$serverJob = Start-Process -FilePath "pnpm" -ArgumentList "dev" -WorkingDirectory "$Root\server" -NoNewWindow -PassThru
$webJob = Start-Process -FilePath "pnpm" -ArgumentList "dev:web" -WorkingDirectory "$Root\client" -NoNewWindow -PassThru

try {
  Wait-Process -Id $serverJob.Id, $webJob.Id
} finally {
  if (-not $serverJob.HasExited) { Stop-Process -Id $serverJob.Id -Force -ErrorAction SilentlyContinue }
  if (-not $webJob.HasExited) { Stop-Process -Id $webJob.Id -Force -ErrorAction SilentlyContinue }
}

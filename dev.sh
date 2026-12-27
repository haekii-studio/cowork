#!/usr/bin/env bash
# Cowork 로컬 통합 개발 실행 스크립트 (PostgreSQL + 마이그레이션 + server + web)
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if [ ! -f ".env" ]; then
  cp .env.example .env
  echo "[cowork] .env.example을 복사해 .env를 생성했습니다."
fi

echo "[cowork] PostgreSQL 17 (pgvector) 컨테이너를 시작합니다..."
docker compose -f deploy/docker-compose.dev.yml up -d --wait

echo "[cowork] DB 마이그레이션을 실행합니다..."
(cd server && pnpm migrate)

echo "[cowork] 백엔드(:3000)와 프론트엔드(:5173)를 동시에 실행합니다."
(cd server && pnpm dev) &
SERVER_PID=$!
(cd client && pnpm dev:web) &
WEB_PID=$!

trap 'kill "$SERVER_PID" "$WEB_PID" 2>/dev/null || true' EXIT INT TERM
wait "$SERVER_PID" "$WEB_PID"

#!/usr/bin/env bash
# Fellow 셀프호스트 원커맨드 Docker 설치 스크립트
# 사용법:
#   ./deploy/install.sh
#   FELLOW_PUBLIC_URL=https://fellow.example.org FELLOW_ADMIN_EMAIL=admin@example.org ./deploy/install.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${ROOT_DIR}/.env"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.yml"

export PATH="${PATH}:/usr/local/bin:/snap/bin"

log() { printf '[fellow:install] %s\n' "$*"; }
err() { printf '[fellow:install] 오류: %s\n' "$*" >&2; exit 1; }

# Docker 실행 명령 자동 탐지 (일반 사용자 / snap / sudo)
DOCKER_CMD=()
if command -v docker >/dev/null 2>&1; then
  if docker info >/dev/null 2>&1; then
    DOCKER_CMD=(docker)
  elif command -v sudo >/dev/null 2>&1 && sudo docker info >/dev/null 2>&1; then
    DOCKER_CMD=(sudo docker)
  else
    err "Docker 데몬에 접근할 수 없습니다. docker 그룹 권한 또는 sudo를 확인하세요."
  fi
else
  err "Docker가 설치되어 있지 않습니다. 먼저 Docker Engine과 Compose v2를 설치하세요."
fi

if ! "${DOCKER_CMD[@]}" compose version >/dev/null 2>&1; then
  err "Docker Compose v2 플러그인이 필요합니다."
fi

gen_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  elif [ -r /dev/urandom ]; then
    head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
  else
    err "난수 생성기(openssl 또는 /dev/urandom)를 찾을 수 없습니다."
  fi
}

prompt_val() {
  local var_name="$1"
  local label="$2"
  local default_val="$3"
  local current_val="${!var_name:-}"
  if [ -n "${current_val}" ]; then
    printf '%s' "${current_val}"
    return
  fi
  if [ -t 0 ]; then
    local input=""
    read -r -p "${label} [${default_val}]: " input
    printf '%s' "${input:-${default_val}}"
  else
    printf '%s' "${default_val}"
  fi
}

prompt_secret() {
  local var_name="$1"
  local label="$2"
  local current_val="${!var_name:-}"
  if [ -n "${current_val}" ]; then
    printf '%s' "${current_val}"
    return
  fi
  if [ -t 0 ]; then
    local input=""
    read -r -s -p "${label} (비우면 자동 생성): " input
    printf '\n' >&2
    if [ -n "${input}" ]; then
      printf '%s' "${input}"
    else
      gen_secret | cut -c1-20
    fi
  else
    gen_secret | cut -c1-20
  fi
}

log "Fellow 셀프호스트 설치를 시작합니다 (${ROOT_DIR})"

CREATED_ADMIN_PASS=""
if [ -f "${ENV_FILE}" ] && [ "${FELLOW_FORCE_ENV:-${COWORK_FORCE_ENV:-${COOP_FORCE_ENV:-${DEN_FORCE_ENV:-0}}}}" != "1" ]; then
  log "기존 .env 파일을 발견했습니다. 기존 비밀키와 설정을 유지합니다."
else
  FELLOW_PUBLIC_URL="${FELLOW_PUBLIC_URL:-${COWORK_PUBLIC_URL:-${COOP_PUBLIC_URL:-${DEN_PUBLIC_URL:-}}}}"
  FELLOW_PORT="${FELLOW_PORT:-${COWORK_PORT:-${COOP_PORT:-${DEN_PORT:-}}}}"
  FELLOW_BIND_HOST="${FELLOW_BIND_HOST:-${COWORK_BIND_HOST:-${COOP_BIND_HOST:-${DEN_BIND_HOST:-}}}}"
  FELLOW_ADMIN_EMAIL="${FELLOW_ADMIN_EMAIL:-${COWORK_ADMIN_EMAIL:-${COOP_ADMIN_EMAIL:-${DEN_ADMIN_EMAIL:-}}}}"
  FELLOW_ADMIN_NAME="${FELLOW_ADMIN_NAME:-${COWORK_ADMIN_NAME:-${COOP_ADMIN_NAME:-${DEN_ADMIN_NAME:-}}}}"
  FELLOW_ADMIN_PASSWORD="${FELLOW_ADMIN_PASSWORD:-${COWORK_ADMIN_PASSWORD:-${COOP_ADMIN_PASSWORD:-${DEN_ADMIN_PASSWORD:-}}}}"
  PUBLIC_URL="$(prompt_val FELLOW_PUBLIC_URL "접속 URL (예: https://fellow.example.org)" "http://localhost:3000")"
  PUBLIC_URL="${PUBLIC_URL%/}"
  PORT="$(prompt_val FELLOW_PORT "호스트 포트" "3000")"
  BIND_HOST="$(prompt_val FELLOW_BIND_HOST "바인드 호스트 (리버스 프록시 뒤면 127.0.0.1 권장)" "0.0.0.0")"
  ADMIN_EMAIL="$(prompt_val FELLOW_ADMIN_EMAIL "초기 관리자 이메일" "admin@example.com")"
  ADMIN_NAME="$(prompt_val FELLOW_ADMIN_NAME "초기 관리자 이름" "Fellow Admin")"
  ADMIN_PASS="$(prompt_secret FELLOW_ADMIN_PASSWORD "초기 관리자 비밀번호")"
  CREATED_ADMIN_PASS="${ADMIN_PASS}"

  PG_PASS="$(gen_secret | cut -c1-24)"
  SESSION_SECRET="$(gen_secret)"
  SECRET_KEY="$(gen_secret)"

  COOKIE_SECURE="false"
  if [[ "${PUBLIC_URL}" == https://* ]]; then
    COOKIE_SECURE="true"
  fi

  cat > "${ENV_FILE}" <<EOF
# Fellow 셀프호스트 환경 설정 (install.sh 자동 생성)
POSTGRES_DB=fellow
POSTGRES_USER=fellow
POSTGRES_PASSWORD=${PG_PASS}

PORT=${PORT}
FELLOW_BIND_HOST=${BIND_HOST}
FELLOW_PUBLIC_URL=${PUBLIC_URL}
WEB_ORIGIN=${PUBLIC_URL}

SESSION_SECRET=${SESSION_SECRET}
SESSION_TTL_HOURS=168
SESSION_COOKIE_SECURE=${COOKIE_SECURE}

FELLOW_BOOTSTRAP_ADMIN_EMAIL=${ADMIN_EMAIL}
FELLOW_BOOTSTRAP_ADMIN_PASSWORD=${ADMIN_PASS}
FELLOW_BOOTSTRAP_ADMIN_NAME=${ADMIN_NAME}

# 조직 AI API 키 암호화 키 (AES-256-GCM)
FELLOW_SECRET_KEY=${SECRET_KEY}

# 선택: 웹 UI(운영·관리 > AI 모델 설정)에서도 등록할 수 있습니다.
FELLOW_LLM_PROVIDER=${FELLOW_LLM_PROVIDER:-${COWORK_LLM_PROVIDER:-${COOP_LLM_PROVIDER:-${DEN_LLM_PROVIDER:-}}}}
FELLOW_LLM_MODEL=${FELLOW_LLM_MODEL:-${COWORK_LLM_MODEL:-${COOP_LLM_MODEL:-${DEN_LLM_MODEL:-}}}}
FELLOW_LLM_API_KEY=${FELLOW_LLM_API_KEY:-${COWORK_LLM_API_KEY:-${COOP_LLM_API_KEY:-${DEN_LLM_API_KEY:-}}}}
FELLOW_LLM_BASE_URL=${FELLOW_LLM_BASE_URL:-${COWORK_LLM_BASE_URL:-${COOP_LLM_BASE_URL:-${DEN_LLM_BASE_URL:-}}}}
EOF
  chmod 600 "${ENV_FILE}"
  log ".env 파일을 생성했습니다 (권한 600)."
fi

COMPOSE_ARGS=(--env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")
if [ -f "${SCRIPT_DIR}/docker-compose.override.yml" ]; then
  COMPOSE_ARGS+=(-f "${SCRIPT_DIR}/docker-compose.override.yml")
fi

INSTALL_MODE="${FELLOW_INSTALL_MODE:-${COWORK_INSTALL_MODE:-${COOP_INSTALL_MODE:-${DEN_INSTALL_MODE:-build}}}}"
if [ "${INSTALL_MODE}" = "pull" ]; then
  log "컨테이너 이미지를 받아 기동합니다..."
  "${DOCKER_CMD[@]}" compose "${COMPOSE_ARGS[@]}" pull
  "${DOCKER_CMD[@]}" compose "${COMPOSE_ARGS[@]}" up -d
else
  log "Docker 이미지를 빌드하고 2컨테이너(fellow-app + postgres)를 기동합니다..."
  "${DOCKER_CMD[@]}" compose "${COMPOSE_ARGS[@]}" up -d --build
fi

# .env에서 PORT / FELLOW_PUBLIC_URL(또는 COWORK/COOP/DEN 폴백) / 관리자 이메일 읽기
APP_PORT="$(grep -E '^PORT=' "${ENV_FILE}" | tail -n1 | cut -d= -f2- || echo 3000)"
APP_URL="$(grep -E '^(FELLOW|COWORK|COOP|DEN)_PUBLIC_URL=' "${ENV_FILE}" | tail -n1 | cut -d= -f2- || echo "http://localhost:${APP_PORT}")"
APP_ADMIN="$(grep -E '^(FELLOW|COWORK|COOP|DEN)_BOOTSTRAP_ADMIN_EMAIL=' "${ENV_FILE}" | tail -n1 | cut -d= -f2- || echo "admin@example.com")"

log "헬스체크 대기 중 (http://127.0.0.1:${APP_PORT}/api/v1/health)..."
READY=0
for _ in $(seq 1 45); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/v1/health" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 2
done

if [ "${READY}" != "1" ]; then
  log "헬스체크가 시간 내에 응답하지 않았습니다. 최근 로그를 출력합니다:"
  "${DOCKER_CMD[@]}" compose "${COMPOSE_ARGS[@]}" logs --tail=50 fellow-app
  exit 1
fi

if [ "${FELLOW_SEED_SAMPLE:-${COWORK_SEED_SAMPLE:-${COOP_SEED_SAMPLE:-${DEN_SEED_SAMPLE:-0}}}}" = "1" ]; then
  log "초기 샘플 데이터를 적재합니다..."
  "${DOCKER_CMD[@]}" compose "${COMPOSE_ARGS[@]}" exec -T fellow-app node dist/scripts/seed-sample.js
fi

cat <<EOF

============================================================
Fellow 설치 및 기동이 완료되었습니다!
- 접속 주소: ${APP_URL}
- 내부 포트: 127.0.0.1:${APP_PORT}
- 관리자 이메일: ${APP_ADMIN}
EOF
if [ -n "${CREATED_ADMIN_PASS}" ]; then
  printf -- '- 관리자 비밀번호: %s (최초 로그인 후 변경 권장)\n' "${CREATED_ADMIN_PASS}"
fi
cat <<EOF
- 상태 확인: ${DOCKER_CMD[*]} compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" ps
- 로그 보기: ${DOCKER_CMD[*]} compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" logs -f fellow-app
============================================================
EOF

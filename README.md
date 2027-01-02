# Fellow

**The Team Context & Knowledge OS for AI Agents**

오픈소스 셀프호스트 **지식베이스 · 표준 컨텍스트 배포(Skill · Rule · MCP) · 웹 PWA & `fellow` CLI** 플랫폼입니다.  
팀의 지식과 표준 규칙·스킬을 서버 단일 원본으로 관리하고, 사람(웹 PWA)과 로컬 AI 에이전트(Claude Code · Codex · Cursor · Antigravity)가 같은 기준으로 협업합니다.

> MIT 라이선스 오픈소스 프로젝트입니다. 릴리스는 [GitHub Releases](https://github.com/haekii-studio/fellow/releases)에서 확인할 수 있습니다.

## 저장소 구조

| 경로 | 역할 | 스택 |
| --- | --- | --- |
| `server/` | API · 지식베이스 · 카탈로그 (`@fellow/server`) | NestJS 12 · Fastify 5 · Node.js 24 · Drizzle · PostgreSQL 17 (`pgvector`) |
| `client/apps/web/` | 웹 · PWA · 내장 비서 UI (`@fellow/web`) | React 19 · Vite · TanStack Router/Query · `@haekii-studio/ui-react` |
| `cli/` | 표준 Skill·Rule·MCP 배포 및 지식베이스 CLI (`@fellow/cli`) | Node.js 24 · TypeScript · OS 키체인 |
| `deploy/` | 셀프호스팅 Docker Compose 배포 | `fellow-app` + `postgres` 2컨테이너 |
| `sdk/fellow-app-sdk/` | 인앱 OAuth PKCE · `postMessage` SDK | TypeScript · Web Crypto |
| `docs/adr/` | 아키텍처 결정 기록 | ADR 마크다운 |

## 로컬 개발

```powershell
# Windows (PostgreSQL 17 + 마이그레이션 + server:3000 + web:5173)
.\dev.ps1
```

```bash
# macOS / Linux
./dev.sh
```

### `fellow` CLI 빌드

```bash
cd cli && pnpm install && pnpm check
```

## 셀프호스트 배포

```bash
chmod +x deploy/install.sh
./deploy/install.sh
```

수동 실행 시:

```bash
cp .env.example .env
# .env에서 POSTGRES_PASSWORD, SESSION_SECRET, FELLOW_SECRET_KEY, FELLOW_BOOTSTRAP_ADMIN_PASSWORD 설정
docker compose -f deploy/docker-compose.yml up -d --build
```

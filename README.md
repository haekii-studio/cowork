# Fellow

**"The Team Workflow & Knowledge OS for AI Agents"**

오픈소스 셀프호스트 **지식베이스(레이어 1) · XState 워크플로우/팩 하네스(레이어 2) · 웹 PWA & `fellow` CLI(레이어 3)** 플랫폼입니다. *(이전 코드명: Cowork · Co-op · Den)*  
팀의 사실·관계(지식베이스)와 규범·절차(`flow.yml` 기반 워크플로우 하네스)를 단일 코어로 정렬해, 사람 팀과 로컬 AI 에이전트(Claude Code · Codex · Antigravity)가 한 공간에서 일관되게 협업하도록 설계합니다. 자세한 전환 방향은 [ADR-0025](docs/adr/0025-fellow-rebrand-and-cli-harness.md)를 참고하세요.

> MIT 라이선스로 공개된 오픈소스 프로젝트입니다. 컨테이너 이미지와 기존 데스크톱 릴리스는 [GitHub Releases](https://github.com/haekii-studio/fellow/releases)에서 확인할 수 있습니다.

## 저장소 구조

| 경로 | 역할 | 스택 |
| --- | --- | --- |
| `client/apps/web/` | 웹 · PWA · 내장 비서 UI 클라이언트 (`@fellow/web`) | React 19 · Vite · `vite-plugin-pwa` · TanStack Router/Query · `@haekii-studio/ui-react` |
| `client/apps/desktop/` | 데스크톱 앱 (`@fellow/desktop`, 신규 기능 투자 중단 · 선택 창구) | Electron · `electron-updater` · `electron-builder` |
| `client/packages/desktop-contract/` | Electron Main ↔ Renderer IPC 계약 (`@fellow/desktop-contract`) | 순수 TypeScript · Zod v4 |
| `server/` | API · 지식베이스 · 마켓스토어 · Remote MCP (`@fellow/server`) | NestJS 12 · Fastify 5 · Node.js 24 · Drizzle ORM · PostgreSQL 17 (`pgvector`) |
| `deploy/` | 셀프호스팅 Docker Compose 및 배포 템플릿 | Docker Compose 2컨테이너 (`fellow-app` + `postgres`) |
| `sdk/fellow-app-sdk/` | 인앱 `postMessage` · OAuth PKCE 브리지 SDK | 의존성 없는 순수 TypeScript · Web Crypto |
| `plugins/` | 공용 에이전트 플러그인 (`fellow`, `fellow-builder`) | Claude Code · Codex · Antigravity 공용 규격 |
| `docs/adr/` | 아키텍처 · 제품 결정 기록 | ADR 마크다운 (`docs/adr/NNNN-*.md`) |
| `docs/guides/` | 저장소 전용 구현 가이드 | NestJS 12 + Fastify 5 기준 |
| `.agents/skills/` | 프로젝트 로컬 에이전트 스킬 (`fellow-app-builder`, `haekii-ui` 등) | Agent Skills 표준 (`SKILL.md`) |

> **`fellow` CLI (`@fellow/cli`)**: [ADR-0025](docs/adr/0025-fellow-rebrand-and-cli-harness.md)에 따라 루트 `cli/` 패키지로 추가될 예정이며, `server/`·`client/` 소스를 직접 참조하지 않고 HTTP API 계약만 사용합니다.

## 로컬 개발 빠른 시작

```powershell
# Windows (PostgreSQL 17 + 마이그레이션 + server:3000 + web:5173 통합 실행)
.\dev.ps1
```

```bash
# macOS / Linux (통합 실행)
./dev.sh
```

개별 실행이 필요할 때:

```bash
# 1. 환경변수 준비
cp .env.example .env

# 2. PostgreSQL 17 (pgvector) 기동
docker compose -f deploy/docker-compose.dev.yml up -d

# 3. 백엔드 마이그레이션 · 데모 시드 · 실행
cd server && pnpm install && pnpm migrate && pnpm seed:sample && pnpm dev

# 4. 클라이언트 실행 (별도 터미널)
cd client && pnpm install && pnpm dev:web
# 데스크톱 앱 개발 실행 (선택)
cd client && pnpm dev:desktop
```

### 셀프호스트 배포 (2컨테이너 · 원커맨드 설치)

```bash
chmod +x deploy/install.sh
./deploy/install.sh
```

접속 URL(`https://fellow.example.org`), 포트, 관리자 이메일·비밀번호만 입력하면 `SESSION_SECRET`·`FELLOW_SECRET_KEY`(구 `COWORK_SECRET_KEY` · `COOP_SECRET_KEY` · `DEN_SECRET_KEY` 호환)·DB 비밀번호가 자동 생성되고 `fellow-app` + `postgres` 2컨테이너가 빌드·기동됩니다.

수동 실행이 필요할 때:

```bash
cp .env.example .env
# .env에서 POSTGRES_PASSWORD, SESSION_SECRET, FELLOW_SECRET_KEY, FELLOW_BOOTSTRAP_ADMIN_PASSWORD 수정 (기존 COWORK_* / COOP_* / DEN_* 키도 계속 호환)
docker compose -f deploy/docker-compose.yml up -d --build
```

## 단계별 로드맵

1. **Phase 1 (v0.1 — 코어 허브 & Remote MCP)** *(구축 완료)*: 지식베이스 DB(YAML 시드 임포트 · `WITH RECURSIVE` 영향도) · 마켓스토어 UI(Git 소스 단방향 동기화 + Private 스킬/MCP) · Remote MCP(`/mcp`, 2중 프로젝트 격리 가드)
2. **Phase 2 (v0.2 — 개인 비서 PWA & 지식 제안)**: 웹/PWA 1:1 개인 비서 채팅 · 장기 기억 · 스킬/외부 MCP 장착 · `kb_proposals` 승인 큐 · 팀 채팅방(WebSocket) · OAuth 2.1
3. **Phase 3 (ADR-0025 — Fellow & XState 워크플로우 하네스)**: `Cowork → Fellow` 리브랜딩 · `cli/`(`@fellow/cli`) 1차 MVP(`init` · `start/next/verify/status` · `hook pre-commit` · `login` · `kb`) · 다중 Git 소스 팩 캐싱

자세한 결정 사항은 [docs/adr/](docs/adr/) 문서를 참고하세요.

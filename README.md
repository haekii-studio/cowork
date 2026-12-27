# Cowork

오픈소스 셀프호스트 **AI 회사 본부 · 온톨로지 허브 · 에이전트 마켓스토어 · Remote MCP 플랫폼**입니다. *(이전 코드명: Co-op · Den)*  
누구나 `docker compose up`으로 자체 서버에 배포해 조직의 온톨로지(레이어 1), 에이전트 스킬·MCP 마켓스토어(레이어 2), Remote MCP(`/mcp`)와 웹/PWA·데스크톱 비서(레이어 3)를 운영할 수 있게 설계합니다.

> MIT 라이선스로 공개된 오픈소스 프로젝트입니다. 데스크톱 앱(Windows · macOS · Linux) 설치 파일은 [GitHub Releases](https://github.com/haekii-studio/cowork/releases)에서 내려받을 수 있습니다.

## 저장소 구조

| 경로 | 역할 | 스택 |
| --- | --- | --- |
| `client/apps/web/` | 웹 · PWA · 앱 내장 UI 클라이언트 | React 19 · Vite · `vite-plugin-pwa` · TanStack Router/Query · `@haekii-studio/ui-react` |
| `client/apps/desktop/` | 크로스플랫폼 데스크톱 앱 | Electron · `electron-updater` · `electron-builder` · 로컬 프로바이더 3종(Claude · Codex · Antigravity) |
| `client/packages/desktop-contract/` | Electron Main ↔ Renderer IPC 계약 | 순수 TypeScript · Zod v4 |
| `server/` | API · 온톨로지 · 마켓스토어 · Remote MCP | NestJS 12 · Fastify 5 · Node.js 24 · Drizzle ORM · PostgreSQL 17 (`pgvector`) |
| `deploy/` | 셀프호스팅 Docker Compose 및 배포 템플릿 | Docker Compose 2컨테이너 (`cowork-app` + `postgres`) |
| `docs/adr/` | 아키텍처 · 제품 결정 기록 | ADR 마크다운 (`0001`~`0013`) |
| `docs/guides/` | 저장소 전용 구현 가이드 | NestJS 12 + Fastify 5 기준 |
| `.agents/skills/` | 프로젝트 로컬 에이전트 스킬 (`cowork-app-builder`, `haekii-ui` 등) | Agent Skills 표준 (`SKILL.md`) |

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
# 데스크톱 앱 개발 실행
cd client && pnpm dev:desktop
```

### 셀프호스트 배포 (2컨테이너 · 원커맨드 설치)

```bash
chmod +x deploy/install.sh
./deploy/install.sh
```

접속 URL(`https://cowork.example.org`), 포트, 관리자 이메일·비밀번호만 입력하면 `SESSION_SECRET`·`COWORK_SECRET_KEY`(구 `COOP_SECRET_KEY` · `DEN_SECRET_KEY` 호환)·DB 비밀번호가 자동 생성되고 `cowork-app` + `postgres` 2컨테이너가 빌드·기동됩니다.

수동 실행이 필요할 때:

```bash
cp .env.example .env
# .env에서 POSTGRES_PASSWORD, SESSION_SECRET, COWORK_SECRET_KEY, COWORK_BOOTSTRAP_ADMIN_PASSWORD 수정 (기존 COOP_* / DEN_* 키도 계속 호환)
docker compose -f deploy/docker-compose.yml up -d --build
```

## 단계별 로드맵

1. **Phase 1 (v0.1 — 코어 허브 & Remote MCP)** *(구축 완료)*: 온톨로지 DB(YAML 시드 임포트 · `WITH RECURSIVE` 영향도) · 마켓스토어 UI(공개 피드 단방향 동기화 + Private 스킬/MCP) · Remote MCP(`/mcp`, 2중 프로젝트 격리 가드)
2. **Phase 2 (v0.2 — 개인 비서 PWA)**: 웹/PWA 1:1 개인 비서 채팅 · 장기 기억 · 스킬/외부 MCP 장착 · 쓰기 작업 승인 카드
3. **Phase 3 (v0.3 — 팀 협업 & 확장)**: 팀 채팅방(WebSocket) · `@hq` 공용 에이전트 · MCP OAuth 2.1 · 선택 외부 런타임 · Electron 데스크톱 앱

자세한 결정 사항은 [ADR-0001](docs/adr/0001-architecture-baseline.md), [ADR-0012](docs/adr/0012-desktop-app-and-local-providers.md), [ADR-0013](docs/adr/0013-cowork-rebrand.md)을 참고하세요.

# Co-op

오픈소스 셀프호스트 **AI 회사 본부 · 온톨로지 허브 · 에이전트 마켓스토어 · Remote MCP 플랫폼**입니다. *(이전 코드명: Den)*  
누구나 `docker compose up`으로 자체 서버에 배포해 조직의 온톨로지(레이어 1), 에이전트 스킬·MCP 마켓스토어(레이어 2), Remote MCP(`/mcp`)와 웹/PWA 비서(레이어 3)를 운영할 수 있게 설계합니다.

> 현재는 초기 구축 단계로 비공개(Private) 저장소에서 개발하며, 제품 형태가 갖춰지면 오픈소스(Public)로 전환할 예정입니다. 모든 커밋에 사내 민감 정보·실제 키·토큰을 남기지 않습니다.

## 저장소 구조

| 경로 | 역할 | 스택 |
| --- | --- | --- |
| `web/` | 웹 · PWA 클라이언트 | React 19 · Vite 8 · `vite-plugin-pwa` · TanStack Router/Query · `@haekii-studio/ui-react` |
| `server/` | API · 온톨로지 · 마켓스토어 · Remote MCP | NestJS 12 · Fastify 5 · Node.js 24 · Drizzle ORM · PostgreSQL 17 (`pgvector`) |
| `deploy/` | 셀프호스팅 Docker Compose 및 배포 템플릿 | Docker Compose 2컨테이너 (`den-app` + `postgres`) |
| `docs/adr/` | 아키텍처 · 제품 결정 기록 | ADR 마크다운 |
| `docs/guides/` | 저장소 전용 구현 가이드 | NestJS 12 + Fastify 5 기준 |
| `.agents/skills/` | 프로젝트 로컬 에이전트 스킬 (`haekii-ui`) | Agent Skills 표준 (`SKILL.md`) |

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

# 4. 프론트엔드 실행 (별도 터미널)
cd web && pnpm install && pnpm dev
```

### 셀프호스트 배포 (2컨테이너 · 원커맨드 설치)

```bash
chmod +x deploy/install.sh
./deploy/install.sh
```

접속 URL(`https://coop.example.org`), 포트, 관리자 이메일·비밀번호만 입력하면 `SESSION_SECRET`·`COOP_SECRET_KEY`(구 `DEN_SECRET_KEY` 호환)·DB 비밀번호가 자동 생성되고 `den-app` + `postgres` 2컨테이너가 빌드·기동됩니다.

수동 실행이 필요할 때:

```bash
cp .env.example .env
# .env에서 POSTGRES_PASSWORD, SESSION_SECRET, COOP_SECRET_KEY, COOP_BOOTSTRAP_ADMIN_PASSWORD 수정 (기존 DEN_* 키도 계속 호환)
docker compose -f deploy/docker-compose.yml up -d --build
```

## 단계별 로드맵

1. **Phase 1 (v0.1 — 코어 허브 & Remote MCP)** *(구축 완료)*: 온톨로지 DB(YAML 시드 임포트 · `WITH RECURSIVE` 영향도) · 마켓스토어 UI(공개 피드 단방향 동기화 + Private 스킬/MCP) · Remote MCP(`/mcp`, 2중 프로젝트 격리 가드)
2. **Phase 2 (v0.2 — 개인 비서 PWA)**: 웹/PWA 1:1 개인 비서 채팅 · 장기 기억 · 스킬/외부 MCP 장착 · 쓰기 작업 승인 카드
3. **Phase 3 (v0.3 — 팀 협업 & 확장)**: 팀 채팅방(WebSocket) · `@hq` 공용 에이전트 · MCP OAuth 2.1 · 선택 외부 런타임(Pi · Hermes Agent 워커 어댑터)

자세한 결정 사항은 [ADR-0001](docs/adr/0001-architecture-baseline.md)과 [ADR-0002](docs/adr/0002-phase1-core-design.md)를 참고하세요.

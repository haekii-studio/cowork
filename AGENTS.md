# Den

셀프호스트 AI 회사 본부 · 온톨로지 허브 · 에이전트 마켓스토어 · Remote MCP 플랫폼입니다.  
모든 문서, ADR, 주석은 한국어로 작성하며 계층 명칭은 **레이어 1 · 레이어 2 · 레이어 3**을 사용합니다.

<!-- managed:context:start -->
## 조직 표준 규칙 · 스킬 (`.agents/context.lock.json` 관리)

### 작업 전 필수 읽기 (가이드)

| 규칙 | 경로 | 버전 | 요약 |
| --- | --- | --- | --- |
| NestJS 12 · Fastify 5 · Drizzle 백엔드 구현 가이드 | `docs/guides/server-nestjs.md` | `v0.2.1` | OOP 바운디드 컨텍스트, EntityData<T>, TxManager 경량 CQRS, 11개 AST 경계 규칙 및 한국어 주석 규약 |
| GitHub Flow · 결정 단위 커밋 · RC 릴리스 가이드 | `docs/guides/git-and-release.md` | `v0.2.1` | 브랜치 전략, PR 머지, CI 검사, vX.Y.Z-rc.N → 정식 릴리스 태그 규약 |

### 채택 스킬 (`.agents/skills/`)

- **백엔드 엔지니어링 기준** (`.agents/skills/backend-engineering/SKILL.md`, `v0.2.1`): 모듈러 모놀리스, 경량 CQRS, API 설계, 오류 처리, 계층별 주석 규약 (Spring Boot · NestJS)
- **프론트엔드 엔지니어링 기준** (`.agents/skills/frontend-engineering/SKILL.md`, `v0.2.1`): FSD v2.1 디렉토리 구조, 파생 상태·부수 효과 경계, 계층별 주석 규약 (React · Angular)
- **에이전트 컨텍스트 규약** (`.agents/skills/agent-context/SKILL.md`, `v0.2.1`): 얇은 AGENTS.md 라우터, docs/guides/ 정적 규칙, .agents/skills/ 및 모노레포 경계 기준
- **경량 SDLC (Use-Case 3.0 · ADR · GitHub Flow)** (`.agents/skills/lean-sdlc/SKILL.md`, `v0.2.1`): CLI 없이 Use-Case 3.0 기능 명세, 불변 ADR, 결정 단위 커밋, RC/정식 릴리스를 운영하는 기준
- **이슈 관리 및 트리아지 규약** (`.agents/skills/issue-management/SKILL.md`, `v0.2.1`): GitHub·Gitea·GitLab 이슈 트래커 설정, 라벨 5역할 트리아지, 이슈 작성·분할·종료 기준
- **제품 제작 오케스트레이터 (Vibe)** (`.agents/skills/vibe/SKILL.md`, `v0.2.1`): 프로젝트 온보딩, 새 기능 풀스택 구현, 리팩토링, 릴리스 플레이북 오케스트레이터
- **Haekii UI 디자인 시스템** (`.agents/skills/haekii-ui/SKILL.md`, `v0.4.0`): @haekii-studio/ui-react v0.4.0 컴포넌트, CSS 토큰·3테마, 채팅 컴포넌트 및 내장 아이콘·아바타 기준

<!-- managed:context:end -->

## 프로젝트 문서 (Den 고유)

| 작업 대상 | 먼저 읽을 문서 |
| --- | --- |
| 전체 아키텍처 · 스택 · 로드맵 확인 | `docs/adr/0001-architecture-baseline.md`, `docs/adr/0002-phase1-core-design.md`, `docs/adr/0003-phase2-personal-assistant.md`, `docs/adr/0004-managed-context-delivery.md`, `docs/adr/0005-skill-runtime-and-cas-storage.md` |
| 기능 명세 · 설계 (Use-Case 3.0) | `docs/specs/personal-assistant/{spec,design}.md`, `docs/specs/context-delivery/{spec,design}.md`, `docs/specs/skill-runtime-cas/{spec,design}.md` |
| 이슈 생성 · 조회 · 트리아지 | `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md` |

## 모노레포 경계와 스택

- **`web/`**: React 19 + TypeScript + Vite + `vite-plugin-pwa` + **`@haekii-studio/ui-react`** (`v0.3.0`, `modern`·`retro`·`soft` 3테마). 패키지 매니저(`pnpm`)와 락파일을 `web/` 내부에 고립합니다.
- **`server/`**: Node.js 24 + TypeScript + **NestJS 12 (Fastify 5)** + **Drizzle ORM** + **PostgreSQL 17 (`pgvector`)** + `@modelcontextprotocol/sdk`(Streamable HTTP `/mcp`) + `AgentRuntimePort`(기본 구현체 Vercel AI SDK `ai` · `@ai-sdk/mcp`). 빌드·락파일을 `server/` 내부에 고립합니다.
- **`deploy/`**: `docker-compose.yml` 2컨테이너(`den-app` + `postgres`) 셀프호스팅 구성.
- **`web/`과 `server/`는 서로의 소스를 직접 import하지 않고**, HTTP API·OpenAPI·WebSocket 계약으로만 통신합니다.

## 핵심 불변 원칙

1. **오픈소스 전환 전제 청결성**: 현재 Private 저장소이지만 추후 Public 전환 예정입니다. 사내 내부 기밀, 실제 API 키·토큰·비밀번호, 개인 실명을 절대 커밋하지 않습니다.
2. **코어 직접 호출 vs 외부 Remote MCP 분리**: 플랫폼 내부 채팅 비서는 온톨로지·마켓·기억 기능을 NestJS 내부 `*Facade`로 직접 호출합니다. 외부 로컬 개발자 에이전트(Claude Code · Codex · Antigravity · Cursor · Pi · Hermes)만 `/mcp`로 연결합니다.
3. **프로젝트 격리 2중 가드**: 외부 개발자 `/mcp` 연결은 프로젝트 로컬 `.mcp.json`을 기본으로 하고, 전역 MCP만 지원하는 클라이언트를 위해 루트 마커 파일 + 서버 프로젝트 화이트리스트 검증을 함께 둡니다.
4. **Haekii UI 우선 원칙**: `web/` UI는 `@haekii-studio/ui-react`의 32종 컴포넌트, `@haekii-studio/ui/assets/{icons,empty-state,avatars}` 내장 자산, `--hkui-thm-*` / `--hkui-sys-*` / `data-hkui-*` 토큰으로 조합합니다. 외부 아이콘 라이브러리를 임의로 설치하거나 하드코딩 색·임시 CSS 패치로 덮어쓰지 않습니다.
5. **순수 `domain/` 유지**: `server/`의 각 바운디드 컨텍스트 `domain/` 계층에 NestJS 데코레이터나 Drizzle/ORM 의존을 넣지 않습니다. 스키마 변경은 버전 관리 SQL 마이그레이션으로만 수행합니다.

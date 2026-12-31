# Cowork

셀프호스트 AI 회사 본부 · 온톨로지 허브 · 에이전트 마켓스토어 · Remote MCP 플랫폼입니다. *(이전 코드명: Co-op · Den)*  
모든 문서, ADR, 주석은 한국어로 작성하며 계층 명칭은 **레이어 1 · 레이어 2 · 레이어 3**을 사용합니다.

<!-- managed:context:start -->
## 조직 표준 가이드 (`.agents/context.lock.json` 관리 · 작업 전 필수 읽기)

| 규칙 | 경로 | 버전 | 요약 |
| --- | --- | --- | --- |
| NestJS 12 · Fastify 5 · Drizzle 백엔드 구현 가이드 | `docs/guides/server-nestjs.md` | `v0.2.1` | OOP 바운디드 컨텍스트, EntityData<T>, TxManager 경량 CQRS, 11개 AST 경계 규칙 및 한국어 주석 규약 |
| GitHub Flow · 결정 단위 커밋 · RC 릴리스 가이드 | `docs/guides/git-and-release.md` | `v0.2.1` | 브랜치 전략, PR 머지, CI 검사, vX.Y.Z-rc.N → 정식 릴리스 태그 규약 |

<!-- managed:context:end -->

## 프로젝트 문서 (Cowork 고유)

| 작업 대상 | 먼저 읽을 문서 |
| --- | --- |
| 전체 아키텍처 · 스택 · 로드맵 확인 | `docs/adr/` (관련 결정기록 — 작업 전 최신 목록 직접 확인) |
| UI v2 디자인 시스템 · 화면 규약 | `docs/design/DESIGN.md` (Google Stitch V2 `9142113608756845957` 1:1 동기화) |
| 기능 명세 · 설계 (Use-Case 3.0) | `docs/specs/<feature>/{spec,design}.md` (Use-Case 3.0 기능별 명세) |
| 이슈 생성 · 조회 · 트리아지 | `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md` |

## 모노레포 경계와 스택

- **`client/`**: 멀티 플랫폼 클라이언트 `pnpm workspace` (단일 락파일 · `catalog:` 버전 고정).
  - **`client/apps/web/`**: React 19 + TypeScript + Vite + **Tailwind CSS v4** + `vite-plugin-pwa`(웹 빌드 전용) + **`@haekii-studio/ui` · `@haekii-studio/ui-react`** (단일 원본 `client/package.json` · 단일 기본 테마 `neutral` · 잉크 블랙 `#14161B` · `solid`/`flat` 기본 + `frost`/`glass` 3단계 사다리 · `@haekii-studio/ui/tailwind.css` · Bite Crew 기본 / Glyph Crew 전환 자산) + **Solar 아이콘**(`@iconify-json/solar` 빌드 추출 `@/shared/ui/icon`).
  - **`client/apps/desktop/`**: Electron 셸(`cowork://app`, `sandbox: true`, `safeStorage`, `isTrustedSender` IPC, 자동 업데이터, 로컬 프로바이더 3종 Claude · Codex · Antigravity).
  - **`client/packages/desktop-contract/`**: 순수 TS + Zod v4 IPC 계약(Node · Electron 의존성 0).
- **`server/`**: Node.js 24 + TypeScript + **NestJS 12 (Fastify 5)** + **Drizzle ORM** + **PostgreSQL 17 (`pgvector`)** + `@modelcontextprotocol/sdk`(Streamable HTTP `/mcp`) + `AgentRuntimePort`(기본 구현체 Vercel AI SDK `ai` · `@ai-sdk/mcp`). 빌드·락파일을 `server/` 내부에 고립합니다.
- **`deploy/`**: `docker-compose.yml` 2컨테이너(`cowork-app` + `postgres`) 셀프호스팅 구성. Dockerfile은 `--filter @cowork/web...`과 `ELECTRON_SKIP_BINARY_DOWNLOAD=1`로 데스크톱 바이너리를 격리합니다.
- **`client/`와 `server/`는 서로의 소스를 직접 import하지 않고**, HTTP API·OpenAPI·WebSocket 계약으로만 통신합니다.

## 핵심 불변 원칙

1. **오픈소스 청결성**: 공개(Public) 오픈소스 저장소입니다. 사내 내부 기밀, 실제 API 키·토큰·비밀번호, 개인 실명을 절대 커밋하지 않습니다.
2. **코어 직접 호출 vs 외부 Remote MCP 분리**: 플랫폼 내부 채팅 비서는 온톨로지·마켓·기억 기능을 NestJS 내부 `*Facade`로 직접 호출합니다. 외부 로컬 개발자 에이전트(Claude Code · Codex · Antigravity · Cursor · Pi · Hermes)만 `/mcp`로 연결합니다.
3. **프로젝트 격리 2중 가드 (`ADR-0023`)**: 외부 `/mcp` 연결은 무토큰 프로젝트 로컬 `.mcp.json?project=<slug>` + OAuth 2.1 브라우저 로그인을 기본으로 합니다. 전역 MCP 폴백은 비비밀 폴더 표식(`.cowork-project.json` 또는 `.agents/context.lock.json`)으로 오작동만 방지하고, 실제 접근 통제는 서버의 프로젝트 멤버·`allowedProjectIds` 권한 검증으로 강제합니다.
4. **Haekii UI 우선 원칙**: `client/apps/web/` UI는 `docs/design/DESIGN.md`(UI v2)와 `@haekii-studio/ui-react` 컴포넌트, `--hkui-thm-*` / `--hkui-sys-*` / `data-hkui-*` 토큰으로 조합합니다. 앱 아이콘은 빌드 시 추출한 Solar 아이콘(`@/shared/ui/icon`, `duotone` 활성 / `linear` 비활성)으로 통일하며 다른 외부 아이콘 라이브러리를 임의로 추가하거나 하드코딩 색·임시 CSS 패치로 덮어쓰지 않습니다.
5. **순수 `domain/` 유지**: `server/`의 각 바운디드 컨텍스트 `domain/` 계층에 NestJS 데코레이터나 Drizzle/ORM 의존을 넣지 않습니다. 스키마 변경은 버전 관리 SQL 마이그레이션으로만 수행합니다.
6. **신규 도메인 모듈의 내부 비서 도구 연동**: 새 업무 도메인 모듈을 추가할 때 내부 비서가 사용할 핵심 조회·작업 도구를 함께 연동합니다. `AssistantModule` 하위 Foundation 모듈은 `AssistantModule`이 Facade를 주입받아 연결하고, `AssistantModule` 상위 모듈은 `AssistantToolRegistry` SPI로 `onModuleInit()`에 등록합니다.

# Fellow

**The Team Context & Knowledge OS for AI Agents**

오픈소스 셀프호스트 지식베이스(레이어 1) · 표준 컨텍스트 배포(Skill · Rule · MCP, 레이어 2) · 웹 PWA & `fellow` CLI(레이어 3) 플랫폼입니다.  
모든 문서, ADR, 주석은 한국어로 작성하며 계층 명칭은 **레이어 1 · 레이어 2 · 레이어 3**을 사용합니다.

<!-- managed:context:start -->
## 조직 표준 규칙 (`.fellow/lock.json` 관리 · 작업 전 필수 읽기)

| 규칙 | 경로 | 버전 | 요약 |
| --- | --- | --- | --- |
| GitHub Flow · 결정 단위 커밋 · RC 릴리스 가이드 | `.agents/skills/git-and-release/SKILL.md` | `v0.2.1` | 브랜치 전략, PR 머지, CI 검사, vX.Y.Z-rc.N → 정식 릴리스 태그 규약 |
| NestJS 12 · Fastify 5 · Drizzle 백엔드 구현 가이드 | `.agents/skills/server-nestjs/SKILL.md` | `v0.2.1` | OOP 바운디드 컨텍스트, EntityData<T>, TxManager 경량 CQRS, 11개 AST 경계 규칙 및 한국어 주석 규약 |

<!-- managed:context:end -->

## 프로젝트 문서

| 작업 대상 | 먼저 읽을 문서 |
| --- | --- |
| 아키텍처 · 컨텍스트 배포 · CLI | `docs/adr/` (최신 [ADR-0026](docs/adr/0026-fellow-standard-context-platform-and-cli.md) · [ADR-0025](docs/adr/0025-fellow-rebrand-and-cli-harness.md)) |
| UI v2 디자인 시스템 | `docs/design/DESIGN.md` |
| 기능 명세(Use-Case 3.0) | `docs/specs/<feature>/{spec,design}.md` |
| 이슈 트래커 · 라벨 | `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md` |

## 모노레포 경로

| 경로 | 역할 |
| --- | --- |
| `server/` (`@fellow/server`) | NestJS 12 · Fastify 5 · Drizzle · PostgreSQL 17(`pgvector`) API · KB · 카탈로그 |
| `client/apps/web/` (`@fellow/web`) | React 19 · Vite · Tailwind v4 · PWA · `@haekii-studio/ui-react` |
| `client/apps/desktop/` (`@fellow/desktop`) | Electron 셸 (*ADR-0025 기준 신규 기능 투자 중단 · 선택 창구*) |
| `client/packages/desktop-contract/` | 순수 TS · Zod v4 IPC 계약 |
| `cli/` (`@fellow/cli`) | 표준 Skill·Rule·MCP 배포 및 지식베이스 CLI (Docker 빌드 제외) |
| `deploy/` | `fellow-app` + `postgres` 2컨테이너 셀프호스팅 Compose |

## 핵심 불변 원칙

1. **오픈소스 청결성**: 공개 저장소이므로 사내 기밀·실제 키/토큰·실명을 커밋하지 않습니다.
2. **패키지 경계**: `client/` · `server/` · `cli/`는 서로 소스를 직접 import하지 않고 HTTP/OpenAPI/WebSocket 계약으로만 통신합니다.
3. **하위 호환 불변 자산**: 기적용 SQL 마이그레이션(`0001`~`0032`), `_den_migrations`, `secret-box.ts` HKDF 상수, 과거 ADR(`0001`~`0025`)은 수정하지 않으며 환경변수는 `FELLOW_* > COWORK_* > COOP_* > DEN_*` 순으로 읽습니다.
4. **내부 비서 도구 연동**: 내부 비서는 NestJS `*Facade`를 직접 호출합니다. 새 업무 도메인 추가 시 `AssistantModule` 하위 모듈은 `AssistantModule`에 직접 주입, 상위 모듈은 `AssistantToolRegistry` SPI로 `onModuleInit()`에 등록합니다.
5. **UI · 백엔드 도메인 위임**: `client/apps/web/` UI는 `haekii-ui` 스킬과 `docs/design/DESIGN.md`(Solar 아이콘 `@/shared/ui/icon` 통일)를 따르고, `server/`의 `domain/` 순수성과 경계 규칙은 위 `server-nestjs` 필수 규칙과 AST 테스트를 따릅니다.

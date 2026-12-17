# ADR-0001: Den 아키텍처 기준선 및 단계별 로드맵

- 상태: 승인됨 (초기 기준선)
- 작성일: 2026-12-17
- 코드네임: `Den` *(Private 개발 후 오픈소스 공개 시 최종 브랜드명 재확인 가능)*

## 1. 제품 방향 및 배포 모델

- **오픈소스 셀프호스트 플랫폼**: 엔진(서버 · 웹/PWA UI · 마켓스토어 · 온톨로지 허브 · Remote MCP 게이트웨이)은 누구나 `docker compose up`으로 자체 서버에 배포할 수 있게 설계한다.
- **공개 vs Private 분리**: 조직의 Private 스킬, 온톨로지 데이터, 사내 MCP 연결, 사원 대화는 Git 코드나 공개 npm에 넣지 않고 **자체 호스팅한 인스턴스의 PostgreSQL DB** 안에 격리한다. 공개 오픈소스 스킬·MCP 피드는 외부 저장소에서 단방향으로 수집해 권한별로 함께 표시한다.
- **도그푸딩 및 이관 계획**: 1차 골격 완성 후 기존 비공개 정적 허브(`haekii-studio/hq`)의 레이어 1(`map/*.yaml`)과 레이어 2(`skills/`, `sources.json`) 데이터를 자체 호스팅 인스턴스 DB로 이관한다.

## 2. 확정 기술 스택

| 영역 | 확정 스택 | 핵심 결정 근거 |
| --- | --- | --- |
| **프론트 · PWA** | React 19 + Vite + TypeScript + `vite-plugin-pwa` | 코드베이스 하나로 웹과 모바일 PWA를 동시 대응한다. |
| **디자인 시스템** | **`Haekii UI`** (`@haekii-studio/ui-react` · `@haekii-studio/ui` v0.2.0) | `modern` · `retro` · `soft` 3테마, 바텀 시트·드로어·`pointer: coarse` 자동 터치 배율 내장. `.agents/skills/haekii-ui/SKILL.md` 준수. |
| **백엔드** | Node.js 24 + TypeScript + **NestJS** | `backend-engineering` 스킬의 OOP 바운디드 컨텍스트(`*Facade` 공개 계약 + 순수 `domain/` + 경량 CQRS)를 구조적으로 강제한다. |
| **DB · 검색 · 마이그레이션** | **PostgreSQL 17 + `pgvector` + Drizzle ORM** | 온톨로지(`entities`/`relations` + `WITH RECURSIVE`), 벡터 검색, 마켓스토어, 채팅, 기억을 단일 DB로 처리한다. 자동 DDL 없이 버전 관리 SQL 마이그레이션을 사용한다. |
| **외부 개발자 연동** | `@modelcontextprotocol/sdk` (Streamable HTTP `/mcp`) | 사원 PC에 별도 CLI나 로컬 `SKILL.md` 동기화 없이 Remote MCP 1줄로 온톨로지·스킬·사내 MCP 프록시에 접근한다. |
| **내부 비서 런타임** | `AgentRuntimePort` 인터페이스 ← 기본 구현체 **Vercel AI SDK** (`ai`, `@ai-sdk/mcp`, `@ai-sdk/react`) | 도메인 경계를 침범하지 않는 `infrastructure/` 어댑터로 격리한다. 프로바이더 중립 LLM 호출, `prepareStep`, `toolApproval`, 외부 MCP 클라이언트를 제공한다. 추후 Pi · Hermes Agent 같은 오픈소스 워커 어댑터를 추가할 수 있다. |
| **배포** | `docker-compose.yml` 2컨테이너 (`den-app` + `postgres`) | 초기에는 Redis·별도 그래프 DB 없이 2컨테이너로 셀프호스팅 장벽을 낮춘다. |

## 3. 레이어 1 · 2 · 3과 데이터 모델 원칙

기존 3계층 철학을 서버·DB 아키텍처로 그대로 계승한다.

- **레이어 1 (온톨로지 DB)**: 회사의 도메인 개념, 제품, 인프라, 정책, 역할, 용어, 시크릿 위치표(실물 제외)의 단일 진실.
  - 고정 ID 네임스페이스(`infra.*`, `secret.*`, `product.*`, `policy.*`, `role.*`, `glossary.*`, `hr.*`)와 상태(`verified | inferred | needs-review`)를 유지한다.
  - 핵심 테이블 축: `ontology_entities` (JSONB 속성 + 스키마 검증 + `embedding` vector), `ontology_relations` (`from_id`, `to_id`, `relation_type`), `ontology_revisions` (변경 이력 · 승인 · 롤백).
- **레이어 2 (마켓스토어 카탈로그)**: 스킬(`SKILL.md`), 승인 MCP 명세, 플러그인 번들, 공개 피드 소스.
  - 아이콘·스크린샷·소개 URL·버전 등 마켓 메타데이터를 관리하며, 공개 피드(`Public → Private` 단방향 수집)와 사내 Private 항목을 권한별로 표시한다.
- **레이어 3 (전달 출구)**:
  - **웹/PWA UI**: 마켓스토어 탐색·장착, 온톨로지 관리, 개인/팀 채팅 비서.
  - **Remote MCP (`/mcp?project=<slug>`)**: 로컬 개발자 에이전트(Claude Code · Codex · Antigravity · Cursor · Pi · Hermes) 연결 출구.
  - **표준 스킬/계약 피드** (선택/보조): `/.well-known/agent-skills/index.json` 및 계약 JSON.

## 4. 내부 에이전트 vs 외부 로컬 개발자 에이전트 연동 원칙

1. **HQ 내부 채팅 비서 → 코어는 내부 직접 호출 (MCP 불필요)**
   - 온톨로지 조회, 스킬 본문 로드, 기억 검색, 권한 확인은 MCP를 거치지 않고 NestJS 내부 `*Facade` / `*Service`를 Tool Calling으로 직접 호출한다.
   - 마켓스토어에 등록된 **외부·사내 확장 도구**(협업 툴, GitHub 등)에 연결할 때만 서버 비서가 MCP 클라이언트로 동작한다.
2. **외부 로컬 개발자 에이전트 → 단일 Remote MCP (`/mcp`)**
   - 동일한 NestJS 코어 `*Facade`를 Streamable HTTP `/mcp` 어댑터가 감싸 노출한다.
   - MCP 초기화 `instructions`로 작업 전 조직 규칙·온톨로지·스킬 조회를 안내한다.
3. **프로젝트 폴더 전용 격리 (개인 · 타사 프로젝트 오염 방지 2중 가드)**
   - **1차 방어 (프로젝트 로컬 설정 지원 도구)**: 전역 등록 금지. 조직 저장소 루트에만 `.mcp.json` 배치(`url: https://<host>/mcp?project=<slug>`).
   - **2차 방어 (전역 MCP만 지원하는 도구)**: 저장소 루트 마커 파일 + MCP `instructions` 폴더 가드 + 서버 측 등록 프로젝트 화이트리스트 검증.

## 5. 사원별 개인 비서 vs 팀 공용 에이전트 구현 원칙

사원 수만큼 프로세스·컨테이너를 상시 실행하지 않고, **DB 프로필 + 온디맨드 공용 Stateless Agent Runtime**으로 구현한다.

- **통합 스코프 모델 (`agents.scope`)**:
  - `personal`: 사원 가입 시 1:1 발급. 개인방 모든 메시지에 응답. 사원 본인 기억과 장착 스킬·본인 OAuth 토큰 사용. 타 사원·팀방에 개인 기억 절대 비노출.
  - `team`: 팀/채팅방 공용 에이전트(예: `@hq`). `@멘션`·`/명령` 시에만 응답. 방 공유 기억만 사용. 쓰기 작업은 호출한 사원 권한 위임 + 승인 카드.
  - `org` (선택): 역할 전문 공용 에이전트(예: `@hr`, `@devops`).
- **4층 컨텍스트 관리**:
  1. 고정 시스템 층 (에이전트 역할 + 핵심 정책 + 장착 스킬 이름·설명 목록만 — 점진적 공개)
  2. 동적 검색 층 (관련 온톨로지 + 해당 스코프 장기 기억 상위 N건)
  3. 대화 이력 압축 층 (최근 K턴 원문 + 이전 대화 누적 요약)
  4. 루프 중간 정리 층 (`prepareStep`에서 긴 도구 출력 축약)
- **능동 실행**: 서버 내 단일 스케줄러(Cron)와 웹훅 수신기가 필요 시 해당 에이전트 런타임을 깨워 브리핑·알림을 전송한다.

## 6. 단계별 구축 로드맵

- **Phase 1 (v0.1 — 코어 허브 & Remote MCP)**:
  - 모노레포 골격(`web/`, `server/`, `deploy/`) + PostgreSQL/Drizzle 마이그레이션
  - 온톨로지 DB CRUD + 기존 `hq` 레이어 1 YAML 임포트 + `WITH RECURSIVE` 영향도 탐색
  - 마켓스토어 카탈로그 UI(`Haekii UI`) + 공개 스킬 피드 단방향 동기화 + Private 스킬/MCP 등록
  - Remote MCP (`/mcp?project=<slug>`, 초기 Personal Access Token 인증 + 프로젝트 2중 격리 가드)
- **Phase 2 (v0.2 — 웹/PWA 개인 비서)**:
  - `AgentRuntimePort` + `Vercel AI SDK` 구현체
  - 웹/PWA 1:1 개인 비서 채팅(SSE), 개인 기억(`agent_memories`), 장착 스킬/외부 MCP 호출, 쓰기 작업 승인 카드
- **Phase 3 (v0.3 — 팀 협업 & 확장)**:
  - 팀 채팅방(WebSocket) + `@hq` 공용 에이전트
  - MCP OAuth 2.1 (PKCE + Dynamic Client Registration)
  - 선택 외부 런타임 어댑터(Pi · Hermes Agent 샌드박스 워커)
- **Post-MVP**: 로컬 PC 프로바이더를 직접 연결하는 데스크톱 앱.

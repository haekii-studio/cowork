# ADR-0002: Phase 1 (v0.1) 코어 허브 및 Remote MCP 상세 설계

- 상태: 승인됨
- 작성일: 2026-12-17
- 선행 문서: [ADR-0001](0001-architecture-baseline.md)

## 1. 백엔드 런타임 · 바운디드 컨텍스트와 의존 경계

- **런타임 · 어댑터**: Node.js 24 + **NestJS 12 (`@nestjs/platform-fastify`, Fastify 5)** + `@fastify/cookie` + `@fastify/static` + Drizzle ORM + PostgreSQL 17 (`pgvector`).

`server/src/`는 기술 기반(`shared/`)과 업무 바운디드 컨텍스트(`modules/`)로 나눈다.

- **`identity`**: 사용자, 초기 Owner 부트스트랩, 웹 HttpOnly 쿠키 세션, Personal Access Token(PAT), 프로젝트 화이트리스트(`projects`) 및 멤버 권한.
- **`ontology` (레이어 1)**: 엔티티 CRUD, 네임스페이스·스키마 검증, 시크릿 유출 차단 스캔, 관계 추출, 리비전·승인·롤백, `WITH RECURSIVE` 영향도 분석, `hq` 호환 YAML 시드 임포트.
- **`catalog` (레이어 2)**: 스킬(`SKILL.md` + `references/`), 승인 MCP 명세, 번들, 공개 피드 단방향 동기화, 스킬 거버넌스 린트.
- **`mcp` (레이어 3 어댑터)**: Streamable HTTP `/mcp`, PAT 인증, 2중 프로젝트 격리 가드, MCP 도구·리소스 위임, 감사 로그.

### 비순환 의존 방향

- `mcp` → `identity`, `ontology`, `catalog`
- `catalog` → `ontology`, `identity`
- `ontology` → 외부 컨텍스트 의존 없음 (레이어 2 역참조 결합을 위해 루트에 `ExternalImpactContributor` 확장 SPI만 노출)
- `identity` → 외부 컨텍스트 의존 없음

## 2. 데이터 모델 결정

- **PostgreSQL 17 + `pgvector` + Drizzle ORM**을 사용하며 모든 스키마 변경은 버전 관리 SQL 마이그레이션으로 수행한다.
- **`ontology_entities` 기본 키 전략**: 내부 FK·관계·리비전은 불변 `id (uuid PK)`로 묶고, 의미 식별자 `entity_key` (`product.*`, `infra.*` 등)는 `deleted_at IS NULL` 조건의 부분 유니크 인덱스로 보장한다.
- **외부 임베딩 API 키 없는 기본 검색**: `embedding vector(1536)` 컬럼은 `NULL` 허용으로 미리 두고, Phase 1 기본 검색은 PostgreSQL `pg_trgm` + 텍스트 검색으로 처리한다.

## 3. 인증 및 Remote MCP 2중 격리 가드

- **웹 UI 인증**: 이메일+비밀번호 로그인 후 HttpOnly 쿠키 세션(`den_session`) 발급. 첫 기동 시 사용자 수가 0명이면 환경변수(`DEN_BOOTSTRAP_ADMIN_*`)로 초기 Owner를 1회 생성한다.
- **외부 에이전트 `/mcp` 인증**: `Authorization: Bearer den_pat_...` PAT(SHA-256 해시 저장, 스코프 및 선택적 프로젝트 제한).
- **2중 프로젝트 격리 가드**:
  1. **1차 방어 (`.mcp.json` 프로젝트 로컬)**: `?project=<slug>`(또는 `X-Den-Project`)로 전달된 슬러그를 서버 `projects` 화이트리스트와 PAT/멤버 권한으로 검증한다.
  2. **2차 방어 (전역 연결)**: `?project` 없이 연결 시 `initialize.instructions`에 `.den-project.json` 확인 규칙을 주입하고, `tools/call`·`resources/read` 호출 시 `project`와 `marker_token`이 서버 `projects.marker_token`과 일치하지 않으면 거절한다.
- **Phase 1 MCP 도구 범위**: 읽기 도구 7종(`den_project_context`, `ontology_search`, `ontology_get`, `ontology_impact`, `catalog_search`, `catalog_get_skill`, `catalog_get_mcp_spec`)과 검토 대기 초안 제안 도구 1종(`ontology_propose_change`, `needs-review` 전용, `ontology:propose` 스코프 필요)을 제공한다.

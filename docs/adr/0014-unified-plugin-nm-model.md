# ADR-0014: 통합 플러그인 카탈로그와 에이전트 N:M 연결 모델

- **상태**: 채택됨 (Accepted)
- **일자**: 2026-12-28
- **선행 ADR**: [ADR-0007](0007-in-app-platform-and-foundation.md), [ADR-0009](0009-coop-git-first-rearchitecture.md), [ADR-0013](0013-cowork-rebrand.md)

## 1. 맥락

Cowork는 그동안 앱(`app`), 스킬(`skill`), 원격 MCP(`mcp`), 가이드(`guide`), 번들(`bundle`)을 레이어 2 카탈로그(`catalog_items`)에 서로 다른 유형으로 저장하고, UI와 API에서 인앱 설치(`app_installations`)와 에이전트 장비 장착(`assistant_equipments`)을 별도 개념으로 노출했다.

실사용 관점에서는 다음 마찰이 누적되었다.

1. **사용자 개념 분산**: 구성원은 "어떤 도구를 워크스페이스에 추가하고 어느 에이전트에게 연결할지"를 판단하면 되는데, 앱/스킬/MCP/가이드/번들 구분을 먼저 학습해야 했다.
2. **워크스페이스 설치와 에이전트 연결의 혼선**: 조직 전체에 설치된 플러그인과 특정 에이전트가 실제로 사용할 수 있는 플러그인의 N:M 관계, 그리고 에이전트별 도구 권한(`read_only` / `ask_write` / `auto_allow`)을 한곳에서 관리할 단일 원본(SSOT)이 부족했다.
3. **기존 아키텍처 경계 유지 필요**: 레이어 2(`catalog`)와 레이어 3(`assistant`) 사이의 비순환 DAG(`assistant → catalog`)와 기적용 마이그레이션(`0001..0021`), 기존 REST 경로(`/api/v1/apps/*`, `/api/v1/catalog/*`, `/api/v1/assistant/bots/:botId/equipments*`)는 깨지지 않아야 한다.

## 2. 결정

### 2.1 단일 사용자 개념 "플러그인" 및 분류 메타데이터 확장

- 내부 저장소와 레이어 2 `catalog_items.item_type` (`app` · `mcp` · `skill` · `guide` · `bundle`)은 유지하되, 사용자 대상 API(`/api/v1/plugins*`)는 이들을 단일 개념 **플러그인**으로 통합해 제공한다.
- `catalog_items`에 플러그인 탐색용 메타데이터를 추가한다.
  - `plugin_category`: `'dev' | 'collab' | 'general'` (기본 `'general'`, 기존 `skill`/`guide`/`mcp` → `'dev'`, `app` → `'collab'` 멱등 백필)
  - `is_featured`: 추천 배너 우선 노출 여부
  - `context_token_estimate`: 스킬/가이드 본문 컨텍스트 토큰 추정치 (`NULL`일 경우 `content_body` 길이 기준 동적 계산)
- `capabilities`(`'ui' | 'mcp' | 'a2ui' | 'skill'`)는 앱은 `app_manifests.capabilities`, `mcp`는 `['mcp']`, `skill`/`guide`/`bundle`은 `['skill']`로 일관되게 파생한다.

### 2.2 워크스페이스 설치와 에이전트별 N:M 연결(SSOT) 분리

- **워크스페이스 설치(1:1 상태)**: 기존 `app_installations`(`scope = 'org'`)를 모든 플러그인 유형의 조직 설치 원본으로 재사용한다. 앱이 `pending_install` 상태일 때는 설치로 간주하지 않으며, 관리자 승인(`apps.approve`) 시 기존 ADR-0009의 3중 보안 경계(최초 설치 승인 · 스코프/Origin 재승인 · 원본 끊김 무중단 경고)와 OAuth 프로비저닝을 그대로 거친다.
- **에이전트별 N:M 연결(`assistant_equipments` 확장, SSOT)**: 별도 조인 테이블을 신설하지 않고 기존 `assistant_equipments`를 단일 원본으로 확장한다.
  - `item_type` CHECK 제약을 `('skill', 'mcp', 'app', 'guide', 'bundle')`으로 확장한다.
  - `permission_mode`: `'read_only' | 'ask_write' | 'auto_allow'` (기본 `'ask_write'`) 컬럼을 추가한다.
  - `updated_at` 컬럼과 `canonical_key` 인덱스를 추가해 플러그인 기준 역방향 에이전트 연결 조회 성능을 확보한다.
  - 에이전트 연결 활성화(`enabled = true`) 시 프로필의 `disabled_equipment_keys`에 같은 `canonical_key`가 남아 있으면 함께 제거해 정합성을 유지한다.

### 2.3 비순환 컨텍스트 DAG 보존 (`assistant → catalog`)

- **`catalog` 컨텍스트 소유**: 플러그인 목록·상세 조회(`/api/v1/plugins`, `/api/v1/plugins/:slug`), 워크스페이스 설치·제거(`/api/v1/plugins/:slug/install`), 매니페스트 및 보안 3중 승인 경계.
  - `CatalogFacade`에 `resolvePluginBySlug(slug, itemType?)` 공개 계약을 추가해 타 컨텍스트가 `catalog` 내부 테이블이나 구현을 직접 참조하지 않도록 한다.
- **`assistant` 컨텍스트 소유**: 플러그인별 에이전트 N:M 연결 조회·변경(`/api/v1/plugins/:slug/agents`, `/api/v1/plugins/:slug/agents/:agentId`)과 실행 시 권한 모드 주입(`resolveEquipmentsForRun`).
  - `assistant`는 `CATALOG_FACADE_TOKEN.resolvePluginBySlug(...)`로만 플러그인을 해석해 단방향 의존(`assistant → catalog`)을 유지한다.
- **`permission_mode` 실행 반영**:
  - `read_only`: 쓰기성 원격 MCP 도구 호출을 차단·제외하고 읽기 전용 지침을 주입한다.
  - `ask_write`: 기본 안전 모드로, 쓰기성 작업 시 사전 사용자 확인/승인 카드 지침을 적용한다.
  - `auto_allow`: 에이전트가 해당 플러그인 도구를 자동 허용 모드로 실행한다.

### 2.4 하위 호환 및 마이그레이션 불변 원칙

- 기적용 마이그레이션 `server/drizzle/0001_*.sql` ~ `0021_*.sql`은 수정하지 않으며, 신규 `0022_unified_plugin_nm.sql`만 멱등하게 추가한다.
- 기존 REST 엔드포인트(`/api/v1/apps/*`, `/api/v1/catalog/*`, `/api/v1/assistant/bots/:botId/equipments*`)는 그대로 유지해 데스크톱·외부 연동·기존 화면의 하위 호환성을 보존한다.

## 3. 검토한 대안

- **별도 `plugins` · `plugin_agent_bindings` 테이블 신설**: 기존 `catalog_items`, `app_installations`, `assistant_equipments`와 이중 원본이 발생하고 동기화 드리프트 위험이 크므로 기각했다.
- **`catalog`에서 에이전트 연결 API까지 직접 처리**: `catalog → assistant` 역방향 의존이 생겨 비순환 DAG 규칙을 위반하므로 기각하고, Fastify 라우트 경로(`/api/v1/plugins/:slug/agents*`)만 공유하되 컨트롤러·서비스는 `assistant` 컨텍스트에 배치했다.
- **기존 `/api/v1/apps/*` · `/api/v1/catalog/*` 즉시 제거**: 기존 인앱 셸 및 외부 도구와의 호환성이 깨지므로 기각하고 병행 유지한다.

## 4. 후속 영향

- 데이터베이스 스키마는 `0022_unified_plugin_nm.sql`과 `server/src/shared/persistence/schema.ts`로 동기화된다.
- 프론트엔드 익스텐션/플러그인 허브는 `/api/v1/plugins*` 계약을 단일 진입점으로 사용해 워크스페이스 설치 상태와 에이전트별 N:M 연결·권한 모드를 한 화면에서 관리할 수 있다.
- 기존 11개 AST 아키텍처 경계 규칙(`server/test/architecture-boundary.spec.ts`)을 100% 그대로 만족한다.

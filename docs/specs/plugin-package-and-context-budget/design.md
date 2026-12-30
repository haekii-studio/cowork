# 단일 패키지 플러그인 모델 및 에이전트 컨텍스트 예산 구현 설계

- **관련 ADR**: [0018-plugin-package-and-agent-context-budget.md](../../adr/0018-plugin-package-and-agent-context-budget.md)
- **기능 명세**: [spec.md](spec.md)
- **아키텍처 기준**: [server-nestjs.md](../../guides/server-nestjs.md) (11개 AST 경계 규칙 · `domain/` 순수성 · `assistant → catalog` 비순환 DAG)

## 1. 데이터베이스 스키마 및 마이그레이션 (`server/drizzle/0027_plugin_packages_and_context_budget.sql`)

기적용 마이그레이션(`0001..0026`)은 수정하지 않고 신규 멱등 SQL 마이그레이션 `0027`을 추가합니다.

### 1.1 신규 테이블 3종

#### `plugin_skills` (플러그인 소속 스킬 폴더 `0..N`)

| 컬럼 | 타입 | 제약 | 설명 |
| --- | --- | --- | --- |
| `id` | `uuid` | `PK` | 내부 식별자 |
| `plugin_item_id` | `uuid` | `NOT NULL FK -> catalog_items(id) ON DELETE CASCADE` | 소속 플러그인 ID |
| `slug` | `text` | `NOT NULL` | 폴더명 (`UNIQUE(plugin_item_id, slug)`) |
| `title` | `text` | `NOT NULL` | 스킬 표시 이름 |
| `description` | `text` | `NOT NULL DEFAULT ''` | 온디맨드 매칭용 1~2줄 설명 |
| `runtime` | `text` | `NOT NULL DEFAULT 'universal' CHECK IN ('workspace','assistant','universal')` | 실행 환경 |
| `delivery_hint` | `text` | `NOT NULL DEFAULT 'skill' CHECK IN ('skill','agents_routed')` | `AGENTS.md` 라우팅 표 포함 여부 |
| `content_body` | `text` | `NOT NULL` | `SKILL.md` 본문 |
| `content_hash` | `text` | `NOT NULL` | 집계 SHA-256 |
| `description_token_estimate` | `integer` | `NOT NULL DEFAULT 0` | 선로드 설명 토큰 추정치 |
| `body_token_estimate` | `integer` | `NOT NULL DEFAULT 0` | 온디맨드 본문 토큰 추정치 |
| `sort_order` | `integer` | `NOT NULL DEFAULT 0` | 표시 정렬 순서 |
| `created_at` / `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | 감사 시각 |

- 인덱스: `uq_plugin_skills_item_slug (plugin_item_id, slug)`, `idx_plugin_skills_item_sort (plugin_item_id, sort_order, slug)`.

#### `plugin_skill_files` (스킬 하위 파일, 기존 CAS 재사용)

| 컬럼 | 타입 | 제약 | 설명 |
| --- | --- | --- | --- |
| `id` | `uuid` | `PK` | 내부 식별자 |
| `plugin_skill_id` | `uuid` | `NOT NULL FK -> plugin_skills(id) ON DELETE CASCADE` | 소속 스킬 ID |
| `rel_path` | `text` | `NOT NULL` | 스킬 폴더 내 상대 경로 (`UNIQUE(plugin_skill_id, rel_path)`) |
| `content` | `text` | `NOT NULL DEFAULT ''` | 레거시 텍스트 폴백 (신규 CAS 저장 시 빈 문자열) |
| `content_hash` | `text` | `NOT NULL` | 파일 SHA-256 |
| `blob_sha256` | `text` | `NULL` | `COWORK_BLOB_DIR` CAS 해시 키 |
| `mime_type` | `text` | `NOT NULL DEFAULT 'text/markdown; charset=utf-8'` | MIME 타입 |
| `size_bytes` | `integer` | `NOT NULL DEFAULT 0` | 바이트 크기 |
| `is_binary` | `boolean` | `NOT NULL DEFAULT false` | 바이너리 여부 |
| `executable` | `boolean` | `NOT NULL DEFAULT false` | 실행 권한(`+x`) 여부 |
| `line_count` | `integer` | `NOT NULL DEFAULT 0` | 텍스트 줄 수 |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | 갱신 시각 |

- 인덱스: `uq_plugin_skill_files_skill_path (plugin_skill_id, rel_path)`, `idx_plugin_skill_files_blob (blob_sha256) WHERE blob_sha256 IS NOT NULL`.

#### `plugin_mcp_servers` (플러그인 소속 원격 MCP `0..N` + 도구 캐시)

| 컬럼 | 타입 | 제약 | 설명 |
| --- | --- | --- | --- |
| `id` | `uuid` | `PK` | 내부 식별자 |
| `plugin_item_id` | `uuid` | `NOT NULL FK -> catalog_items(id) ON DELETE CASCADE` | 소속 플러그인 ID |
| `server_key` | `text` | `NOT NULL DEFAULT 'default'` | 플러그인 내 서버 키 (`UNIQUE(plugin_item_id, server_key)`) |
| `title` | `text` | `NOT NULL` | 서버 표시 이름 |
| `transport` | `text` | `NOT NULL DEFAULT 'http' CHECK IN ('http','sse')` | 전송 방식 |
| `mcp_url` | `text` | `NOT NULL` | 원격 MCP URL |
| `headers_json` | `jsonb` | `NOT NULL DEFAULT '{}'::jsonb` | 비민감/참조 헤더 설정 |
| `cached_tool_count` | `integer` | `NOT NULL DEFAULT 0` | 마지막 조회 도구 수 |
| `cached_tools_token_estimate` | `integer` | `NOT NULL DEFAULT 0` | 도구 이름·설명·스키마 토큰 추정치 |
| `cached_tools_json` | `jsonb` | `NOT NULL DEFAULT '[]'::jsonb` | Tool Search용 경량 메타(`name`, `description`, `tokenEstimate`) |
| `tools_synced_at` | `timestamptz` | `NULL` | 마지막 캐시 동기화 시각 |
| `created_at` / `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | 감사 시각 |

- 인덱스: `uq_plugin_mcp_servers_item_key (plugin_item_id, server_key)`.

### 1.2 멱등 백필 및 단계적 읽기 호환

1. **`bundle` 항목 백필**: `catalog_bundle_members`의 각 멤버(`deleted_at IS NULL`)를 부모 번들의 `plugin_skills` 행으로 복사(`ON CONFLICT DO NOTHING`)하고, `member.item_type = 'guide'`는 `delivery_hint = 'agents_routed'`로 지정합니다. 각 멤버의 `catalog_skill_files`를 `plugin_skill_files`로 복사합니다.
2. **단독 `app` / `skill` / `guide` 백필**: `content_body`가 비어 있지 않거나 `catalog_skill_files`가 존재하는 항목은 자기 `slug`로 1개 `plugin_skills` 행을 생성하고(`guide`는 `agents_routed`), 파일들을 `plugin_skill_files`로 복사합니다.
3. **MCP 백필**: `app_manifests.mcp_url`이 있는 `app` 또는 `spec.url`이 있는 `mcp`는 `server_key = 'default'`로 `plugin_mcp_servers` 행을 생성합니다.
4. **전환 기간 읽기 폴백**: Slice 1~3에서는 `plugin_skills` / `plugin_mcp_servers`를 우선 조회하고 행이 없을 때만 구 테이블(`catalog_bundle_members`, `catalog_skill_files`, `app_manifests.mcp_url`)을 폴백 조회합니다. 구 테이블 물리 제거는 별도 후속 정리 PR로 분리합니다.

## 2. 백엔드 도메인 · 경계 · API 설계 (`server/src/modules/`)

### 2.1 `catalog` 컨텍스트

- **Domain (`server/src/modules/catalog/domain/`)** — NestJS/Drizzle 의존 0:
  - `item/plugin-skill.ts`: `PluginSkill`, `PluginSkillFile`, `DeliveryHint` 엔티티/값 객체.
  - `item/plugin-mcp-server.ts`: `PluginMcpServer`, `CachedMcpToolSummary` 엔티티/값 객체.
  - `item/token-estimate.policy.ts`: `TokenEstimatePolicy` — 한글/CJK 문자(`~1.5자/토큰`) + ASCII/기타(`~4자/토큰`)를 분리 계산하는 결정론적 추정기.
- **Facade 계약 (`server/src/modules/catalog/catalog.facade.ts`)**:
  - `ResolvedPluginInfo` 확장:
    - `skills: Array<{ slug: string; title: string; description: string; runtime: CatalogRuntime; deliveryHint: "skill" | "agents_routed"; descriptionTokenEstimate: number; bodyTokenEstimate: number; fileCount: number }>`
    - `mcpServers: Array<{ serverKey: string; title: string; transport: "http" | "sse"; mcpUrl: string; headers: Record<string, string>; cachedToolCount: number; cachedToolsTokenEstimate: number; cachedTools: Array<{ name: string; description: string; tokenEstimate: number }>; toolsSyncedAt: string | null }>`
    - `agentConnectable: boolean` (`skills.some(s => s.runtime !== "workspace") || mcpServers.length > 0`)
  - 신규 메서드:
    - `getPluginSkillDetail(pluginSlug: string, skillSlug: string, principal: AuthPrincipal)`
    - `getPluginSkillFile(pluginSlug: string, skillSlug: string, relPath: string, principal: AuthPrincipal)`
    - `updatePluginMcpToolsCache(pluginItemId: string, serverKey: string, snapshot: { toolCount: number; toolsTokenEstimate: number; tools: CachedMcpToolSummary[]; syncedAt: Date })`
- **Application / REST API (`application/plugin/`)**:
  - `PluginDetailView` / `PluginSummaryView` 확장: `skills[]`, `mcpServers[]`, `agentConnectable`, `preloadTokenEstimate`, `skillCount`, `mcpToolCount` 추가(`bundleMembers`는 전환 기간 하위 호환 유지).
  - 신규 엔드포인트: `POST /api/v1/plugins/:slug/refresh-mcp-tools` — 관리자 권한 검증 후 소속 원격 MCP 서버의 `listTools()`를 호출해 `plugin_mcp_servers` 캐시를 즉시 갱신하고 갱신된 `mcpServers[]` 반환. (기존 `/api/v1/builder/plugins/:slug/test-mcp` 성공 시에도 동일 캐시 갱신 훅 호출)
- **Delivery (`application/delivery/`)**:
  - `ContextDeliveryService.pullContext`: `plugin_skills` 단위로 `.agents/skills/<skill-slug>/` 파일 목록을 생성합니다. `deliveryHint === 'agents_routed'`인 항목만 `agentsManagedBlock`(`AGENTS.md` 얇은 라우팅 표)에 기록합니다.
  - 기존 `.agents/context.lock.json`에 `guide.*` / `docs/guides/*` 엔트리가 남아 있으면 대응 `.agents/skills/<slug>/` 항목으로 매핑해 무중단 `checkDrift` · `pullContext`를 유지합니다.

### 2.2 `assistant` 컨텍스트 (`assistant → catalog` 단방향 DAG 엄수)

- **Domain (`server/src/modules/assistant/domain/context-budget.policy.ts`)** — 순수 TS:
  - `resolveModelContextWindow(modelId: string, discoveredLimit?: number | null): { tokens: number; source: "discovered" | "catalog" | "fallback" }` (미확인 시 `128,000` 폴백)
  - `computeDynamicBudgets(windowTokens: number)`:
    - `track1Budget = clamp(Math.round(windowTokens * 0.05), 4_000, 20_000)`
    - `track2Budget = clamp(Math.round(windowTokens * 0.12), 8_000, 32_000)`
    - `mcpToolSearchThreshold = Math.round(windowTokens * 0.10)`
  - `evaluateContextBudget(input)` → 트랙 1·2 합계, 퍼센트, 상태(`"ok" | "warning" | "overflow"` — `75%` 주의 · `100%` 초과), 그룹별 세부 내역 반환.
  - `applyOverflowProtection(params)`:
    - MCP 도구 토큰 `> W × 10%` 또는 트랙 2 `> 100%`이면 `useMcpToolSearch = true`.
    - 여전히 트랙 2 `> 100%`이면 긴 `description`부터 축약(`truncatedCount` 반환).
- **Infrastructure (`infrastructure/llm-model-discovery.client.ts`)**:
  - `DiscoveredLlmModel`에 `contextWindowTokens?: number | null` 필드 추가(Google `inputTokenLimit` 등 API 메타 수집).
- **Application / REST API**:
  - `GET /api/v1/assistant/bots/:botId/context-budget`: 선택 모델 기준 `modelLabel`, `contextWindowTokens`, `track1`, `track2`, `groups` (`instructions`, `skills`, `mcpTools`), `connectedPlugins[]` 반환.
  - `equipItem` & `PluginBindingService`: `!plugin.agentConnectable`이면 `422 EQUIPMENT_UNSUPPORTED` 예외.
  - `resolveEquipmentsForRun`:
    - 연결 플러그인의 호환 `skills[]`(`runtime !== "workspace"`) 전체를 `equippedSkills`로 전개(`pluginSlug`, `pluginTitle`, `slug`, `description`).
    - `mcpServers[]` 전개 및 `toolsSyncedAt === null` 또는 `24시간` 경과 또는 도구 시그니처 변경 시 `void this.refreshMcpCacheInBackground(...)`로 비동기(non-blocking) 캐시 보정.
    - `applyOverflowProtection` 결과에 따라 MCP를 직접 바인딩하거나 Tool Search 메타 도구(`search_plugin_tools` · `call_plugin_tool`)로 자동 전환.
- **Tool Builder (`application/chat/assistant-tool.builder.ts`)**:
  - `catalog_get_skill` 입력 스키마를 `{ pluginSlug?: string; skillSlug?: string; slug?: string; relPath?: string }`로 확장해 신규 패키지 스킬과 레거시 단일 `slug`를 모두 지원.
  - Tool Search 활성화 시 `search_plugin_tools(query)` · `call_plugin_tool(serverKey, toolName, args)` 메타 도구 2종 등록.

### 2.3 `mcp` 컨텍스트

- `mcp-server.factory.ts`: `cowork_init_project` · `cowork_pull_context` 안내 문구에서 단일 Git 원본을 `.agents/skills/`로 일원화하고, `.claude/skills/`, `.cursor/skills/`, `.codex/skills/`, `.grok/skills/` 등 참여 에이전트별 경로의 로컬 심링크/정션 연결 + `.gitignore` 제외 가이드를 범용 문구로 확장.

## 3. 프론트엔드 UI 설계 (`client/apps/web/src/`)

Stitch V2 확정 시안(`4-I2B` `node_15523527248704211528`, `4-I2B-Modal` `node_14778567986150158689`) 및 `DESIGN.md` 토큰 규약(`@haekii-studio/ui-react`, Solar 아이콘, `tabular-nums`, 유리 위 유리 중첩 금지)을 따릅니다.

| 경로 | 역할 |
| --- | --- |
| `shared/api/types.ts` | `PluginSkillSummary`, `PluginMcpServerSummary`, `AgentContextBudgetView` 타입 추가 |
| `shared/api/assistant-api.ts` | `getBotContextBudget(botId)` 추가 |
| `shared/api/plugins-api.ts` | `refreshMcpTools(slug)` 추가 |
| `features/admin/agent-context-budget-card.tsx` | 2트랙 동적 게이지 카드(`Claude Sonnet · 200K 기준` 배지, `정상`/`주의`/`초과`, 평상시 3그룹 접힘, 토글 변경 시 즉시 재계산, `Tool Search` 전환 안내) |
| `features/admin/agent-connect-plugin-modal.tsx` | 리퀴드 글래스 모달(`4-I2B-Modal`: 검색 · 옵션 칩 필터 · 다중 선택 · 권한 선택 · 화면 전용 비활성 행 · 하단 라이브 예산 미리보기 바) |
| `pages/_app/admin/agents_.$botId.tsx` | 기존 `스킬` + `외부 MCP` 2섹션 → 단일 `연결된 플러그인` 섹션으로 통합(상단에 `AgentContextBudgetCard` 배치) |
| `features/plugins/plugin-skills-explorer.tsx` | `스킬` 탭 내 `0..N` 스킬 폴더 목록 + `SKILL.md` · 하위 파일 뷰어(다른 `/plugins/$slug` 페이지 이탈 없음) |
| `pages/_app/plugins/$slug.tsx` | `구성품` 탭 제거 → `스킬` 탭에 `PluginSkillsExplorer` 연결, `agentConnectable === false`인 화면 전용 플러그인은 `연결된 에이전트` 탭 비노출 또는 안내 표시 |

## 4. 테스트 및 검증 계획

1. **도메인 단위 테스트**:
   - `server/test/context-budget.policy.spec.ts`: `128K`/`200K`/`1M` clamp 경계값, `75%`/`100%` 상태 전환, MCP `W×10%` Tool Search 자동 전환, 긴 스킬 설명 축약, 한글/ASCII 혼합 토큰 추정.
2. **백엔드 통합·회귀 테스트**:
   - `server/test/plugin-package-migration.spec.ts`: `bundle` → `plugin_skills` 백필, `guide` → `agents_routed`, 단독 `app`/`skill`/`mcp` 백필 및 멱등성.
   - `server/test/agent-multi-skill-loading.spec.ts`: 다중 스킬 플러그인 1개 장착 시 전체 `description` 전개 + `catalog_get_skill(pluginSlug, skillSlug, relPath)` 온디맨드 조회 + 24시간 stale 캐시 비동기 보정(실패 격리).
   - `server/test/screen-only-equip-guard.spec.ts`: 화면 전용 플러그인 장착 시 `422 EQUIPMENT_UNSUPPORTED`, 화면+스킬 조합은 정상 장착 및 링크 메타 전달.
   - `server/test/architecture-boundary.spec.ts`: 11개 AST 아키텍처 경계 규칙 통과.
3. **프론트엔드 검증**:
   - `client/apps/web/` `pnpm check` (typecheck · eslint · vite build · PWA).
   - Stitch `4-I2B` / `4-I2B-Modal` 대조 스모크 확인(접힘 기본, 토글 실시간 재계산, 모달 검색/필터/화면 전용 비활성/라이브 미리보기, 금지 용어 0건).

## 5. 단계적 구현 로드맵 (결정 단위 PR 5슬라이스)

| Slice | 범위 | 핵심 산출물 |
| --- | --- | --- |
| **1** | DB & `catalog` 패키지 기반 | `0027_plugin_packages_and_context_budget.sql`, `PluginSkill`/`PluginMcpServer`/`TokenEstimatePolicy`, `CatalogFacade` 확장, `refresh-mcp-tools` API, 백필 테스트 |
| **2** | `assistant` 동적 예산 & 런타임 | `ContextBudgetPolicy` 확장, `GET /bots/:botId/context-budget`, 멀티 스킬 전개, 화면 전용 `422` 차단, MCP 24h Lazy Stale 보정 & Tool Search 전환 |
| **3** | 로컬 빌더 동기화 | `ContextDeliveryService` `plugin_skills` 전환, `agents_routed` → `AGENTS.md` 라우팅 유지, 구 락 파일 호환, `.claude/.cursor/.codex/.grok/skills/` 심링크 안내 |
| **4** | 웹 에이전트 상세 UI | `4-I2B` 2트랙 게이지 + `4-I2B-Modal` 연결 모달 + `연결된 플러그인` 단일 섹션 통합 |
| **5** | 웹 플러그인 상세 UI & 정리 | `구성품` 탭 폐지 → `PluginSkillsExplorer` 멀티 스킬 폴더 뷰어, 전환 완료 검증 및 후속 구 테이블 제거 이슈 분리 |

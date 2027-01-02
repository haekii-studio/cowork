# 단일 패키지 플러그인 모델 및 에이전트 컨텍스트 예산 구현 설계

- **관련 ADR**: [0020-capability-based-skill-gating-and-hub-ux.md](../../adr/0020-capability-based-skill-gating-and-hub-ux.md), [0018-plugin-package-and-agent-context-budget.md](../../adr/0018-plugin-package-and-agent-context-budget.md)
- **기능 명세**: [spec.md](spec.md)
- **아키텍처 기준**: [server-nestjs.md](../../guides/server-nestjs.md) (11개 AST 경계 규칙 · `domain/` 순수성 · `assistant → catalog` 비순환 DAG)

## 1. 데이터베이스 스키마 및 마이그레이션

기적용 마이그레이션(`0001..0028`)은 수정하지 않고, 신규 멱등 SQL 마이그레이션을 번호순으로 추가합니다.

### 1.1 `0027_plugin_packages_and_context_budget.sql` (기적용)

정규화 테이블 3종을 유지합니다.

- `plugin_skills`: 플러그인 소속 스킬 폴더 `0..N` (`runtime` 컬럼은 하위 호환을 위해 보존)
- `plugin_skill_files`: 스킬 하위 파일 (기존 CAS `blob_sha256` 스토리지 재사용)
- `plugin_mcp_servers`: 플러그인 소속 원격 MCP `0..N` + 도구 캐시

### 1.2 `0029_skill_requires_capabilities.sql` (ADR-0020)

`plugin_skills` 테이블에 `requires_json jsonb NOT NULL DEFAULT '[]'::jsonb` 컬럼을 추가하고, 기존 행(`requires_json = '[]'::jsonb`)을 멱등 백필합니다.

| 대상 조건 | 백필 값 |
| --- | --- |
| `slug IN ('erd-to-ddd', 'lean-sdlc', 'agent-context', 'feedback', 'haekii-ui', 'haekii-ui-review')` | `'["none"]'::jsonb` |
| `slug = 'git-and-release'` | `'["git"]'::jsonb` |
| `slug = 'issue-management'` | `'["git", "bin:gh"]'::jsonb` |
| `slug = 'cloudflare-site-connect'` | `'["mcp:cloudflare"]'::jsonb` |
| `slug = 'server-nestjs'` | `'["filesystem"]'::jsonb` |
| `slug = 'haekii-repo-setup'` | `'["filesystem", "git"]'::jsonb` |
| `slug = 'vibe'` | `'["filesystem", "shell", "git"]'::jsonb` |
| 나머지 `runtime = 'workspace'` | `'["filesystem", "shell"]'::jsonb` |
| 나머지 (`assistant`, `universal`) | `'["none"]'::jsonb` |

## 2. 백엔드 도메인 · 경계 · API 설계 (`server/src/modules/`)

### 2.1 `catalog` 컨텍스트

- **Domain (`server/src/modules/catalog/domain/item/`)** — NestJS/Drizzle 의존 0:
  - `skill-eligibility.policy.ts`: `SkillEligibilityPolicy` 순수 도메인 정책 (`catalog/index.ts`에서 재수출)
    - `normalizeRequires(raw)`: 소문자 트림·중복 제거·정렬, 한글 제거, 빈 배열 → `["none"]`, 다른 토큰과 공존 시 `none` 제거
    - `parseRequiresFromFrontmatter(contentBody, fallbackRuntime, slug)`: `metadata.fellow.requires` → `metadata.cowork.requires` → `requires` → `metadata.openclaw.requires` 순서 파싱(배열·객체 지원), 미지정 시 슬러그 기본값/`fallbackRuntime` 폴백
    - `buildAgentCapabilities({ equippedMcpRefs, targetPluginMcpRefs, baseCapabilities })`: `["fellow-core", ...mcp:<slug|serverKey>]`
    - `evaluateSkillEligibility(requires, agentCaps)` → `{ eligible: boolean; missing: string[] }`
    - `evaluatePluginForAgent(skills, agentCaps)` → `{ eligibleSkillCount, totalSkillCount, eligibleSkills, ineligibleSkills }`
  - `plugin-skill.ts`: `PluginSkill`에 `readonly requires!: string[]` 추가. `create()`/`update()` 시 `SKILL.md` 프런트매터에서 `requires` 자동 파싱·정규화 저장.
- **Facade 계약 (`server/src/modules/catalog/catalog.facade.ts`)**:
  - `PluginSkillSummary`: `requires: string[]` 추가(항상 비어 있지 않은 배열).
- **Application / REST API (`application/plugin/`)**:
  - `PluginService.computePackageStats(skills, mcpServers)`:
    - `agentConnectable: skills.length > 0 || mcpServers.length > 0`
    - `preloadTokenEstimate`: 기본 코어 역량(`["fellow-core", ...자체 MCP 역량]`)을 충족하는 스킬 설명 토큰 + MCP 도구 토큰 합계
  - `PluginService.ensurePackageSkillForItem` / `ContextDeliveryService.syncPackageSkillRecord` / `AppService.syncPackageRecords` / `CatalogItemService.syncPackageRecords`: 저장·수정·publish 시 `SKILL.md` 프런트매터에서 `requires` 자동 동기화.
  - `DrizzlePluginPackageRepository`: `requires_json` 저장 및 복원(빈 배열 레거시 행은 `parseRequiresFromFrontmatter`로 보정).

### 2.2 `assistant` 컨텍스트 (`assistant → catalog` 단방향 DAG 엄수)

- **오류 코드 (`application/assistant.error-code.ts`)**:
  - `EQUIPMENT_UNSUPPORTED` 기본 메시지: `"등록된 스킬이나 원격 MCP가 없어 에이전트에 연결할 수 없습니다. 구성 요소에서 스킬이나 MCP를 추가해 보세요."` (`"화면 전용"` 문구 완전 제거)
- **연결 검증 (`PluginBindingService` & `AssistantService.equipBotItem`)**:
  - `agentConnectable = skills.length > 0 || mcpServers.length > 0` (더 이상 `runtime === "workspace"` 때문에 `422`로 막지 않음)
  - 스킬과 MCP가 모두 0개인 경우에만 `422 EQUIPMENT_UNSUPPORTED` 반환
- **API 응답 확장 (`GET /api/v1/plugins/:slug/agents`)**:
  - `PluginAgentBindingsView`: `agentConnectable: boolean`, `hasSkill: boolean`, `hasMcp: boolean` 추가
  - `PluginAgentBindingView`:
    - `agentCapabilities: string[]`
    - `eligibleSkillCount: number`
    - `totalSkillCount: number`
    - `ineligibleSkills: Array<{ slug: string; title: string; requires: string[]; missing: string[] }>`
  - 에이전트별 장착 장비 중 활성 원격 MCP(앱의 경우 설치 완료 항목만)의 `mcp:<slug>` · `mcp:<serverKey>`를 수집하고, 대상 플러그인 자체에 원격 MCP가 있으면 평가 시 함께 포함
- **런타임 & 예산 필터링 (`AssistantService.resolveEquipmentsForRun`, `getBotContextBudget`)**:
  - 1차 패스: 활성(설치된) 연결 장비의 원격 MCP 역량 수집 → `agentCaps` 구성
  - 2차 패스: `SkillEligibilityPolicy.evaluateSkillEligibility(skill.requires, agentCaps)`를 통과한 스킬만 프롬프트 선로드 및 트랙 2 예산에 합산
- **프롬프트 안내 (`ContextBudgetPolicy.buildInstructions`)**:
  - `"화면 전용 앱"` / `"(화면 전용)"` 문구를 `"인앱 화면 플러그인"` / `"(인앱 화면)"`으로 교체

### 2.3 `mcp` 컨텍스트

- `mcp-server.factory.ts`: `fellow_init_project` · `fellow_pull_context` 안내 문구에서 단일 Git 원본을 `.agents/skills/`로 일원화하고, 참여 에이전트별 심링크/정션 가이드를 제공합니다.

## 3. 프론트엔드 UI 설계 (`client/apps/web/src/`)

- `+ 추가` 단일 진입점으로 플러그인/에이전트 연결 온보딩을 통일합니다.
- `"화면 전용"` 문구를 제거하고, 스킬·MCP 0개 안내 및 `eligibleSkillCount / totalSkillCount` · `ineligibleSkills[].missing` 역량 안내를 표시합니다.
- 빌더 가이드는 3단 허브로 구성합니다.

*(참고: 프론트엔드 구현은 별도 `frontend` 담당 범위에서 진행합니다.)*

## 4. 테스트 및 검증 계획

1. **도메인 · 정책 단위 테스트**:
   - `SkillEligibilityPolicy`: `normalizeRequires` (한글 제거, 중복 제거, 정렬, 빈 배열 `["none"]`), `parseRequiresFromFrontmatter` (`metadata.fellow.requires` · `metadata.cowork.requires` · `requires` · `metadata.openclaw.requires`, 객체/배열, 폴백), `evaluateSkillEligibility`, `evaluatePluginForAgent`.
2. **마이그레이션 · 패키지 · 바인딩 · 런타임 통합 테스트**:
   - `server/test/plugin-package-migration.spec.ts`: `0029` SQL 멱등 백필 검증, `ws-only` 플러그인 `agentConnectable === true` & 코어 기준 `preloadTokenEstimate === 0`.
   - `server/test/screen-only-equip-guard.spec.ts`: 기능 0개 플러그인 `422` 문구(`"화면 전용"` 미포함), `workspace` 전용 스킬 포함 플러그인 연결 허용, 혼합 `requires` 패키지 연결·`ineligibleSkills` 사유 반환·런타임 필터링·MCP 추가 시 자동 활성화 검증.
   - `server/test/unified-plugin-nm.spec.ts`: `PluginAgentBindingsView` 확장 필드(`agentConnectable`, `hasSkill`, `hasMcp`, `agentCapabilities`, `eligibleSkillCount`, `totalSkillCount`, `ineligibleSkills`) 검증.
   - `server/test/assistant-domain.spec.ts`: `"화면 전용"` 제거된 프롬프트 문구 검증.
   - `server/test/architecture-boundary.spec.ts`: 11개 AST 아키텍처 경계 규칙 통과.
3. **전체 검사**: `server/`에서 `pnpm check` (`typecheck`, `lint`, `test`, `build`) 통과.

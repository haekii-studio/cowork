# ADR-0018: 단일 패키지 플러그인 모델과 에이전트 기본 시작 컨텍스트 예산

- **상태**: 채택됨 (Accepted)
- **일자**: 2026-12-30
- **선행 ADR**: [ADR-0005](0005-skill-runtime-and-cas-storage.md), [ADR-0007](0007-in-app-platform-and-foundation.md), [ADR-0010](0010-ui-v2-and-admin-ia.md), [ADR-0014](0014-unified-plugin-nm-model.md), [ADR-0016](0016-builder-workflow-and-knowledge-boundary.md)

## 1. 맥락

[ADR-0014](0014-unified-plugin-nm-model.md)에서 `app` · `skill` · `mcp` · `guide` · `bundle`을 사용자 대상 개념인 **플러그인**으로 통합했으나, 실제 데이터 구조와 화면에서는 여전히 다음 마찰이 발생했다.

1. **플러그인 안의 플러그인 노출**: `bundle` 유형이 `catalog_bundle_members`를 통해 개별 스킬·가이드를 하위에 묶으면서, 상세 화면에 `구성품` 탭이 생기고 항목을 클릭하면 다른 `/plugins/$slug` 페이지로 이탈하는 구조가 되었다.
2. **에이전트 멀티 스킬 온디맨드 로딩 공백**: 단일 `skill` 항목을 연결할 때는 `이름 + description` 한 줄만 프롬프트에 올라가고 `SKILL.md` 및 하위 파일이 온디맨드 로딩되지만, `bundle`을 연결할 때는 내부 스킬 목록이 펼쳐지지 않아 에이전트가 하위 스킬의 존재와 설명을 알 수 없었다.
3. **에이전트 기본 시작 컨텍스트 가시성 부재**: 에이전트에 여러 플러그인을 연결했을 때 매 턴 기본으로 소모되는 토큰(지침 · 지식 요약 · 스킬 목록 · MCP 도구)이 얼마나 되는지 확인할 수단이 없었다.

## 2. 결정 — 단일 패키지 플러그인 모델

- **플러그인 1개 = 독립 설치·연결 패키지 1개**: `bundle`과 `guide`를 사용자 노출 플러그인 유형에서 분리하지 않고 폐지(단일 패키지로 통합)한다.
- **선택형 기능 조합**: 하나의 플러그인은 아래 세 가지 옵션을 자유롭게 조합해 제공한다.
  - **인앱 화면 (`0~1`)**: 사용자가 워크스페이스에서 여는 UI (`launchUrl` 기반).
  - **스킬 (`0~N`개 폴더)**: Anthropic Agent Skills 규격을 따라 `스킬명/` 폴더 안에 `SKILL.md`와 보조 폴더(`references/`, `scripts/` 등)를 묶어 보관한다.
  - **MCP 서버 (`0~N`개)**: 원격 HTTPS/SSE 도구 서버.
- **플러그인 상세 화면 개편**: 기존 `구성품` 탭을 폐지한다. `스킬` 탭 안에서 소속 스킬 폴더 목록과 각 `SKILL.md` 및 하위 파일을 별도 `/plugins/$slug` 페이지 이탈 없이 바로 탐색하고 열람한다.

## 3. 결정 — 에이전트 연결 및 멀티 스킬 온디맨드 로딩

- **플러그인 단위 단일 연결**: 에이전트 연결은 플러그인 안의 개별 스킬이 아니라 **플러그인 전체 단위**(`assistant_equipments` + 권한 모드 `read_only` / `ask_write` / `auto_allow`)로 수행한다.
- **화면 전용 플러그인 제외**: 스킬과 MCP가 모두 없는 **화면 전용 플러그인**은 에이전트가 조작·열람할 수 없으므로 에이전트 연결 대상에서 제외한다(`+ 플러그인 연결` 모달에서 비활성 사유 표시). 화면과 스킬/MCP를 함께 제공하는 플러그인은 스킬/MCP만 선로드하고 화면 URL은 사용자 안내 링크 메타로만 전달한다.
- **멀티 스킬 온디맨드 로딩**: 플러그인 1개를 에이전트에 연결하면 소속 스킬 `0~N`개 전체를 펼쳐, 매 턴 시스템 프롬프트에는 **`스킬명 + 소속 플러그인 + description`** 요약만 선로드한다. `SKILL.md` 본문과 하위 폴더 파일은 에이전트가 필요하다고 판단할 때만 도구 호출로 온디맨드 로딩한다.

## 4. 결정 — 에이전트 기본 시작 컨텍스트 토큰 게이지 (옵션 B · 2트랙 동적 배율)

Stitch V2 시안 `4-I2B`(`node_15523527248704211528`) 및 `4-I2B-Modal`(`node_14778567986150158689`)을 기준으로 에이전트 상세 `연결` 탭 최상단에 **2트랙 동적 배율 예산 게이지**를 배치한다.

- **업계 기준 근거**:
  - **Anthropic Context Engineering**: 시스템 프롬프트는 컨텍스트 창의 `~5%` 내외로 유지하고, 대형 컨텍스트 창에서도 Context Rot(주의력 희석·비용 증가) 방지를 위해 선로드 상한(cap)을 둔다.
  - **Claude Code**: 스킬 `description` 선로드 예산은 컨텍스트 창의 `2%`(미확인 폴백 ~4,000 토큰), MCP 도구 정의는 `10%`(`ENABLE_TOOL_SEARCH=auto`)를 넘으면 온디맨드 검색(Tool Search) 모드로 자동 전환한다.
- **2트랙 동적 배율 공식** (`W` = 선택 모델의 컨텍스트 창 토큰 수, 미확인 시 폴백 `W = 128,000`):
  - **트랙 1 — 상시 지침 & 지식**: `clamp(W × 5%, 4,000, 20,000)` 토큰 (응답 지침 · 고정 `지식베이스` 요약(레이어 1 `pinned`) · 장기 기억 요약).
  - **트랙 2 — 플러그인 선로드 (스킬 · MCP)**: `clamp(W × 12%, 8,000, 32,000)` 토큰 (스킬 목록 `2%` + MCP 도구 `10%` 합산 기준). 스킬 `SKILL.md` 본문은 온디맨드 로딩이므로 포함하지 않는다.

| 모델 컨텍스트 창 (`W`) | 트랙 1 (상시 지침 & 지식) | 트랙 2 (플러그인 선로드) | 비고 |
| --- | ---: | ---: | --- |
| `128K` (미확인 폴백) | `6,400` 토큰 | `15,360` 토큰 | 기본 배율 적용 |
| `200K` (예: Claude Sonnet/Opus) | `10,000` 토큰 | `24,000` 토큰 | 기본 배율 적용 |
| `1M` (예: Gemini / 1M 창) | `20,000` 토큰 | `32,000` 토큰 | Context Rot 방지 상한 적용 |

- **예산 구간과 자동 보호 정책**:
  - `정상` (`< 75%`): 기본 중립/그린 톤 유지.
  - `주의` (`75% ~ 100%`): 앰버 `주의` 배지 노출 및 플러그인 정리 안내.
  - `초과` (`> 100%`): 우선순위가 낮거나 긴 스킬 `description`부터 자동 축약한다.
  - **MCP Tool Search 자동 전환**: MCP 도구 정의가 단독으로 `W × 10%`를 넘거나 트랙 2가 `100%`를 초과하면 MCP 도구를 온디맨드 검색(Tool Search) 모드로 자동 전환한다.
- **MCP 도구 토큰 추정치 갱신 주기 (이벤트 기반 + Lazy Stale 자동 보정)**:
  - 별도 주기 크론은 두지 않는다.
  - 플러그인 등록·수정·연결 테스트(`/api/v1/builder/plugins/:slug/test-mcp`) 시 `listTools()` 결과를 즉시 집계해 캐시한다.
  - 관리자는 플러그인 상세/연결 화면에서 수동 새로고침(`POST /api/v1/plugins/:slug/refresh-mcp-tools`)을 호출할 수 있다.
  - 에이전트 런타임이 원격 MCP와 통신할 때 캐시가 비어 있거나 24시간 이상 경과했거나 도구 구성이 변경되었으면 비동기(non-blocking)로 자동 보정한다.
- **UI 표시 및 연결 모달 연동**: 게이지 헤더 옆에 현재 적용 기준(예: `Claude Sonnet · 200K 기준`)을 함께 표기해 모델 변경 시 예산이 달라지는 이유를 즉시 알린다. 평상시에는 각 그룹(`지침 & 지식` · `스킬 목록` · `MCP 도구`) 세부 내역을 접어 컴팩트하게 유지한다. `+ 플러그인 연결` 모달에서는 체크박스 선택에 따라 예상 합계·증가분(`+N 토큰`)·주의 상태를 실시간 미리보기로 제공한다.

## 5. 결정 — 로컬 빌더 동기화 (`.agents/skills/` 단일 원본 + 심링크)

- **단일 Git 원본**: 로컬 프로젝트 저장소에서 Git으로 추적하는 원본 경로를 `.agents/skills/<skill-slug>/` 하나로 일원화한다. 기존 `haekii-dev`의 `guide.server-nestjs`, `guide.git-and-release` 2건도 `.agents/skills/` 규격으로 전환한다.
- **`AGENTS.md` 라우팅 표 유지 및 락 파일 호환**: 저장소 루트 `AGENTS.md`의 얇은 라우팅 표(작업 전 필수 읽기 안내)는 유지하고, 기존 `.agents/context.lock.json` 항목이 무중단으로 이행되도록 호환 경로를 둔다.
- **멀티 에이전트 심링크 가이드 확장**: `.agents/skills/`를 직접 읽지 않는 로컬 도구를 위해 `.claude/skills/`, `.cursor/skills/`, `.codex/skills/`, `.grok/skills/` 등 참여 에이전트별 경로를 로컬 심링크/정션으로 연결하고 `.gitignore`로 제외하는 범용 안내를 `cowork_init_project` · `cowork_pull_context` 응답에 확장한다.

## 6. 데이터 모델 · 단계적 전환 및 검토한 대안

- **마이그레이션 불변 원칙**: 기적용 마이그레이션(`0001..0026`)은 수정하지 않는다. 후속 마이그레이션(`0027_plugin_packages_and_context_budget.sql`)에서 아래 정규화 테이블을 도입한다.
  - `plugin_skills`: 플러그인 소속 스킬 메타(`slug`, `title`, `description`, `runtime`, `delivery_hint`, `content_body`, `description_token_estimate`, `body_token_estimate`).
  - `plugin_skill_files`: 스킬별 하위 파일 메타(기존 CAS `blob_sha256` 스토리지 재사용).
  - `plugin_mcp_servers`: 플러그인 소속 원격 MCP 서버 설정 및 `cached_tool_count` · `cached_tools_token_estimate` · `cached_tools_json` · `tools_synced_at` 캐시(이벤트 기반 + 24시간 Lazy Stale 비동기 보정).
- **단계적 전환**: 전환 기간 동안 기존 `catalog_bundle_members` 읽기 호환을 유지해 기존 `bundle` 및 `guide` 항목이 중단 없이 동작하도록 하고, 마이그레이션 완료 후 UI의 `구성품` 탭 및 구 경로를 정리한다.
- **검토한 대안**:
  - **`catalog_bundle_members` 영구 유지 + UI만 숨김**: 에이전트 멀티 스킬 펼침, CAS 경로 일관성, 개별 플러그인 권한 경계가 매번 예외 분기를 만들어야 하므로 기각했다.
  - **단일 JSONB 컬럼에 모든 스킬 본문 병합**: 다중 폴더·바이너리 파일·실행권한 보존과 버전별 diff·중복 제거(CAS)가 어려워지므로 기각했다.

## 7. 후속 구현 범위

상세 요구사항과 구현 설계는 아래 문서를 따른다.

- 기능 명세 (Use-Case 3.0): [`docs/specs/plugin-package-and-context-budget/spec.md`](../specs/plugin-package-and-context-budget/spec.md)
- 구현 설계: [`docs/specs/plugin-package-and-context-budget/design.md`](../specs/plugin-package-and-context-budget/design.md)
- 기준 시안: Stitch V2 프로젝트 `9142113608756845957` (`4-I2B` · `4-I2B-Modal`)

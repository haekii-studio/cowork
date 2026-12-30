# ADR-0020: 역량 기반 스킬 게이팅(`requires`), 연결/자격 분리, 가이드 허브 UX

- **상태**: 채택됨 (Accepted)
- **일자**: 2026-12-30
- **선행 ADR**: [ADR-0005](0005-skill-runtime-and-cas-storage.md), [ADR-0014](0014-unified-plugin-nm-model.md), [ADR-0016](0016-builder-workflow-and-knowledge-boundary.md), [ADR-0018](0018-plugin-package-and-agent-context-budget.md)

## 1. 맥락

[ADR-0005](0005-skill-runtime-and-cas-storage.md)와 [ADR-0018](0018-plugin-package-and-agent-context-budget.md)은 스킬 실행 환경을 `runtime` 3분류(`workspace` | `assistant` | `universal`)로 나누고, `workspace` 스킬만 가진 플러그인이나 스킬·MCP가 없는 플러그인을 `"화면 전용 플러그인"`으로 묶어 에이전트 연결 자체를 `422 EQUIPMENT_UNSUPPORTED`로 차단했다.

실제 운영에서는 다음 문제가 드러났다.

1. **거친 `runtime` 3분류와 연결 차단**: 하나의 플러그인 안에 순수 지식 스킬(`erd-to-ddd`, `haekii-ui`), Git/CLI가 필요한 스킬(`issue-management`), 원격 MCP가 필요한 스킬(`cloudflare-site-connect`)이 함께 들어 있다. `runtime === "workspace"`라는 이유만으로 플러그인 연결 자체를 막거나 스킬을 일괄 숨기면, 에이전트가 실제로 사용할 수 있는 지식 스킬까지 차단되고 추후 MCP를 붙였을 때 자동 활성화할 수도 없다.
2. **오해를 부르는 `"화면 전용"` 용어**: 사용자와 빌더 입장에서 `"화면 전용 플러그인은 에이전트에 연결할 수 없습니다"`는 원인이 "인앱 UI가 있어서"인 것처럼 들린다. 실제로는 **등록된 스킬이나 원격 MCP가 0개**일 때 연결할 기능이 없을 뿐이다.
3. **연결 온보딩과 빌더 가이드 탐색 마찰**: 플러그인 상세에서 에이전트를 연결할 때 `+ 추가` 진입이 직관적이지 않았고, 빌더 문서도 단일 긴 페이지 대신 목적별로 나뉜 3단 가이드 허브로 정리할 필요가 있다.

## 2. 결정

### 2.1 역량 기반 스킬 게이팅 (`requires` 영문 토큰)

스킬별 실행 자격은 정적인 `runtime` 3분류 대신 표준화된 **영문 소문자 역량 토큰 배열(`requires`)**로 선언한다.

| 토큰 | 의미 |
| --- | --- |
| `none` | 별도 도구 없이 프롬프트·지식만으로 실행 가능 (기본값) |
| `filesystem` | 로컬 파일 읽기·쓰기 역량 필요 |
| `shell` | 로컬 셸·명령 실행 역량 필요 |
| `git` | Git 저장소 조작 역량 필요 |
| `browser` | 브라우저 자동화·제어 역량 필요 |
| `bin:<cli>` | 특정 로컬 CLI 실행 파일 필요 (예: `bin:gh`) |
| `mcp:<key>` | 특정 원격/로컬 MCP 서버 연결 필요 (예: `mcp:cloudflare`) |
| `env:<VAR>` | 특정 환경변수 설정 필요 (소문자 정규화 저장, 예: `env:github_token`) |

- **정규화 규칙(`SkillEligibilityPolicy.normalizeRequires`)**: 소문자 변환·공백 제거·중복 제거·정렬을 수행하며, 한글 등 비영문 토큰은 제거한다. 유효 토큰이 비어 있으면 `["none"]`을 반환한다. `none`과 다른 토큰이 함께 있으면 `none`을 제거한다.
- **프런트매터 파싱 우선순위(`parseRequiresFromFrontmatter`)**: `metadata.cowork.requires` → 최상위 `requires` → `metadata.openclaw.requires` 순서로 읽는다. 배열 형식과 객체 형식(`bins`, `env`, `mcp`, `capabilities`)을 모두 지원한다. 프런트매터에 `requires`가 전혀 없을 때만 알려진 스킬 슬러그 기본값과 `fallbackRuntime`(`workspace` → `["filesystem", "shell"]`, 그 외 `["none"]`)으로 폴백한다.
- **기존 `runtime` 컬럼 보존**: `0001..0028` 마이그레이션과 하위 API 호환을 위해 `plugin_skills.runtime` 컬럼은 삭제하지 않고 유지한다.

### 2.2 플러그인 연결과 스킬 실행 자격의 분리

- **연결 가능 조건 단순화**: `agentConnectable = skills.length > 0 || mcpServers.length > 0`. 더 이상 `runtime === "workspace"` 때문에 플러그인 연결을 `422`로 차단하지 않는다.
- **0개 기능일 때만 거부**: 등록된 스킬과 원격 MCP가 모두 0개인 경우에만 `422 EQUIPMENT_UNSUPPORTED`를 반환한다.
- **런타임 · 예산 자격 필터링**:
  - 에이전트 보유 역량은 `["cowork-core", ...장착된 원격 MCP의 "mcp:<slug>" / "mcp:<serverKey>"]`로 산출한다. 대상 플러그인 자체에 원격 MCP가 있으면 평가 시 함께 포함한다.
  - `SkillEligibilityPolicy.evaluateSkillEligibility(skill.requires, agentCaps)`를 통과한 스킬만 시스템 프롬프트 선로드 및 트랙 2 컨텍스트 토큰 예산에 합산한다.
  - 미충족 스킬은 연결을 끊지 않고 `ineligibleSkills`에 부족한 역량(`missing`)과 함께 노출한다. 이후 에이전트에 필요한 `mcp:<key>` 플러그인을 연결하거나 실행 환경 역량이 충족되면 별도 재연결 없이 자동 활성화된다.

### 2.3 `"화면 전용"` 용어 폐지

- 서버 오류 메시지와 에이전트 프롬프트 안내에서 `"화면 전용 플러그인"` 및 `"화면 전용"` 표현을 폐지한다.
- 연결 불가(`422 EQUIPMENT_UNSUPPORTED`) 메시지는 다음 문구로 통일한다:
  > `"등록된 스킬이나 원격 MCP가 없어 에이전트에 연결할 수 없습니다. 구성 요소에서 스킬이나 MCP를 추가해 보세요."`
- UI가 포함된 플러그인의 프롬프트 안내는 `"인앱 화면 플러그인"`으로 사실에 맞게 표현한다.

### 2.4 `+ 추가` 연결 온보딩 및 3단 빌더 가이드 허브

- 플러그인 상세와 에이전트 연결 화면은 **`+ 추가`** 단일 진입점으로 연결 대상을 고르고, 플러그인 단위 연결 상태와 스킬별 충족/미충족(`eligibleSkillCount / totalSkillCount` 및 `missing`)을 투명하게 안내한다.
- 빌더 가이드는 **3단 허브**(시작/로컬 연결 · 플러그인 제작/배포 · 스킬 `requires` 규격 및 레퍼런스)로 구성해 초보 빌더가 필요한 단계에 바로 도달할 수 있도록 한다.

## 3. 데이터 마이그레이션 (`0029_skill_requires_capabilities.sql`)

기적용 마이그레이션(`0001..0028`)은 수정하지 않고 신규 멱등 마이그레이션을 추가한다.

- `plugin_skills.requires_json jsonb NOT NULL DEFAULT '[]'::jsonb` 컬럼 추가
- 기존 행 중 `requires_json = '[]'::jsonb`인 대상에 멱등 백필:
  - `erd-to-ddd`, `lean-sdlc`, `agent-context`, `feedback`, `haekii-ui`, `haekii-ui-review` → `["none"]`
  - `git-and-release` → `["git"]`
  - `issue-management` → `["git", "bin:gh"]`
  - `cloudflare-site-connect` → `["mcp:cloudflare"]`
  - `server-nestjs` → `["filesystem"]`
  - `haekii-repo-setup` → `["filesystem", "git"]`
  - `vibe` → `["filesystem", "shell", "git"]`
  - 나머지 `runtime = 'workspace'` → `["filesystem", "shell"]`
  - 나머지(`assistant`, `universal`) → `["none"]`

## 4. API 확장 (하위 호환)

- `PluginSkillSummary`: `requires: string[]` 추가(항상 비어 있지 않은 배열)
- `PluginAgentBindingsView` (`GET /api/v1/plugins/:slug/agents`): `agentConnectable`, `hasSkill`, `hasMcp` 추가
- `PluginAgentBindingView`: `agentCapabilities`, `eligibleSkillCount`, `totalSkillCount`, `ineligibleSkills: Array<{ slug, title, requires, missing }>` 추가

## 5. 검토한 대안

- **`runtime` 컬럼을 `requires`로 즉시 대체·삭제**: 기적용 스키마 및 구 클라이언트와의 호환성이 깨지므로 기각. `runtime`을 유지한 채 `requires_json`을 단일 자격 판정 원본으로 사용한다.
- **미충족 스킬이 하나라도 있으면 플러그인 연결 차단**: 혼합 패키지의 정상 지식 스킬까지 사용할 수 없게 되며, 추후 MCP 추가 시 자동 활성화 흐름이 끊기므로 기각.
- **프론트엔드에서만 `missing` 계산**: 런타임 선로드·토큰 예산·API 일관성이 어긋나므로 순수 도메인 정책(`SkillEligibilityPolicy`)을 서버 단일 진실 원본으로 둔다.

## 6. 후속 영향

- `ADR-0001`~`ADR-0019`은 불변 원칙에 따라 수정하지 않는다.
- `docs/specs/plugin-package-and-context-budget/{spec,design}.md`를 본 ADR 기준으로 갱신한다.
- 추후 로컬 데스크톱/CLI 실행 런타임이 연결되면 `agentCapabilities`에 `filesystem`, `shell`, `git`, `browser`, `bin:*`, `env:*`를 동적으로 공급해 동일 정책으로 즉시 확장한다.

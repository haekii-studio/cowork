# ADR-0026: Fellow 표준 컨텍스트 플랫폼 통합, XState 제외 및 도구별 네이티브 배치 CLI 전환

- **상태**: 채택됨 (Accepted)
- **일자**: 2027-01-02
- **선행 · 대체 ADR**:
  - [ADR-0016](0016-builder-workflow-and-knowledge-boundary.md) (일부 보완: Git 동기화 전용 정책 → Git 원천 보호 + 로컬 원천 직접 발행·롤백 병행)
  - [ADR-0023](0023-non-secret-project-marker-and-authz-hardening.md) (계승: 프로젝트 멤버·권한 검증 원칙)
  - [ADR-0024](0024-knowledge-base-tbox-and-proposals.md) (계승: 동적 TBox 및 비파괴 승인 큐)
  - [ADR-0025](0025-fellow-rebrand-and-cli-harness.md) (2.1절 리브랜딩·불변 자산·하위 호환 계승, 2.2~2.4절 XState·독자 팩 하네스 범위 대체)

## 1. 배경

- [ADR-0025](0025-fellow-rebrand-and-cli-harness.md)에서 제안한 XState v5 상태 머신과 독자 팩 규격(`flow.yml`, `pack.yml`)은 에이전트 생태계의 표준 파일 포맷(`SKILL.md`, 마크다운 규칙 `.md`, `AGENTS.md`, `.mcp.json`)과 괴리를 만들고 초기 도입·유지 부담을 키운다.
- 업계 실증(Vercel · ETH Zurich · Stripe · OpenAI/Martin Fowler)에 따르면 온디맨드 스킬은 높은 미호출률을 보이고 장황한 자연어 지침은 컨텍스트를 오염시킨다. 이를 해결하는 현실적인 조합은 독자 규격 발명이 아니라 **표준 파일 유지 + 초압축 `AGENTS.md` 인덱스 + 결정론적 배포·드리프트 검증**이다.
- 네이버 D2(*사람과 AI Agent를 위한 통합 Context Provider 구축*)와 `localskills.sh` 패턴 검토 결과, 수동 위키·복붙 파일은 자산이 늘수록 드리프트로 실패한다. **사람(PWA WebApp)과 AI 도구(CLI)가 하나의 서버 원본(Single Source of Truth)을 함께 쓰는 구조**가 핵심이며, 이미 구축된 Fellow 서버의 `catalog` · `ontology` · `identity` 기반과 정확히 맞물린다.
- 이에 따라 CLI를 별도 제품(`agent-context-provider`)으로 분리하지 않고, **Fellow를 PWA WebApp + `fellow` CLI 단일 제품으로 통합**하되 XState 및 독자 규격을 제외하고 표준 포맷 중심 아키텍처로 재정렬한다.

## 2. 결정

### 2.1 단일 제품 통합 및 XState · 독자 규격 제외

- **단일 제품 통합**: Fellow는 **Fellow Server(단일 원본)** · **Fellow PWA WebApp(사람 창구)** · **`fellow` CLI(개발자·로컬 도구·CI 창구)**로 구성된 단일 오픈소스 플랫폼으로 유지한다.
- **XState 및 독자 규격 제거**: 현재 단계에서 XState 상태 머신 워크플로우와 독자 선언 규격(`flow.yml`, `pack.yml`, `packs/`, XState `pre-commit` 게이트)을 전면 제외하고 `cli/`에서 관련 코드·의존성을 제거한다.
- **표준 포맷 준수**: 새로운 지침 문법을 만들지 않고 기존 표준 포맷을 그대로 사용한다.
  - **Skill**: 표준 `SKILL.md` 패키지 (`SKILL.md` + `references/` · `scripts/` · `assets/`)
  - **Rule**: 코딩·운영 기준 마크다운(`.md`, 저장소 DB `guide` 타입과 하위 호환)
  - **인덱스 · MCP 설정**: `AGENTS.md` 관리 섹션, 표준 `.mcp.json` 등 도구 네이티브 설정 파일

### 2.2 Fellow Server 단일 배포 원본(SSOT) 및 Git 공존 정책

- **자산 분류**: `catalog`는 **Skill** · **Rule(`guide`)** · **MCP 서버**를 명확히 분리해 관리하며, 모든 항목에 **SemVer 버전 · SHA-256 해시 · 버전 이력 · 롤백 · 프로젝트/폴더 단위 접근 권한**을 제공한다.
- **편집 원본(Origin) 경계**:
  - **Git 연결 자산** (GitHub · GitLab · Gitea 연결 또는 공개 Git 소스): **Git 저장소가 편집 원본**이며, Fellow Server는 웹훅/동기화로 스냅샷을 받아 승인·배포하는 미러 레지스트리 역할을 수행한다. 웹 UI·CLI의 직접 덮어쓰기를 차단해 원본 충돌을 방지한다.
  - **Fellow 직접 등록 자산** (PWA WebApp 에디터 또는 `fellow publish`로 등록): **Fellow Server DB가 직접 원본**이며, 직접 수정·새 버전 발행·원클릭 롤백(및 선택적 Git 역동기화)을 허용한다.
  - **소비자 단일 경로**: 출처와 무관하게 팀원과 로컬 도구는 **Fellow Server 한 곳만 바라보고** `fellow install` / `fellow pull`로 동기화한다.

### 2.3 `fellow` CLI 계약 (`cli/`)

- **유지할 기존 기반**: 이미 검증된 OAuth 2.1 PKCE + PAT 인증, OS 키체인(Windows DPAPI · macOS Keychain · Linux `secret-tool`), 멀티 서버 프로필(`~/.fellow/profiles.json`), 지식베이스 HTTP 클라이언트(`kb.ts`)를 그대로 계승한다.
- **셀프호스트 서버 주소 처리**:
  - 최초 `fellow login --url <serverUrl> --profile <name>` 시 서버 주소를 `~/.fellow/profiles.json`에 저장하고 토큰은 OS 키체인에 보관한다.
  - 프로젝트의 `.fellow/lock.json`에 비비밀 메타데이터로 `serverUrl`을 기록해, 새 팀원이 `git clone` 후 `fellow login`만 실행해도 서버 주소를 외우지 않고 해당 프로젝트 서버로 바로 로그인할 수 있게 한다.
- **핵심 명령어**:
  - `fellow login` / `logout` / `whoami` / `profile`: 조직·프로젝트 프로필 연결 및 전환
  - `fellow install` / `pull` / `pull --frozen`: 서버 `catalog`에서 승인된 Skill · Rule · MCP를 `~/.fellow/cache/`(SHA-256 캐시)로 받아 도구별 네이티브 경로에 자동 배치한다. `pull --frozen`은 로컬 파일 해시와 `.fellow/lock.json`의 드리프트를 검사해 CI에서 결정론적으로 차단한다.
  - `fellow publish` / `propose`: 권한자의 로컬 원천 자산 직접 발행(`publish`) 및 일반 개발자·Git 원천 자산의 승인 큐 역기여(`propose`).
  - `fellow kb pinned` / `search` / `get` / `propose`: 팀 지식베이스(`ontology`) 조회·검색·변경 제안.
- **도구별 네이티브 자동 배치 어댑터**:
  - 단일 원본(`.agents/skills/<slug>/` 또는 `~/.fellow/cache/`)에서 참여 에이전트 도구 경로로 심링크(Windows 정션 포함)·복사·관리 섹션·MCP JSON 병합을 자동 수행한다.
  - 기본 지원 대상: **Antigravity**(`.agents/`), **Claude Code**(`.claude/`, `.mcp.json`), **Cursor**(`.cursor/skills/`, `.cursor/rules/*.mdc`, `.cursor/mcp.json`), **Codex**(`.codex/skills/`, `AGENTS.md` 초압축 관리 섹션).
- **에이전트·CI 친화 계약**:
  - 모든 명령은 `-o json` 구조화 출력을 지원한다.
  - 실패 시 닫힌 에러 코드 집합(`E_AUTH_REQUIRED`, `E_INTERACTION_REQUIRED`, `E_DRIFT_DETECTED`, `E_PERMISSION_DENIED`, `E_GIT_SOURCE_PROTECTED`, `E_NOT_FOUND`, `E_VALIDATION_FAILED`)과 복구 힌트를 반환한다.

### 2.4 Fellow Server REST API 보강 및 Remote MCP(`/mcp`) 정리

- **Context-Sync REST API 노출**: 기존 `ContextDeliveryService` 내부 구현(`pullContext`, `checkDrift`, `recommendContext`, `freezeContext`)을 `/api/v1/catalog/projects/:slug/{pull,drift,recommend,freeze}` REST 엔드포인트로 노출한다.
- **발행 · 롤백 · 별칭 · 권한 보강**:
  - 로컬 원천 항목(`origin === "local"`)에 한해 `POST /api/v1/catalog/items` 및 `POST /api/v1/catalog/items/:itemType/:slug/revisions` 직접 발행을 재개방한다(Git 연결 항목은 기존 `PLUGIN_SOURCE_GIT_ONLY` 보호 유지).
  - 특정 스냅샷으로 되돌리는 `POST /api/v1/catalog/items/:itemType/:slug/revisions/:revisionNo/rollback`을 추가한다.
  - DB 호환을 위해 내부 `"guide"` 타입을 유지하되, API·CLI에서 `"rule"` 별칭을 허용하고 `items` 탐색에 프로젝트 단위 접근 권한 필터를 적용한다.
- **Remote MCP(`/mcp`) 단계적 제거**: 개발자·로컬 에이전트 통신을 `fellow` CLI(REST API)로 단일화함에 따라, `/mcp` 엔드포인트에 대한 신규 투자를 중단하고 후속 정리 단계에서 제거한다(플랫폼 내부 비서가 외부 MCP 도구를 호출하는 클라이언트 기능은 별개이므로 유지).

### 2.5 PWA WebApp 에디터 및 관리 경험

- **메타 폼 + 본문 분할 편집기**: `name`, `description`(발동 조건), `tags`, `프로젝트 권한`을 구조화 폼으로 입력해 frontmatter 오류를 방지하고, 본문은 마크다운 코드+미리보기(개발자)와 Tiptap 리치 편집(비개발자) 전환 및 실시간 토큰 수 배지를 제공한다.
- **패키지 파일 트리 & 사전 검증**: 좌측 파일 트리에서 `SKILL.md`와 `references/*`, `assets/*`를 전환 편집·드래그앤드롭 첨부하고, 저장 전 시크릿 패턴·길이 과다를 경고한다.
- **버전 Diff · 롤백 · AI 도우미**: 버전 간 라인 Diff 비교와 원클릭 롤백, 내장 비서 기반 초안 다듬기를 제공한다. Git 연결 항목은 읽기 전용 + 원본 저장소 링크 + 즉시 재동기화로 표시한다.

## 3. 검토한 대안

- **`agent-context-provider` 독립 저장소 분리**: 카탈로그·권한·승인 큐·지식베이스가 Fellow 서버에 있는데 CLI만 별도 제품으로 분리하면 인증·배포·관리 체계가 이원화되므로 기각한다.
- **XState 상태 머신 + 독자 `flow.yml` 유지**: 표준 `SKILL.md` 생태계와 단절되고 작성·학습 비용이 높으며, 실제 현업의 핵심 병목은 "단일 원본 부재·도구별 수동 복붙·드리프트"이므로 현재 범위에서 제외한다.
- **OpenMetadata 등 대형 메타데이터 플랫폼 도입**: Java + DB + OpenSearch 스택이 셀프호스트 경량 플랫폼 목표에 과중하므로 기존 Fellow Postgres 17 기반을 유지한다.
- **Remote MCP(`/mcp`)를 주 개발자 채널로 유지**: 대량 도구 스키마의 초기 컨텍스트 소모와 도구별 MCP 설정 편차가 크므로, `fellow` CLI(REST API + 네이티브 파일 배치)로 단일화하고 `/mcp`는 단계적으로 제거한다.

## 4. 후속 실행 단계

- **불변 자산 유지**: 기존 `ADR-0001`~`ADR-0025`, 기적용 SQL 마이그레이션(`0001`~`0032`), `_den_migrations`, `secret-box.ts` HKDF 상수, `FELLOW_* > COWORK_* > COOP_* > DEN_*` 폴백은 그대로 유지한다.
- **Phase 1 (Server API)**: `ContextDeliveryController`에 `pull`/`drift`/`recommend`/`freeze` REST 노출, 로컬 원천 `publish` 재개방, `rollback` API, `guide`↔`rule` 별칭 및 프로젝트 권한 필터 보강.
- **Phase 2 (`fellow` CLI 리팩터링)**: `xstate`·독자 팩 코드 제거, `install`/`pull --frozen`/`publish`/`propose` 구현, 도구별 네이티브 배치 어댑터(Antigravity · Claude · Cursor · Codex · MCP), `-o json` 및 닫힌 에러 코드 적용.
- **Phase 3 (PWA WebApp)**: Skill · Rule · MCP 관리 화면 및 에디터(메타 폼 · Tiptap/마크다운 · 파일 트리 · Diff/롤백) 고도화.
- **Phase 4 (정리)**: Remote MCP(`/mcp`) 제거, `AGENTS.md` 및 관련 문서 동기화.

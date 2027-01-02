# ADR-0025: Fellow 리브랜딩, 웹·CLI 단일 코어 및 XState 워크플로우 하네스 전환

- **상태**: 채택됨 (Accepted)
- **일자**: 2027-01-02
- **선행 ADR**:
  - [ADR-0012](0012-desktop-app-and-local-providers.md)
  - [ADR-0013](0013-cowork-rebrand.md)
  - [ADR-0016](0016-builder-workflow-and-knowledge-boundary.md)
  - [ADR-0023](0023-non-secret-project-marker-and-authz-hardening.md)
  - [ADR-0024](0024-knowledge-base-tbox-and-proposals.md)

## 1. 배경

- 에이전트별 마크다운 스킬(`.agents/skills/`, `.claude/`, `.codex/`)과 정적 지침은 확률적으로 작동한다. Claude Code · Codex · Antigravity 등 로컬 에이전트가 절차를 누락하거나, 대량의 문맥을 한꺼번에 읽어 컨텍스트 비대화(오염)를 일으킨다.
- 도구마다 스킬 폴더를 분산 동기화하고 Electron 데스크톱 앱을 별도로 유지하는 부담이 핵심 도메인 집중을 저해한다.
- 제품은 에이전트 군집이 아니라 **사람 팀의 협업을 돕는 단일 공간**을 지향한다. 이에 맞춰 제품명을 **`Fellow`**로 리브랜딩하고, 팀의 사실·관계(지식베이스)와 규범·절차(XState 하네스)를 웹·CLI 단일 코어로 정렬한다.

## 2. 결정

### 2.1 공식 명칭 · 리브랜딩 범위 및 보류 경계 (`Cowork → Fellow`)

- **공식 제품명**: **`Fellow`**
- **설명 헤드라인**: *"The Team Workflow & Knowledge OS for AI Agents"*
- **CLI 명령어**: **`fellow`**

| 항목 | 이전 (Cowork) | 신규 표준 (Fellow) |
| --- | --- | --- |
| 제품명 | Cowork | **Fellow** |
| GitHub 저장소 | `haekii-studio/cowork` | `haekii-studio/fellow` |
| 컨테이너 이미지 | `ghcr.io/haekii-studio/cowork:*` | `ghcr.io/haekii-studio/fellow:*` |
| 컨테이너 서비스명 | `cowork-app` | `fellow-app` |
| 패키지 스코프 | `@cowork/{server,client,web}` | `@fellow/{server,client,web,cli}` |
| 환경변수 기본 접두사 | `COWORK_*` | `FELLOW_*` |
| 세션/디바이스 쿠키 | `cowork_session`, `cowork_device` | `fellow_session`, `fellow_device` |
| Bearer 세션 / PAT 접두사 | `cowork_ses_`, `cowork_pat_` | `fellow_ses_`, `fellow_pat_` |
| HTTP · MCP 헤더 | `X-Cowork-*` | `X-Fellow-*` |
| 브라우저 `localStorage` | `cowork:*` | `fellow:*` |
| 인앱 매니페스트 | `cowork-app.json` | `fellow-app.json` |
| Remote MCP URI / 도구 | `cowork://*`, `cowork_*` | `fellow://*`, `fellow_*` |
| 로컬 설정 디렉터리 | `.cowork/` | `.fellow/` |

- **보류(유지) 범위**: 운영 서브도메인 및 로컬 작업 디렉터리 폴더명(`cowork/`)은 이번 1차 리브랜딩 대상에서 제외하고 추후 별도 단계에서 전환한다.
- **불변 자산 계승 ([ADR-0013](0013-cowork-rebrand.md))**:
  1. 기적용 SQL 마이그레이션(`0001`~`0032`): 체크섬 무결성을 위해 수정하지 않는다.
  2. 마이그레이션 이력 테이블 `_den_migrations`: 기존 DB 호환을 위해 테이블명을 유지한다.
  3. 암호화 키 파생 파라미터(`server/src/shared/security/secret-box.ts`): 기존 암호문 복호화 호환을 위해 `HKDF_SALT = "den-secret-box-salt-v1"` · `HKDF_INFO = "den-aes-256-gcm-v1"`을 유지한다.
  4. 과거 ADR(`0001`~`0024`): 결정 시점의 역사 기록이므로 수정하지 않는다.
- **런타임 하위 호환 폴백 계승**:
  - 환경변수는 `FELLOW_*` > `COWORK_*` > `COOP_*` > `DEN_*` 우선순위로 읽는다.
  - 쿠키, Bearer 세션/PAT 접두사, HTTP·MCP 헤더, `localStorage`, 인앱 매니페스트·`postMessage` 브리지, 리치 에디터 멘션 HTML에서 기존 레거시 폴백을 유지한다.

### 2.2 핵심 도메인 2기둥 및 2창구(웹 PWA + CLI) 단순화

- **코어 2기둥**:
  1. **지식베이스 (레이어 1, 사실·관계)**: [ADR-0024](0024-knowledge-base-tbox-and-proposals.md)의 동적 TBox 스키마, 원본 비파괴 `kb_proposals` 승인 큐, 영향도 그래프, 출처 추적을 그대로 유지한다.
  2. **워크플로우·팩 하네스 (레이어 2, 규범·절차)**: 선언형 `flow.yml`(XState v5) + `guides/` + `templates/` + `guards/`로 구성된 팩을 웹과 CLI의 단일 규격으로 사용한다.
- **2창구 구조**:
  - **밖 (개발자)**: 로컬 에이전트(Claude Code · Codex · Antigravity) + 단일 **`fellow` CLI**를 기본 경로로 삼는다. 기존 레이어 3 `/mcp` 엔드포인트는 셸이 없는 외부 연동용 옵션으로 유지한다.
  - **안 (비개발자)**: **PWA 웹앱**이 지식베이스 조회·승인 UI와 내장 채팅 비서 창구를 담당한다. 기존 채팅 기능은 유지하되 범용 메신저 경쟁은 코어 범위에서 제외한다.
  - **Electron 데스크톱 앱**: 코어 필수 창구에서 제외한다. 신규 기능 투자를 중단하고 2차 단계에서 코드 정리 여부를 확정한다.
- **웹 ↔ CLI 경계**:
  - 로컬 파일·빌드 검사 가드(`git diff`, 린트, 테스트)는 CLI 전용이다.
  - 지식 조회·제안, 상태 전이, 사람 승인(HITL), API 가드는 웹과 CLI가 동일 계약으로 공유한다.

### 2.3 에이전트 스킬 단일화 및 다중 소스 팩 모델

- 팀 자체 개발 기준(`backend`, `frontend`, `haekii-ui`, `vibe` 등)은 에이전트별 스킬 폴더로 수동 관리하지 않고 **`Fellow` 팩**을 단일 원본(SSOT)으로 관리한다.
- 로컬 저장소 진입점은 `AGENTS.md` 5줄(또는 `fellow init`이 자동 생성하는 얇은 `/fellow` 진입 스킬 1개)로 최소화한다.
- 외부 오픈소스 배포(`haekii-ui` 등)가 필요한 경우 원본 `guides/`에서 `SKILL.md`를 빌드 시 자동 내보내기(Export, 2차)한다. 외부 커뮤니티 스킬은 팀 관리 대상에서 제외한다.
- **엔진 1개 + 다중 Git `sources` 조합**:
  - 조직·회사별로 CLI를 분기하지 않고 단일 `fellow` CLI가 저장소 `.fellow/config.yml`에 선언된 공개·비공개·사내 Git 저장소를 `~/.fellow/cache/`에 버전 태그 단위로 캐싱한다.
  - 우선순위는 **`공개 기준` < `비공개·사내 기준` < `저장소 localOverrides`** 순으로 고정한다.
  - 인증은 개발자 PC의 기본 `git`(SSH/자격증명)과 OS 키체인 로그인을 사용해 LLM 컨텍스트에 비밀값을 노출하지 않는다.

### 2.4 `fellow` CLI 배치, 최소 의존성 및 1차 MVP 범위

- **모노레포 배치**: 저장소 루트에 고립된 `cli/` 패키지(`@fellow/cli`)로 추가한다. `server/`·`client/` 소스를 직접 import하지 않고 HTTP API 계약만 사용한다. `deploy/` Docker 서버 빌드에서는 제외하고 외부에 npm/단일 바이너리로 독립 배포한다.
- **최소 의존성**: 시스템 `git` + (`xstate` v5, `yaml`, `zod`, `commander`, `tinyglobby`, `picocolors`). LLM SDK와 로컬 DB 의존을 두지 않는다.
- **1차 MVP 4대 축**:
  1. `fellow init`: `AGENTS.md` 5줄 + `.fellow/config.yml` + 혼합 스택(Java + React 등) 대응 Git 훅(`lefthook.yml` 또는 `.githooks/`) 자동 설치.
  2. `fellow start` / `next` / `verify` / `status`: 다중 Git 소스 캐싱(`~/.fellow/cache/`), 선언형 `flow.yml` → XState v5 상태 머신 실행, `onEnter` 고정 템플릿 복사, 현재 단계 및 `git diff` 경로 기반 `guides/` + `localOverrides` 온디맨드 주입, 기계 가드(ADR 불변 · 경로별 린트/테스트 · 커스텀 검증) 실행 및 `.fellow/state.json` 전이 로그 기록.
  3. `fellow hook pre-commit`: `.fellow/state.json` 완료 여부 검증 및 사소한 수동 수정을 위한 예외(`quick` 트랙/플래그) 지원.
  4. `fellow login` + `fellow kb search` / `propose`: 브라우저 원클릭 로그인(토큰은 OS 키체인 보관 · 멀티 워크스페이스 프로필 분리) + 서버 지식베이스 조회·승인 큐 제안.
- **2차 범위 (명시적 보류)**: `fellow ui` 상태·실패 지점 시각화, 웹 내장 비서의 XState 워크플로우 통합(웹 HITL 승인 연동), `SKILL.md` 자동 내보내기, Electron 데스크톱 앱 정리.

## 3. 검토한 대안

- **`team-workflow-os` 등 기능명 직접 채택**: CLI 입력·호칭이 길고 지식베이스 축이 가려지며 `*-os` 명명 피로감이 커 기각. 고유명 **`Fellow`**와 설명 헤드라인을 분리한다.
- **에이전트별 스킬 폴더 동기화 유지**: 도구별 경로가 분산되고 확률적 절차 누락과 문맥 오염이 반복되어 기각.
- **MCP 전용 로컬 통합**: 다수의 도구 스키마가 토큰을 소모하고 설정 장벽이 높으며 Git `pre-commit` 연동이 불리해 기각. 셸 없는 환경용 옵션으로 축소한다.
- **회사별 전용 CLI 분기 개발**: 엔진과 규칙이 결합되어 유지보수 비용이 급증하므로 기각. 단일 엔진 + 다중 Git `sources`로 해결한다.
- **비공개 코딩 규칙까지 온톨로지 지식베이스로 통합**: 실시간 사실·관계 그래프와 버전 고정 코드 하네스는 수명주기와 검증 방식이 달라 기각.
- **루트 `package.json` 기반 훅 설치 강제**: 백엔드가 Java 등 비-Node 언어인 혼합 스택 저장소에 부적합해 기각. `lefthook.yml` 또는 `.githooks/`를 기본으로 채택한다.

## 4. 후속 영향

- 기존 `ADR-0001`~`ADR-0024`는 불변 원칙에 따라 수정하지 않는다.
- **Step 2**: `Cowork → Fellow` 리브랜딩(소스코드 · 패키지 · README · GitHub 저장소명, 서브도메인 · 로컬 폴더명 제외)을 수행한다.
- **Step 3**: 루트 `cli/` 패키지에 `fellow` CLI 1차 MVP를 구현하고 대표 팩(`spec-and-decision` 또는 영상 제작 워크플로우 팩)으로 실전 검증한다.

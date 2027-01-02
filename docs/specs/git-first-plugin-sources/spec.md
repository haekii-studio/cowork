# Git 호스팅 코어 소스 · 읽기 전용 빌더 · 사이드바 노출 정책 명세 (Use-Case 3.0)

- **관련 ADR**: [0021-git-first-plugin-sources-and-readonly-builder.md](../../adr/0021-git-first-plugin-sources-and-readonly-builder.md), [0009-coop-git-first-rearchitecture.md](../../adr/0009-coop-git-first-rearchitecture.md), [0018-plugin-package-and-agent-context-budget.md](../../adr/0018-plugin-package-and-agent-context-budget.md), [0020-capability-based-skill-gating-and-hub-ux.md](../../adr/0020-capability-based-skill-gating-and-hub-ux.md)
- **구현 설계**: [design.md](design.md)
- **상태**: 구현 완료 (ADR-0021 채택)

## 목표

Git 저장소를 플러그인의 **단일 원본(SSoT)**으로 되돌리고 웹 수동 등록·수정·스냅샷 업로드 폼을 100% 폐지합니다. 관리자는 `/builder/sources`에서 GitHub·GitLab·Gitea 다중 연결 및 무토큰 공개 URL/인덱스를 관리하고, 모든 멤버는 `/plugins` 단일 목록과 팀 기본값+개인 자유 덮어쓰기 사이드바로 플러그인을 사용합니다.

## 액터

- **관리자 (`apps.approve`)**: Git 호스팅 연결·토큰 관리, 후보 저장소 수동 활성화, 공개 URL/인덱스 구독, 보안 변경 재승인, 팀 사이드바 기본 노출·순서 관리.
- **빌더 (`apps.publish` / 일반 제작자)**: `/builder/sources` 상태 열람(읽기 범위), `/builder/plugins/$slug` 읽기 전용 진단 확인, `연결 테스트`, 초주니어 눈높이 가이드·`빌더 도우미` DM 활용.
- **일반 멤버**: `/plugins` 단일 목록 탐색, 사이드바에서 개인별 숨김·순서 자유 조정.
- **Git 호스팅 / 스케줄러**: 웹훅 푸시(`POST /api/v1/webhooks/git/:connectionId`) 또는 경량 SHA 폴링으로 변경 커밋 전달.

## 유스케이스 슬라이스

### UC-01. 다중 Git 호스팅 연결 및 후보 저장소 수동 활성화 (`/builder/sources`)

- **기본 흐름**:
  1. 관리자가 `/builder/sources`에서 호스팅(GitHub · GitLab · Gitea 클라우드/셀프호스트)과 연결 이름, 서버 Base URL, 토큰(여러 개 1:N 등록 가능), 사설망 허용 여부를 입력하고 `연결 테스트`로 실시간 검증한다.
  2. 연결이 저장되면 암호화 토큰과 웹훅 시크릿이 발급되고, 원격 저장소를 스캔해 **`.fellow-plugin/plugin.json` 또는 `.fellow-plugin/marketplace.json`**이 감지된 저장소만 후보(`candidate`) 목록으로 표시한다.
  3. 관리자가 원하는 후보 저장소를 클릭해 활성화(`active`)하면 최초 동기화가 실행되고 감지된 플러그인(1개 또는 `.fellow-plugin/marketplace.json` 선언 N개)이 워크스페이스에 등록된다.
- **대체 흐름**:
  - **A1 (`.fellow-plugin/*` 매니페스트 없는 저장소)**: 후보 목록에서 제외된다(`.claude-plugin/*`만 있거나 bare 스킬 폴더만 있는 저장소도 제외). 수동·공개 동기화 시에는 `NO_FELLOW_PLUGIN_MANIFEST` 진단과 함께 0개 플러그인을 반환한다.
  - **A2 (리다이렉트·HTML·401/403/404·SSRF 차단)**: 토큰 유출 없이 원인별 한글 진단 메시지를 반환한다.
  - **A3 (기존 연결 Base URL 변경)**: 새 토큰을 함께 제출하지 않으면 저장을 차단한다.
  - **A4 (권한 없는 사용자)**: 연결 추가·토큰 변경·저장소 활성화 버튼이 숨겨지거나 서버에서 `403`으로 거부된다.
- **수용 조건**:
  - 동일 호스팅(예: GitHub)에 서로 다른 개인/조직 토큰으로 2개 이상 연결을 동시 등록할 수 있다.
  - 토큰 원문과 웹훅 시크릿 원문은 생성/회전 응답 직후 외 API 응답·로그·UI에 재노출되지 않는다.

### UC-02. 공개 URL 1줄 직접 연결 및 공개 인덱스 레포 구독

- **기본 흐름**:
  1. 관리자가 `/builder/sources` 또는 `/plugins`의 `공개 URL · 인덱스 추가` 진입점에서 공개 Git 저장소 URL 1줄을 입력한다.
  2. 서버가 SSRF 가드 통과 후 토큰 없이 얕은 클론으로 `.fellow-plugin/plugin.json`(단일 플러그인) 또는 `.fellow-plugin/marketplace.json`(공개 인덱스)을 파싱해 등록한다.
- **대체 흐름**:
  - **A1 (사설망/메타데이터 IP·자격증명 포함 URL)**: SSRF 가드로 즉시 차단한다.
  - **A2 (인덱스 항목 중 `launchUrl`·`mcpUrl`·OAuth 포함)**: `pending_install`로 등록해 관리자 승인 후 활성화한다.
  - **A3 (기존 `haekii-official` 피드)**: 기존 시드와 호환되어 중복 없이 구독 상태를 표시한다.
- **수용 조건**:
  - 별도 중앙 크롤러 서버나 토큰 없이 공개 저장소 및 인덱스 레포를 추가·동기화할 수 있다.

### UC-03. 3단 동기화 · 비밀키 차단 · 보안 재승인 · 무중단 인계

- **기본 흐름**:
  1. 스케줄러가 활성 저장소/공개 소스의 최신 커밋 SHA/`ETag`를 주기 폴링한다(무설정 기본 300초). 선택적으로 웹훅 또는 수동 `지금 동기화`도 동일 파이프라인을 실행한다.
  2. 변경 커밋이 감지되면 `.fellow-plugin/plugin.json`(또는 `.fellow-plugin/marketplace.json`)을 기준으로 선언된 `skills` / `.mcp.json` / 앱 UI(`app: { ... }` 또는 최상위) / 상대 로고(`logo` 또는 `.fellow-plugin/logo.*`, SVG는 `sharp`로 256×256 PNG 안전 변환 · SHA-256 중복 방지)를 파싱한다.
  3. 기존 수동 등록 플러그인(`source_repo_id IS NULL`)과 `lower(slug)`가 일치하면 기존 `catalog_items.id`를 인계해 OAuth 클라이언트·설치·에이전트 바인딩·즐겨찾기·사이드바 설정을 보존한다.
  4. 스킬·문서 변경은 자동 반영하고, `source_commit_sha`와 `source_last_synced_at`을 갱신한다.
- **대체 흐름**:
  - **A1 (비밀키 패턴 감지)**: 실물 토큰/비밀키가 포함된 파일·헤더는 원문을 DB·로그·UI에 남기지 않고 반영을 차단하며, `source_diagnostics_json`에 파일 경로와 패턴 종류만 경고로 기록한다.
  - **A2 (`launchUrl` · `mcpUrl` URL 변경, `adminUrl` Origin 변경, `allowedOrigins` · `authMode` · `requestedScopes` · `browserPermissions` 승격)**: 실행 중인 매니페스트를 덮어쓰지 않고 `pending_reapproval`과 `pending_manifest_json`에 저장해 관리자 재승인을 요구한다.
  - **A3 (원본 저장소·파일 삭제 또는 토큰 만료)**: 기존 설치와 OAuth 연결을 유지한 채 `source_disconnected = true` 경고만 표시한다.
  - **A4 (동일 슬러그 충돌 행 2건 이상)**: 임의 덮어쓰기 대신 진단 경고를 남겨 관리자 확인을 요청한다.
  - **A5 (`.fellow-plugin/marketplace.json` 1레포 = N플러그인)**: 각 플러그인의 `source` 하위 `.fellow-plugin/plugin.json`을 `source_repo_id + source_path` 기준으로 독립 등록·갱신한다.
  - **A6 (로고 누락 · 실패)**: 로고가 없거나 읽기/변환 실패 시 `warning` 진단을 기록하고 동기화는 중단하지 않으며, UI는 라이트·다크 중립 토큰 아이콘 타일을 표시한다.
- **수용 조건**:
  - `launchUrl`이나 `mcpUrl`의 **경로(path)만** 변경돼도 `pending_reapproval`이 발생한다.
  - `haekii-dev`, `haekiiui`, `design-workspace`, `record-tail` 같은 기존 운영 슬러그가 첫 Git 동기화 후에도 동일 ID와 연결 상태를 유지한다.
  - `stdio` 전용 `.mcp.json` 항목은 오류로 실패시키지 않고 읽기 전용 진단 안내로 표시한다.

### UC-04. 웹 수동 등록·수정 폼 100% 폐지 및 읽기 전용 진단 뷰

- **기본 흐름**:
  1. 빌더가 `/builder/plugins`를 열면 동기화된 플러그인 목록, 출처 저장소/커밋, 상태 도트, 진단 경고 수, `지금 동기화`, `/builder/sources` 바로가기만 표시된다.
  2. 플러그인을 클릭해 `/builder/plugins/$slug`에 진입하면 읽기 전용 진단 뷰(원본 메타, 감지된 화면·스킬·MCP, 규격·비밀키 경고, `지금 동기화`, `연결 테스트`, 원본 저장소 이동, 보안 승인/재승인)가 표시된다.
- **대체 흐름**:
  - **A1 (구 API 직접 쓰기 호출)**: `POST /api/v1/apps`, `PATCH /api/v1/apps/:slug`, `PATCH /api/v1/plugins/:slug`, `PUT/DELETE /api/v1/plugins/:slug/skill/file`, `POST /api/v1/catalog/items`, `PATCH /api/v1/catalog/items/:itemType/:slug`, `POST /api/v1/catalog/items/:itemType/:slug/revisions` 호출 시 `410 Gone`(`PLUGIN_SOURCE_GIT_ONLY`)을 반환한다.
- **수용 조건**:
  - `/builder/plugins`와 `/builder/plugins/$slug` 어디에도 `+ 새 플러그인`, `CreatePluginDialog`, 텍스트 편집창, 스킬 파일 업로드, 스냅샷 업로드 버튼이 존재하지 않는다(단순 링크 예외 포함 0건).

### UC-05. 단일 `/plugins` 목록 · 사이드바 팀 기본값/개인 덮어쓰기 · 버그 수정

- **기본 흐름**:
  1. 사용자가 `/plugins`를 열면 `둘러보기 / 설치됨` 탭 없이 워크스페이스 단일 플러그인 목록(검색 + 출처/기능 필터 + 권한자용 `공개 URL · 인덱스 추가`)이 표시된다.
  2. 워크스페이스 사이드바는 관리자가 정한 팀 기본 노출(`sidebar_visible`)·기본 순서(`sidebar_order`)를 초기값으로 적용하고, 각 멤버가 `user_plugin_sidebar_prefs`로 자유롭게 숨김·재정렬할 수 있다.
  3. 플러그인 상세 `스킬` 탭 배지는 실제 소속 스킬 수(`skills.length`)만 표시한다.
- **대체 흐름**:
  - **A1 (구 `?tab=browse` / `?tab=installed` 북마크)**: 에러 없이 단일 목록으로 자연스럽게 진입한다.
  - **A2 (개인 숨김 후 팀 기본 순서 변경)**: 개인이 명시적으로 `hidden = true`로 설정한 항목은 계속 숨겨지고, `hidden = null`·`position = null`인 항목만 팀 기본값을 따른다.
  - **A3 (개인 설정 초기화)**: `user_plugin_sidebar_prefs` 행을 삭제하면 즉시 팀 기본 노출·순서로 복귀한다.
- **수용 조건**:
  - UI 스킬 1개 + 참조 파일 5개를 가진 플러그인의 `스킬` 탭 배지가 `6`이 아니라 `1`(또는 단일 스킬 비표시 정책이 아닌 정확한 스킬 수)로 표기된다.
  - 구형 `bundle` · `guide` 잔재 컴포넌트가 제거된다.

### UC-06. 초주니어 · 일반인 눈높이 가이드 및 `빌더 도우미` DM 온보딩

- **기본 흐름**:
  1. 처음 온 빌더가 `/builder/docs/*` 또는 `빌더 도우미` DM을 열면 4단계 안내(① 호스팅별 읽기 전용 토큰 발급 → ② `/builder/sources` 연결·활성화 → ③ 규격 파일 최소 예시 → ④ 민감정보 실수 방지 체크리스트)를 볼 수 있다.
- **수용 조건**:
  - 기존 스냅샷 `publish` / `POST .../revisions` 중심 문구와 "Fellow는 Git을 알지 않는다" 안내가 모두 제거된다.

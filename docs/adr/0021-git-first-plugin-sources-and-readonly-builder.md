# ADR-0021: Git 호스팅 코어 소스 · 웹 등록 폼 100% 폐지 · 단일 플러그인 목록 · 사이드바 노출 정책

- **상태**: 채택됨 (Accepted)
- **일자**: 2026-12-30
- **선행 ADR**:
  - [ADR-0009](0009-coop-git-first-rearchitecture.md) (다중 Git 호스팅 1:N 연결·토큰 보안·`git_connections` 스키마 기반 재사용 및 확장)
  - [ADR-0014](0014-unified-plugin-nm-model.md) (`플러그인` 명칭 유지)
  - [ADR-0016](0016-builder-workflow-and-knowledge-boundary.md) (**부분 대체**: §2.5 `Cowork 코어는 Git을 알지 않는다`·웹 예외 편집·스냅샷 `publish` 기본 경로를 본 ADR로 대체. §2.10 `지식베이스` 시간축·§2.11 기본 에이전트 2종 선제 DM 구조는 유지)
  - [ADR-0018](0018-plugin-package-and-agent-context-budget.md) (단일 패키지 모델·2트랙 컨텍스트 예산 유지, `bundle`/`guide` 잔재 정리)
  - [ADR-0020](0020-capability-based-skill-gating-and-hub-ux.md) (역량 기반 스킬 게이팅 `requires`·연결/자격 분리 유지)

## 1. 배경

[ADR-0016](0016-builder-workflow-and-knowledge-boundary.md)은 코어 단순화를 위해 `git_connections` 런타임을 제거하고 `Git → 스냅샷 publish` 모델로 전환하려 했다. 그러나 실제 운영과 비개발자·초주니어 온보딩을 점검하며 다음 문제가 드러났다.

1. **웹 수동 폼과 원본 이중화**: `/builder/plugins`와 `/builder/plugins/$slug`(1,843줄)가 여전히 웹 수동 생성·수정·스킬 텍스트 편집·스냅샷 업로드 폼을 노출해 Git 원본과 DB가 어긋난다.
2. **스냅샷 push 진입 장벽**: 로컬 CLI나 CI로 매번 `publish` API를 호출하게 하면 비개발자·초주니어와 다중 저장소 운영팀 모두 설정 비용이 커진다.
3. **기존 자산 재사용 가능**: `server/drizzle/0013_coop_git_connections_and_favorites.sql`의 `git_connections`·`git_connection_repos` 테이블과 `server/src/modules/catalog/domain/git-connection/*`, `infrastructure/git-host.client.impl.ts`가 이미 코드베이스에 남아 있고, 제거된 컨트롤러·리포지토리·폴러도 커밋 `459fc1d^`에 보존되어 있다.
4. **탐색·사이드바·표기 마찰**:
   - `/plugins`의 `둘러보기 / 설치됨` 이분 탭이 실제 워크스페이스 단일 목록 흐름을 불필요하게 쪼갠다.
   - 사이드바 노출 앱을 팀 기본값으로 정렬·숨김하고 개인이 자유롭게 숨김·재정렬할 구조가 없다.
   - `client/apps/web/src/features/plugins/plugin-detail-tabs.ts`(L103–L112)의 `plugin.files.length + 1` 폴백 버그로 스킬 배지 수가 부풀려 표시되며(예: UI 스킬 1개 + 파일 5개 → `6`), 구형 `bundle`/`guide` UI 잔재가 남아 있다.

## 2. 결정

### 2.1 Git 호스팅 1:N 연결을 Cowork 코어 기본 축으로 복원·확장

- **지원 호스팅**: **GitHub · GitLab · Gitea** (클라우드 및 사내 셀프호스트).
- **1:N 다중 연결 · 다중 토큰**: 조직당 제한 없이 여러 호스팅과 개인/조직 토큰을 연결한다. 기존 `git_connections` · `git_connection_repos` · `GitHostClientImpl`의 보안 가드(AES-256-GCM 암호화, `baseUrl` 변경 시 기존 토큰 재사용 차단, `redirect: "manual"`, 메타데이터 IP 상시 차단, 사설망 옵트인)를 그대로 재사용·확장한다.
- **화면 위치 및 권한**: **빌더 메뉴 `/builder/sources`**에 배치한다(구 `/admin/git` 경로 미부활). 연결·토큰·저장소 활성화·수동 동기화 변경은 `apps.approve` 권한으로 제어하며, 읽기·진단은 빌더 접근 범위(`apps.publish` 또는 `apps.approve`)로 제어한다.

### 2.2 웹 등록·수정 폼 100% 폐지 및 읽기 전용 진단 뷰 전환

- **웹 수동 쓰기 완전 제거(단순 링크 예외 없음)**: `/builder/plugins`의 `+ 새 플러그인`, `CreatePluginDialog`, 웹 생성·수정·스킬 텍스트 직접 편집·파일 업로드·스냅샷 업로드 폼을 모두 제거한다.
- **서버 쓰기 API 차단**: 수동 플러그인/앱/카탈로그 생성·수정·스킬 파일 업서트·스냅샷 publish 엔드포인트는 `410 Gone`(`PLUGIN_SOURCE_GIT_ONLY`)을 반환해 이중 원본 생성을 막는다.
- **예외(런타임 운영 제어)**: 워크스페이스 설치/해제, 보안 승인/재승인 거절, 에이전트 연결 및 권한 모드, 사이드바 노출·순서, 즐겨찾기, MCP 도구 캐시 새로고침, 지금 동기화는 **원본 편집이 아닌 런타임 운영 제어**로 유지한다.
- **`/builder/plugins/$slug` 읽기 전용 진단 뷰**: 원본 저장소·브랜치·경로·커밋 SHA·최근 동기화 시각, 감지된 구성(화면·스킬·MCP), 규격 준수·비밀키 경고, `지금 동기화`, `연결 테스트`, 보안 승인/재승인, 원본 저장소 링크(`webUrl`)를 표시한다.

### 2.3 `.cowork-plugin/*` 전용 규격 파싱 · 상대 로고 수집 · 후보 수동 활성화

- **`.cowork-plugin/*` 전용 탐색(단일 표준)**:
  - **`.cowork-plugin/plugin.json`**: 단일 플러그인 진입점.
  - **`.cowork-plugin/marketplace.json`**: 1레포 = N플러그인 묶음 또는 공개 인덱스 저장소.
  - `.claude-plugin/*`, 루트 `marketplace.json`, 루트 `cowork-plugin.json`, `cowork-app.json`, `coop-app.json`, 그리고 매니페스트 없는 bare `.agents/skills/`·`.mcp.json` 자동 탐색은 제거한다. `.cowork-plugin/*`가 없는 저장소는 후보 목록에 노출되지 않으며, 수동·공개 동기화 시 `NO_COWORK_PLUGIN_MANIFEST` 진단과 함께 0개 플러그인을 반환한다.
- **`.cowork-plugin/plugin.json` 구조**:
  - 기본 정보: `slug`(또는 `name`), `title`(또는 `displayName`), `description`, `version`, `category`(`dev`|`collab`|`general`), `homepage`, `tags`.
  - 로고(`logo` | `icon` | `iconUrl`): ① 저장소 상대 경로(예: `./assets/logo.png`, `./assets/logo.svg`, 경로 탈출 `..` 및 심볼릭 링크 탈출 차단), ② 생략 시 `.cowork-plugin/logo.{png,svg,webp,jpg,jpeg,gif}` 자동 감지, ③ 외부 `http(s)://` URL. 상대 파일은 최대 4MB로 읽어 비공개/공개 저장소 모두 Cowork 미디어 저장소에 저장하며, SVG는 `sharp`로 256×256 PNG로 안전하게 래스터화(XSS 원천 차단)하고 SHA-256(`spec._logoSha256`)으로 중복 저장을 막는다. 로고가 없거나 읽기 실패 시(`warning` 진단) 라이트·다크 중립 토큰 아이콘 타일(`bg-surface-lowered border border-surface`)을 표시한다.
  - 스킬: 선택 `skills`(폴더 문자열 또는 배열). 생략 시 플러그인 루트의 `skills/*/SKILL.md`와 `.agents/skills/*/SKILL.md`를 자동 탐색한다(ADR-0020 `requires`, CAS 파일, 비밀키 원문 비노출 차단).
  - 원격 MCP: 선택 `mcp`/`mcpServers`(인라인 또는 `./.mcp.json` 경로), 생략 시 `<pluginRoot>/.mcp.json` 자동 로드, `mcpUrl`(`http`/`sse` → `plugin_mcp_servers`; `stdio` → `info` 진단 안내).
  - 앱 UI · OAuth SSO(선택, 최상위 또는 `app: { ... }` 중첩): `launchUrl`, `adminUrl`, `authMode`, `requestedScopes`, `allowedOrigins`, `redirectUris`, `browserPermissions`, `capabilities`.
- **타 도구 공존 구조**: 한 저장소 안에 `.cowork-plugin/`, `.claude-plugin/`, `.codex-plugin/`, `.agents/plugins/marketplace.json`, `plugin.json`이 나란히 공존하며 `skills/`, `.mcp.json`, `assets/logo.*`를 단일 원본으로 공유한다.
- **후보 필터링 · 관리자 수동 선택**: 연결된 호스팅 저장소 중 `.cowork-plugin/plugin.json` 또는 `.cowork-plugin/marketplace.json`이 감지된 저장소만 후보(`activation_state = 'candidate'`)로 표시한다. 관리자가 클릭해 활성화(`active`)한 저장소만 추적·동기화한다(토픽 기반 자동 추가는 초기 범위 제외).

### 2.4 외부 공개 플러그인 공유 (무토큰 URL · 공개 인덱스 구독)

- **중앙 크롤러 서버 없이** 각 Cowork 인스턴스가 직접 가져온다.
- **공개 URL 1줄 직접 연결(무토큰)**: `.cowork-plugin/*` 매니페스트를 가진 공개 `http(s)` Git 저장소 URL 1줄로 추가해 SSRF 가드 통과 후 토큰 없이 얕은 클론·파싱한다.
- **Git 기반 공개 인덱스 레포 구독**: `feed_sources`를 확장(`source_kind = 'repo' | 'index'`)해 `.cowork-plugin/marketplace.json`을 가진 공개 인덱스 저장소를 구독한다. 기존 `haekii-official` 시드와 호환성을 유지한다.

### 2.5 동기화 3단 조합 · 보안 재승인 강화

- **3단 동기화**:
  1. **경량 커밋 SHA 폴링(무설정 기본)**: 방화벽 내부 환경에서도 추가 설정 없이 동작한다(`ETag`/최신 커밋 SHA 비교, 기본 300초, 테스트 시 `COWORK_DISABLE_SCHEDULER=1` 존중).
  2. **선택형 웹훅**: `POST /api/v1/webhooks/git/:connectionId` (GitHub/Gitea HMAC-SHA256, GitLab Token 상수 시간 비교).
  3. **수동 `지금 동기화`**: 연결·저장소·공개 소스·개별 플러그인 단위 즉시 실행.
- **변경 유형별 반영 정책**:
  - 스킬·문서(`SKILL.md`, `references/*`) 변경 → 자동 반영(단, 비밀키 스캔 적발 시 원문 비노출 상태로 반영 차단 및 진단 경고 기록).
  - **`launchUrl` · `mcpUrl` 전체 URL 변경**, `adminUrl` Origin 변경, `allowedOrigins` 추가, `authMode` 승격(`none → oauth`), `requestedScopes` 추가, `browserPermissions` 추가 → 기존 라이브 매니페스트를 유지한 채 **`pending_reapproval`** 대기 상태로 전환하고 관리자 재승인을 요구한다.
  - 기존 `detectAppSecurityEscalation`이 Origin 비교만 하던 한계를 보강해 **`launchUrl` · `mcpUrl` 경로 변경까지 재승인 트리거**로 승격한다.
- **원본 끊김 무중단 경고**: 저장소 삭제·토큰 만료·파일 제거 시 기존 설치·OAuth 클라이언트·에이전트 바인딩을 삭제하지 않고 `source_disconnected = true` 경고만 띄운다.

### 2.6 플러그인 목록 · 사이드바 노출 정책

- **명칭 유지**: `플러그인` 명칭을 유지한다.
- **`/plugins` 단일 목록**: `둘러보기 / 설치됨` 이분 탭을 폐지하고 워크스페이스 단일 목록으로 통합한다. 상단에 권한자용 `공개 URL · 인덱스 추가`(및 `/builder/sources` 이동) 진입점을 둔다.
- **사이드바 노출·순서 정책**:
  - **팀 기본 노출·기본 순서**: 관리자가 `app_installations`(`scope = 'org'`)의 `sidebar_visible` · `sidebar_order`로 설정한다.
  - **개인별 숨김·순서 덮어쓰기**: 멤버가 `user_plugin_sidebar_prefs`(`hidden` nullable, `position` nullable)로 자유롭게 숨김·재정렬할 수 있다. 개인 숨김 불가 강제 잠금 옵션은 두지 않는다.
  - `NULL` 값은 팀 기본값을 따른다.

### 2.7 기존 운영 DB 슬러그 무중단 인계 · 잔재 정리 · 온보딩 개편

- **무중단 인계(Slug Handover)**: Git 동기화 시 기존 수동 등록 행(`source_repo_id IS NULL`)과 `lower(slug)`가 일치하면 새 행을 만들지 않고 **기존 `catalog_items.id`를 인계**한다(`haekii-dev`, `haekiiui`, `design-workspace`, `record-tail` 등 보존). OAuth 클라이언트·설치·에이전트 바인딩·즐겨찾기·사이드바 설정이 그대로 이어진다. 동일 슬러그 충돌 행이 2건 이상이면 덮어쓰지 않고 진단 경고로 관리자 확인을 요청한다.
- **버그·잔재 정리**:
  - `plugin-detail-tabs.ts` L103–L112의 `plugin.files.length + 1` 폴백을 제거해 실제 `flags.skillCount`(`plugin.skills.length`)만 표기한다.
  - 구형 `bundle` · `guide` UI 잔재(`PluginBundleMembers` 등)를 정리한다.
- **초주니어 · 일반인 눈높이 온보딩**: 빌더 가이드(`/builder/docs/*`)와 `빌더 도우미` DM 온보딩(`OnboardingMessagePolicy`)을 "호스팅별 읽기 전용 토큰 발급 → `/builder/sources` 연결·활성화 → 규격 파일 작성 → 민감정보 실수 방지" 흐름으로 전면 개편한다.

## 3. 기각한 대안

1. **웹 수동 링크/편집 폼 일부 예외 유지**: 예외를 하나라도 남기면 Git 원본과 DB가 다시 갈라지므로 100% 폐지를 채택했다.
2. **Git 토픽(`cowork-plugin`) 기반 자동 추가**: 원치 않는 테스트·포크 저장소가 워크스페이스에 자동 노출될 위험이 있어 초기 범위에서 제외하고 규격 파일 감지 후보 + 관리자 수동 클릭 활성화를 채택했다.
3. **중앙 마켓 크롤러 서버 운영**: 셀프호스트 단순성 원칙(2컨테이너)을 깨고 단일 장애점이 되므로, 무토큰 공개 URL 직접 연결 + Git 기반 공개 인덱스 레포 구독으로 대체했다.
4. **사이드바 관리자 강제 고정(개인 숨김 불가)**: 개인 작업 공간 자율성을 해치므로 팀 기본값 + 개인 자유 덮어쓰기 구조로 단순화했다.
5. **기존 수동 DB 플러그인 일괄 삭제 후 Git 재등록**: `oauth_client_id`, `assistant_equipments`, 즐겨찾기가 모두 끊기므로 슬러그 무중단 인계를 채택했다.

## 4. 후속 영향 및 운영 전환 절차

- **마이그레이션 불변**: `0001..0029`는 수정하지 않고 신규 멱등 SQL 마이그레이션 **`server/drizzle/0030_git_source_plugins_and_sidebar_prefs.sql`**을 추가한다.
- **문서·명세**: 상세 요구사항과 설계는 [spec.md](../specs/git-first-plugin-sources/spec.md) · [design.md](../specs/git-first-plugin-sources/design.md)에 둔다.
- **운영 반영 선행 조건**: 코드 구현은 토큰 없이 선행 가능하며, 운영 서버 Git 동기화 전환 전 대상 `haekii-studio` 저장소들에 표준 규격 파일을 반영해 `origin/main`에 푸시한다(비공개/조직 토큰·배포 키는 필요 시점에 별도 요청).
- **보류 항목 분리**: macOS 릴리스 러너 타임아웃 이슈 `#53`은 본 ADR 범위 밖에서 별도 처리한다.

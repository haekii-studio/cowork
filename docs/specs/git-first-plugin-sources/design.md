# Git 호스팅 코어 소스 · 읽기 전용 빌더 · 사이드바 노출 정책 구현 설계

- **관련 ADR**: [0021-git-first-plugin-sources-and-readonly-builder.md](../../adr/0021-git-first-plugin-sources-and-readonly-builder.md)
- **기능 명세**: [spec.md](spec.md)
- **상태**: 구현 완료 (ADR-0021 채택)
- **아키텍처 기준**: [server-nestjs.md](../../guides/server-nestjs.md) (11개 AST 경계 규칙 · 순수 `domain/` · 단방향 DAG)

## 1. 데이터베이스 스키마 (`server/drizzle/0030_git_source_plugins_and_sidebar_prefs.sql`)

기적용 마이그레이션(`0001..0029`)은 수정하지 않고, 신규 멱등 SQL 마이그레이션 `0030`을 추가합니다.

### 1.1 `git_connection_repos` 확장 (후보 필터링 · 진단 캐시)

- `activation_state text NOT NULL DEFAULT 'active' CHECK (activation_state IN ('candidate', 'active', 'disabled'))` (기존 행은 `'active'`, 스캔 신규 감지 행은 `'candidate'`, `enabled`와 동기화 유지)
- `plugin_count integer NOT NULL DEFAULT 0`
- `detected_manifests_json jsonb NOT NULL DEFAULT '[]'::jsonb` (감지된 파일 경로·플러그인 요약 목록)
- `diagnostics_json jsonb NOT NULL DEFAULT '[]'::jsonb` (규격·비밀키·충돌·`stdio` 안내 경고 목록)

### 1.2 `feed_sources` 확장 (무토큰 공개 URL · 공개 인덱스 레포)

- `source_kind text NOT NULL DEFAULT 'repo' CHECK (source_kind IN ('repo', 'index'))`
- `last_etag text`
- `poll_interval_seconds integer NOT NULL DEFAULT 300`
- `diagnostics_json jsonb NOT NULL DEFAULT '[]'::jsonb`
- `subscribed_entries_json jsonb NOT NULL DEFAULT '[]'::jsonb` (인덱스 레포 내 선언된 공개 플러그인 후보 목록)

### 1.3 `catalog_items` 확장 (읽기 전용 진단 출처)

- `source_commit_sha text`
- `source_last_synced_at timestamptz`
- `source_diagnostics_json jsonb NOT NULL DEFAULT '[]'::jsonb`

### 1.4 `app_installations` & `user_plugin_sidebar_prefs` (사이드바 노출·순서)

- `app_installations` 컬럼 추가 (`scope = 'org'` 행이 팀 기본값):
  - `sidebar_visible boolean NOT NULL DEFAULT TRUE`
  - `sidebar_order integer NOT NULL DEFAULT 100`
- 신규 테이블 `user_plugin_sidebar_prefs`:
  - `user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE`
  - `catalog_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE`
  - `hidden boolean` (`NULL` = 팀 기본값 따름)
  - `position integer` (`NULL` = 팀 기본 순서 따름)
  - `updated_at timestamptz NOT NULL DEFAULT NOW()`
  - `PRIMARY KEY (user_id, catalog_item_id)`

## 2. 백엔드 설계 (`server/src/modules/catalog/` · `messaging/`)

### 2.1 순수 도메인 (`domain/git-connection/`) — NestJS/Drizzle/`fs` 의존 0

- 기존 재사용: `git-connection.ts`, `git-connection-repo.ts`, `git-connection.repository.ts`, `git-host.client.port.ts`, `cowork-app-manifest.policy.ts`.
- **보강 `cowork-app-manifest.policy.ts`**:
  - `detectAppSecurityEscalation`: 기존 Origin 비교에 더해 **`launchUrl` · `mcpUrl` 전체 URL 변경**까지 재승인 사유로 검출.
- **신규 `plugin-repo-manifest.policy.ts`** (`.cowork-plugin/*` 전용 탐색):
  - `parsePluginRepoBundle(snapshot)`:
    - **`.cowork-plugin/marketplace.json`** 묶음 선언 시 1레포 = N플러그인 해석(경로 탈출 `..` 차단, 각 하위 `<source>/.cowork-plugin/plugin.json` 로드).
    - 단일 저장소 시 **`.cowork-plugin/plugin.json`**만 진입점으로 인정(없으면 `NO_COWORK_PLUGIN_MANIFEST` 진단 + 0개 플러그인). `skills`(생략 시 `skills/*/SKILL.md` · `.agents/skills/*/SKILL.md`), `mcp`/`mcpServers`(생략 시 `<pluginRoot>/.mcp.json`), `logo`/`icon`/`iconUrl`(상대 경로, 생략 시 `.cowork-plugin/logo.{png,svg,webp,jpg,jpeg,gif}` 자동 감지, 외부 URL), `app: { ... }` 중첩 또는 최상위 앱 UI/OAuth 필드 파싱.
    - `.mcp.json` 내 `http`/`sse` 서버는 `plugin_mcp_servers` 대상으로 정규화하고, `stdio` 전용 서버는 오류 없이 `diagnostics`에 `info` 안내로 추가.
    - 모든 텍스트/헤더에 `scanSecretsInText` 적용 → 적발 시 **원문을 결과 객체·로그에 남기지 않고** `{ severity: "error", code: "SECRET_DETECTED", path, label }` 진단만 반환하며 해당 스킬/헤더 반영 차단.
  - `parsePublicIndexManifest(rawJson)`: 공개 인덱스 저장소의 `.cowork-plugin/marketplace.json` 파싱(각 항목의 `repoUrl`은 공개 `http(s)` URL만 허용).
- **확장 `git-connection-repo.ts`**: `activationState`, `pluginCount`, `detectedManifests`, `diagnostics` 상태 전이 메서드 추가.

### 2.2 인프라 (`infrastructure/`)

- **복원·확장 `drizzle-git-connection.repository.ts`**: `git show 459fc1d^:...` 기반 복원 후 신규 컬럼(`activation_state`, `plugin_count`, `detected_manifests_json`, `diagnostics_json`) 매핑.
- **확장 `git-host.client.impl.ts`**:
  - 기존 보안 가드(SSRF · 메타데이터 IP 차단 · `redirect: "manual"` · `GIT_CONFIG_*` `http.extraHeader`) 100% 유지.
  - `fetchRepositoryAssets`가 `.cowork-plugin/plugin.json`, `.cowork-plugin/marketplace.json`, 선언된 `skills/`·`.agents/skills/`·`.mcp.json`, 상대 로고 파일(최대 4MB, realpath 심볼릭 링크 탈출 차단)을 탐색.
  - **후보 스캔(`scanRepositoryCandidates`)**: 저장소 트리 API(또는 얕은 클론 `--filter=blob:none` / `--depth 1`)로 `.cowork-plugin/plugin.json` 또는 `.cowork-plugin/marketplace.json` 존재 여부만 판별해 `candidate` 목록을 구성(그 외 저장소는 제외).
  - **무토큰 공개 클론(`fetchPublicRepositoryAssets`)**: 기존 `assertPublicHttpTarget` SSRF 가드 통과 후 인증 헤더 없이 클론.
- **복원·확장 `git-poll.runner.ts`**: `git show 459fc1d^:...` 기반 복원 + `feed_sources` 공개 소스/인덱스 폴링 통합. 저장소별 in-flight 락(중복 동기화 방지), `ETag`/SHA 비교, `COWORK_DISABLE_SCHEDULER=1` 및 `NODE_ENV=test` 비활성화.

### 2.3 애플리케이션 · API (`application/git-connection/` · `plugin/` · `app/` · `item/`)

- **신규 컨트롤러 `BuilderSourcesController` (`/api/v1/builder/sources`)**:
  - `GET /api/v1/builder/sources`: 연결 목록(1:N, 토큰 마스킹), 저장소(`candidate`/`active`/`disabled`), 공개 URL/인덱스 소스 통합 조회 (`apps.publish` 또는 `apps.approve`).
  - `POST /api/v1/builder/sources/connections/verify`: 실시간 연결 검증 (`apps.approve`).
  - `POST /api/v1/builder/sources/connections`: 다중 연결 생성 + 웹훅 시크릿 발급 (`apps.approve`).
  - `PATCH /api/v1/builder/sources/connections/:id`: 연결 수정 (Base URL 변경 시 새 토큰 필수, `apps.approve`).
  - `DELETE /api/v1/builder/sources/connections/:id`: 연결 소프트 삭제 (`apps.approve`, 연결된 기존 플러그인은 무중단 경고 표시).
  - `POST /api/v1/builder/sources/connections/:id/scan`: 규격 파일 보유 저장소 후보 스캔 (`apps.approve`).
  - `POST /api/v1/builder/sources/connections/:id/repos`: 후보 저장소 등록 (`apps.approve`).
  - `PATCH /api/v1/builder/sources/connections/:id/repos/:repoId`: 저장소 활성화/비활성화 (`apps.approve`, 활성화 시 자동 동기화).
  - `DELETE /api/v1/builder/sources/connections/:id/repos/:repoId`: 추적 저장소 제거 (`apps.approve`, 204).
  - `POST /api/v1/builder/sources/connections/:id/repos/:repoId/sync`: 개별 저장소 지금 동기화 (`apps.approve`).
  - `POST /api/v1/builder/sources/connections/:id/rotate-webhook`: 웹훅 시크릿 재발급 (`apps.approve`).
  - `POST /api/v1/builder/sources/public`: 공개 URL 1줄 직접 연결 또는 공개 인덱스 레포 구독 (`apps.approve`, 201).
  - `PATCH /api/v1/builder/sources/public/:slug`: 공개 소스 설정 수정 (`apps.approve`).
  - `POST /api/v1/builder/sources/public/:slug/sync`: 공개 소스 지금 동기화 (`apps.approve`).
  - `DELETE /api/v1/builder/sources/public/:slug`: 공개 소스 제거 (`apps.approve`, 204).
- **복원 `GitWebhookController` (`POST /api/v1/webhooks/git/:connectionId`)**: 기존 서명 검증(`X-Hub-Signature-256`, `X-Gitea-Signature`, `X-Gitlab-Token`) 그대로 유지, 비동기 동기화 트리거.
- **신규 `PluginSyncOrchestrator` (`git-connection/plugin-sync.service.ts`)**:
  - 클론·파싱·비밀키 스캔·상대 로고 래스터화/업로드는 트랜잭션 바깥에서 수행하고 DB 반영만 `tx.inWriteTx`로 짧게 묶는다.
  - **상대 로고 수집 (`CatalogMediaStoragePort`)**: SVG는 `sharp(buffer, { density: 192 }).resize(256, 256, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()`로 안전하게 PNG 변환하고 SHA-256(`spec._logoSha256`) 일치 시 기존 `/api/v1/catalog/media/...` URL을 재사용한다. 실패 시 `warning` 진단을 남기고 `iconUrl = null`로 동기화를 계속한다.
  - **슬러그 무중단 인계(Slug Handover)**: `source_repo_id + source_path` 일치 행을 우선 찾고, 없으면 `lower(slug)` 일치 활성 행(`source_repo_id IS NULL`)을 인계한다(2건 이상 중복이면 덮어쓰지 않고 진단 경고 기록). 인계 시 기존 `id`, `oauth_client_id`, `app_installations`, `assistant_equipments`, `user_app_favorites`, `user_plugin_sidebar_prefs`를 그대로 유지한다.
  - `plugin_skills` / `plugin_skill_files` / `plugin_mcp_servers`를 ADR-0018·ADR-0020 규격(`requires` 파싱 포함)으로 갱신.
  - 앱 보안 승격 감지 시 `pending_reapproval` + `pending_manifest_json`에 격리.
  - 개별 플러그인 진단용 `POST /api/v1/plugins/:slug/sync` (`apps.approve`) 지원.
- **사이드바 설정 API (`AppController` / `PluginController`)**:
  - `PATCH /api/v1/plugins/:slug/sidebar-default` (`apps.approve`): 팀 기본 `sidebar_visible` · `sidebar_order` 변경.
  - `PUT /api/v1/plugins/sidebar-default/order` (`apps.approve`): 팀 기본 사이드바 일괄 순서 저장 (`{ items: [{ slug, visible, order }] }`).
  - `PUT /api/v1/plugins/sidebar-prefs`: 현재 사용자의 `hidden` · `position` 덮어쓰기 저장(전체/부분 배열).
  - `DELETE /api/v1/plugins/sidebar-prefs/:slug`: 개인 덮어쓰기 삭제(팀 기본값 복귀, 204).
  - `DELETE /api/v1/plugins/sidebar-prefs`: 개인 사이드바 설정 전체 초기화(204).
  - `GET /api/v1/apps` / `GET /api/v1/plugins`: 팀 기본값 + 개인 덮어쓰기를 병합한 `sourceCommitSha`, `sourceLastSyncedAt`, `sourceDiagnostics`, `sourceRepoFullName`, `sourceWebUrl`, `sourceBranch`, `sourceConnectionId`, `sourcePublicSlug`, `effectiveSidebarVisible`, `effectiveSidebarOrder`, `sidebarHiddenByUser`, `sidebarPositionByUser`, `teamSidebarVisible`, `teamSidebarOrder` 반환.
- **수동 쓰기 API 폐지 (`410 Gone` · `PLUGIN_SOURCE_GIT_ONLY`)**:
  - `POST /api/v1/apps`, `PATCH /api/v1/apps/:slug`, `PATCH /api/v1/plugins/:slug`, `PUT/DELETE /api/v1/plugins/:slug/skill/file`, `POST /api/v1/catalog/items`, `PATCH /api/v1/catalog/items/:itemType/:slug`, `POST /api/v1/catalog/items/:itemType/:slug/revisions`
  - 안내 메시지: `"플러그인 생성·수정은 Git 저장소 동기화로만 가능합니다. /builder/sources에서 저장소를 연결해 주세요."`
  - *(주의: 지식베이스·온톨로지 제안 API와 런타임 설치/승인/에이전트 연결/MCP 도구 새로고침은 유지)*
- **온보딩 정책 (`messaging/domain/onboarding/onboarding-message.policy.ts`)**:
  - `buildBuilderHandoffGreeting`을 `/builder/sources` 연결·규격 파일 작성·민감정보 방지 안내 중심으로 전면 개편.

## 3. 프론트엔드 설계 (`client/apps/web/src/`)

- **사이드바 (`widgets/app-shell/builder-sidebar.tsx`)**: `홈` · `소스 연결`(`/builder/sources`) · `플러그인`(`/builder/plugins`) · `연결 테스트`(`/builder/tester`) + 개편 가이드 메뉴.
- **신규 화면 `/builder/sources` (`pages/_app/builder/sources.tsx`)**:
  - 섹션 1: Git 호스팅 1:N 연결 카드(추가/편집 아코디언, 실시간 검증, 사설망 토글, 웹훅 URL/시크릿 복사·재발급).
  - 섹션 2: 후보 저장소 스캔 & 수동 활성화 체크리스트(규격 감지 배지: `.cowork-plugin/marketplace.json`, `.cowork-plugin/plugin.json`, 경고 수).
  - 로고 미지정 플러그인은 하드코딩 파스텔 색 대신 라이트·다크 중립 토큰 타일(`bg-surface-lowered border border-surface`) + 도메인 Solar `duotone` 아이콘을 표시한다.
  - 섹션 3: 공개 URL 1줄 추가 · 공개 인덱스 레포 구독(무토큰).
  - 모든 폼·테이블·배지는 `@haekii-studio/ui-react` 컴포넌트 + `--hkui-sys-*` 토큰 + Solar 아이콘(`@/shared/ui/icon`)으로 조합.
- **개편 `/builder/plugins` (`pages/_app/builder/plugins/index.tsx`)**: `+ 새 플러그인`·`CreatePluginDialog`·수동 삭제 100% 제거. 출처 저장소·커밋 SHA·진단 경고 배지·`지금 동기화`·`/builder/sources` 이동 링크 제공.
- **전면 개편 `/builder/plugins/$slug` (`pages/_app/builder/plugins/$slug.tsx`)**: 1,843줄 편집 폼 폐지 → 읽기 전용 진단 뷰(`개요 · 원본`, `감지된 구성`, `진단 · 경고`, `에이전트 연결` 탭). 원본 `webUrl` 바로가기, `지금 동기화`, `연결 테스트`, 보안 승인/재승인 버튼 유지.
- **개편 `/plugins` (`pages/_app/plugins/index.tsx`)**:
  - `둘러보기 / 설치됨` `SegmentedControl` 폐지 → 단일 워크스페이스 목록.
  - 상단 권한자용 `공개 URL · 인덱스 추가` 버튼(모달 또는 `/builder/sources` 연동) + `사이드바 기본 순서` 설정 드로어.
- **개편 `workspace-sidebar.tsx`**:
  - 병합된 `effectiveSidebarVisible` · `effectiveSidebarOrder` 순으로 노출.
  - `플러그인 ⋮` 메뉴의 `둘러보기`/`설치됨` 제거 → 단일 `/plugins`, `내 사이드바 정리`, `팀 기본 노출 설정`(관리자), `에이전틱 빌더`.
  - 개인별 숨김/순서 이동 시 즉시 낙관적 갱신 + `PUT /api/v1/plugins/sidebar-prefs` 저장.
- **버그·잔재 정리**:
  - `client/apps/web/src/features/plugins/plugin-detail-tabs.ts` L103–L112: `plugin.files.length + 1` 폴백 삭제, 실제 `flags.skillCount`만 표기.
  - 구형 `plugin-bundle-members.tsx`, `plugin-bundle-types.ts` 및 dead `bundle`/`guide` 분기 정리(`builder-plugin-helpers.ts`, `builder-skill-section.tsx`, `plugin-skill-reader-dialog.tsx`, `plugin-skills-explorer.tsx`, `tester.tsx`, `plugins/$slug.tsx`, `agents_.$botId.tsx`, `status-badge.tsx`).
- **가이드 허브 개편 (`features/builder/docs-content.ts`, `docs/doc-sections.tsx`)**:
  - 초주니어·일반인 눈높이 4단계: 호스팅별 읽기 전용 토큰 발급 → `/builder/sources` 연결 → 규격 파일 최소 예시 → 민감정보 실수 방지 체크리스트.

## 4. 검증 계획

1. **도메인 단위 테스트 (`server/test/`)**:
   - `plugin-repo-manifest.policy.spec.ts`: `.cowork-plugin/plugin.json` & `.cowork-plugin/marketplace.json` 전용 탐색(비-Cowork `.claude-plugin/` 전용 저장소는 0개 + `NO_COWORK_PLUGIN_MANIFEST`), 상대 로고/자동 감지/경로 탈출 차단, `app: { ... }` 중첩/최상위, `.mcp.json`(`http`/`sse` 반영 + `stdio` 안내), 비밀키 차단(원문 비노출).
   - `git-sources-sync.spec.ts`: 다중 연결 CRUD, 후보 스캔·수동 활성화, 슬러그 무중단 인계, SVG→PNG 로고 래스터화 및 SHA-256 재사용, 심볼릭 링크 탈출 차단, 공개 URL/인덱스 동기화, 웹훅 HMAC 서명 검증, 수동 쓰기 API `410 Gone` 검증.
   - `cowork-app-manifest.policy.spec.ts`: `launchUrl` · `mcpUrl` 경로 변경 시 재승인 검출, Origin/스코프/권한 승격 검출.
2. **통합 테스트**:
   - `git-sources-sync.spec.ts`: 다중 연결 CRUD(Base URL 변경 시 토큰 필수), 후보 스캔·수동 활성화, 슬러그 무중단 인계(기존 `id`/`oauth_client_id`/`assistant_equipments` 보존, 중복 슬러그 경고), 공개 URL/인덱스 동기화, 웹훅 HMAC 서명 검증, 수동 쓰기 API `410 Gone` 검증.
   - `plugin-sidebar-prefs.spec.ts`: 팀 기본 노출/순서 + 개인 숨김/재정렬 병합 + 초기화 검증.
   - `architecture-boundary.spec.ts`: 11개 AST 경계 규칙 통과.
3. **프론트엔드 검증**:
   - `plugin-detail-tabs.spec.ts`(또는 기존 단위 테스트): 스킬 1개 + 파일 5개일 때 배지 `1` 확인.
   - `client/` `pnpm --filter @cowork/web check` (typecheck · lint · build) 및 `server/` `pnpm check` 통과.
   - 웹 수동 폼 잔재 grep 점검(`CreatePluginDialog`, `변경 저장` 폼, `둘러보기`, `설치됨` 탭).
4. **운영 전환 체크(별도 실행)**:
   - 대상 `haekii-studio` 저장소들에 규격 파일 반영·`origin/main` 푸시 → 운영 배포(`0030` 마이그레이션 적용) → `/builder/sources` 연결·후보 활성화 → 기존 슬러그(`haekii-dev`, `haekiiui`, `design-workspace`, `record-tail` 등) 무중단 인계 확인.

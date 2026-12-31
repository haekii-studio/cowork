# ADR-0023: 비비밀 프로젝트 폴더 표식 전환 및 프로젝트·OAuth 권한 정석화

- **상태**: 채택됨 (Accepted)
- **일자**: 2026-12-31
- **선행 ADR**:
  - [ADR-0002](0002-phase1-core-design.md) (§3의 비밀 `marker_token` 2차 방어를 본 ADR로 대체)

## 1. 배경

기존 전역 Remote MCP 2차 방어는 저장소 루트 `.cowork-project.json`에 비밀 토큰(`markerToken`)을 저장해 서버 `projects.marker_token`과 `timingSafeEqual`로 대조했다. 이 방식에는 다음 구조적 모순과 권한 공백이 있었다.

1. **보안과 협업 편의성 충돌**: `markerToken`이 비밀키로 취급되어 `.gitignore`에 넣어야 하므로, 팀원이 저장소를 클론할 때마다 매번 수동으로 파일을 받아야 했다. 반대로 Git에 커밋하면 비밀키의 의미가 사라진다.
2. **진짜 접근 통제와의 중복 및 공백**: 프로젝트 접근 통제는 본래 인증 주체(세션·PAT·OAuth)와 `project_members`·`allowedProjectIds`가 담당한다. 정작 `GET /api/v1/projects/:slug`, `GET /api/v1/projects/:slug/snippets`, `listProjects()`에는 `private` 프로젝트 멤버십 검사가 누락되어 있었고, 1차 방식인 `.mcp.json?project=<slug>`에서는 마커 검증을 생략했다.
3. **OAuth 2.1 범위 제한 부재와 스코프 비대칭**: OAuth 2.1 토큰은 `allowedProjectIds: null`로 고정되어 동의 화면에서 프로젝트 범위를 제한할 수 없었고, `cowork_init_project`의 `projects:write` 스코프 검사는 `authType === "pat"`일 때만 수행되어 `mcp:read`만 가진 OAuth 토큰도 신규 프로젝트를 생성할 수 있었다.

## 2. 결정

1. **1차 기본 경로 유지**: 프로젝트 로컬 무토큰 `.mcp.json?project=<slug>` + OAuth 2.1 브라우저 로그인을 기본 연결 방식으로 유지한다.
2. **비밀 `markerToken` 폐지 및 비비밀 폴더 표식 전환**:
   - `projects.marker_token` 컬럼과 `POST /api/v1/projects/:slug/rotate-marker` 엔드포인트를 폐지한다(`0031_non_secret_project_marker_and_oauth_project_scope.sql`).
   - 전역 MCP 2차 방어의 `.cowork-project.json`은 `{ "schemaVersion": 1, "project": "<slug>" }` 형태의 **비비밀 폴더 표식**(개인·타 폴더 오작동 방지 전용)으로 단순화한다. 사내 저장소는 Git에 커밋할 수 있으며 `.agents/context.lock.json`의 `project` 값도 함께 허용한다.
   - 기존 클라이언트가 전달하는 `markerToken` 인자 및 `x-cowork-project-marker` 헤더는 에러 없이 무시해 하위 호환을 유지한다.
   - `mcp_audit_logs.guard_mode` CHECK 제약의 `'marker_verified'` 값은 과거 감사 로그 호환성을 위해 유지하며, 의미는 "폴더 표식 검증"으로 통일한다.
3. **단일 프로젝트 접근 통제 일원화**:
   - `listProjects`, `getProjectBySlug`, `getSnippets`, `resolveAuthorizedProject`, `ensureProjectForOnboarding` 모두에서 동일한 접근 판정(`isActive`, `allowedProjectIds`, `member` 역할의 `private` 프로젝트 `project_members` 소속 검사)을 강제한다.
   - `ensureProjectForOnboarding`의 `projects:write` 스코프 검사를 PAT와 OAuth 2.1 모두에 적용한다.
4. **OAuth 2.1 프로젝트 단위 범위 제한 지원**:
   - `oauth_grants.allowed_project_ids uuid[]` 컬럼을 추가하고, 동의 화면(`/oauth/authorize`)에서 `mcp:read` 요청 시 "모든 허용 프로젝트" 또는 "선택한 프로젝트만"을 고를 수 있게 한다.
   - `McpGuardService`는 OAuth 토큰의 `allowedProjectIds`를 `null`로 고정하지 않고 grant에 저장된 범위를 그대로 반영한다.

## 3. 기각한 대안

- **비밀 `markerToken` 유지 + API 권한 패치만 적용**: API 유출은 막히지만, 팀원마다 `.cowork-project.json`을 수동 배포해야 하는 협업 마찰과 Git 커밋 vs 시크릿 보호 모순이 그대로 남는다.

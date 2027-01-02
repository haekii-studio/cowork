# Git 소스 동기화 · 카탈로그 조회 API · OAuth 스코프

## 1. 원본 정책 (`ADR-0021`)

플러그인·스킬·MCP 원본의 유일한 쓰기 경로는 **Git 호스팅 저장소**입니다. 수동 생성·수정·스냅샷 `publish` API는 `410 Gone (PLUGIN_SOURCE_GIT_ONLY)`을 반환합니다.

| 메서드 · 경로 | 스코프 | 설명 |
| --- | --- | --- |
| `GET /api/v1/catalog/items` | `catalog:read` | 카탈로그 항목 목록 조회 |
| `GET /api/v1/catalog/items/:itemType/:slug` | `catalog:read` | 항목 상세 조회 |
| `GET /api/v1/catalog/items/:itemType/:slug/revisions` | `catalog:read` | 동기화된 버전 이력 조회 |
| `GET /api/v1/catalog/skills/:slug/file` | `catalog:read` | 스킬 파일 메타·본문 조회 |
| `GET /api/v1/catalog/skills/:slug/file/raw` | `catalog:read` | 스킬 파일 원본 다운로드 |
| `POST /api/v1/catalog/items` | - | **폐지됨 (`410 Gone PLUGIN_SOURCE_GIT_ONLY`)** |
| `PATCH /api/v1/catalog/items/:itemType/:slug` | - | **폐지됨 (`410 Gone PLUGIN_SOURCE_GIT_ONLY`)** |
| `POST /api/v1/catalog/items/:itemType/:slug/revisions` | - | **폐지됨 (`410 Gone PLUGIN_SOURCE_GIT_ONLY`)** |

## 2. Git 호스팅 · 공개 인덱스 동기화

- 관리자 `/builder/sources`에서 GitHub · GitLab · Gitea(1:N 다중 연결) 또는 무토큰 공개 저장소 URL을 연결합니다.
- `.fellow-plugin/plugin.json` 또는 `.fellow-plugin/marketplace.json`(레거시 `.cowork-plugin/*` 폴백 지원)이 감지된 저장소만 후보로 노출되며, 수동 활성화 후 자동 폴링(기본 300초)·웹훅·수동 `지금 동기화`로 반영됩니다.

## 3. 주요 OAuth 2.0 스코프

| 스코프 | 허용 범위 |
| --- | --- |
| `identity:read` | 내 프로필 및 역할 조회 |
| `org:read` | 멤버 목록 및 팀 구조 조회 |
| `notifications:write` | 워크스페이스 알림 발송 |
| `files:read` / `files:write` | 앱 슬러그 격리 CAS 파일 읽기·쓰기 |
| `ontology:read` / `ontology:propose` / `ontology:write` | 지식베이스 조회 · 초안 제안 · 즉시 생성/수정/교체 |
| `projects:write` | 새 저장소 프로젝트 온보딩 · 등록 |
| `calendar:write` | 외부 일정 ID 기준 캘린더 등록·수정·삭제 |
| `catalog:read` | 플러그인·스킬 카탈로그 조회 |
| `mcp:read` | Remote MCP(`/mcp`) 연결 |

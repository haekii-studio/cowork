# 카탈로그 스냅샷 publish API · 공식 구독 · OAuth 스코프

## 1. 카탈로그 · 스냅샷 배포 API

모든 쓰기 요청은 `catalog:write` 권한이 필요합니다.

| 메서드 · 경로 | 스코프 | 설명 |
| --- | --- | --- |
| `GET /api/v1/catalog/items` | `catalog:read` | 카탈로그 항목 목록 조회 |
| `GET /api/v1/catalog/items/:itemType/:slug` | `catalog:read` | 항목 상세 조회 |
| `POST /api/v1/catalog/items` | `catalog:write` | 새 항목 등록 |
| `PATCH /api/v1/catalog/items/:itemType/:slug` | `catalog:write` | 항목 메타데이터 수정 |
| `DELETE /api/v1/catalog/items/:itemType/:slug` | `catalog:write` | 항목 삭제 |
| `GET /api/v1/catalog/items/:itemType/:slug/revisions` | `catalog:read` | 발행된 스냅샷 버전 이력 조회 |
| `POST /api/v1/catalog/items/:itemType/:slug/revisions` | `catalog:write` | 가이드·스킬·플러그인 새 버전 스냅샷 `publish` |
| `GET /api/v1/catalog/skills/:slug/file` | `catalog:read` | 스킬 파일 메타·본문 조회 |
| `GET /api/v1/catalog/skills/:slug/file/raw` | `catalog:read` | 스킬 파일 원본 다운로드 |

## 2. 공식 카탈로그 URL 선택 슬롯 (토큰 불필요)

- 환경 변수: `COWORK_OFFICIAL_CATALOG_URL` (비워 두면 비활성, 네트워크 실패 시 서버 부팅에 영향 없음)
- `GET /api/v1/catalog/official/status`: 구독 상태 조회
- `POST /api/v1/catalog/official/sync`: 공식 카탈로그 수동 동기화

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
| `catalog:read` / `catalog:write` | 플러그인·스킬 카탈로그 조회 · 스냅샷 배포 |
| `mcp:read` | Remote MCP(`/mcp`) 연결 |

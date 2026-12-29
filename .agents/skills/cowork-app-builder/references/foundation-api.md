# Cowork 5대 Foundation API · OAuth 엔드포인트

모든 Foundation API는 `Authorization: Bearer <accessToken>`과 해당 OAuth 스코프를 요구합니다.

## 1. 5대 Foundation API

| 영역 | 메서드 · 경로 | 필수 스코프 | 설명 |
| --- | --- | --- | --- |
| 조직 | `GET /api/v1/foundation/org` | `org:read` | 워크스페이스 기본 정보 조회 |
| 조직 | `GET /api/v1/foundation/org/members` | `org:read` | 멤버 목록 조회 |
| 조직 | `GET /api/v1/foundation/org/teams` | `org:read` | 팀 구조 조회 |
| 알림 | `POST /api/v1/foundation/notifications` | `notifications:write` | 대상 멤버/팀에 워크스페이스 알림 발송 (`deepLinkPath` 상대 경로) |
| 파일 CAS | `POST /api/v1/foundation/files` | `files:write` | 앱 슬러그 격리 CAS 파일 업로드 |
| 파일 CAS | `GET /api/v1/foundation/files` | `files:read` | 업로드된 파일 목록 조회 |
| 파일 CAS | `GET /api/v1/foundation/files/:id` | `files:read` | 파일 메타데이터 조회 |
| 파일 CAS | `GET /api/v1/foundation/files/:id/raw` | `files:read` | 파일 바이너리 스트림 조회 |
| 파일 CAS | `DELETE /api/v1/foundation/files/:id` | `files:write` | 파일 삭제 |
| 지식베이스 | `GET /api/v1/foundation/ontology/entities` | `ontology:read` | 지식베이스 항목 목록 조회 |
| 지식베이스 | `GET /api/v1/foundation/ontology/entities/:entityKey` | `ontology:read` | 지식베이스 단건 상세 조회 |
| 캘린더 | `PUT /api/v1/foundation/calendar/events/:externalId` | `calendar:write` | 외부 일정 ID 기준 멱등 등록·수정 |
| 캘린더 | `DELETE /api/v1/foundation/calendar/events/:externalId` | `calendar:write` | 외부 일정 ID 기준 삭제 |

## 2. OAuth 2.0 / PKCE · 메타데이터 엔드포인트

| 메서드 · 경로 | 용도 |
| --- | --- |
| `GET /.well-known/oauth-authorization-server` | 인가 서버 메타데이터 |
| `GET /.well-known/oauth-protected-resource` | 보호 리소스 메타데이터 |
| `GET /.well-known/oauth-protected-resource/mcp` | Remote MCP 보호 리소스 메타데이터 |
| `POST /oauth/register` | 동적 클라이언트 등록 |
| `POST /oauth/token` | OAuth 토큰 발급/갱신 |
| `POST /oauth/revoke` | 토큰 폐기 |
| `POST /api/v1/oauth/token` | 인앱 PKCE 인가 코드 → `accessToken` 교환 |
| `GET /api/v1/oauth/userinfo` | 현재 사용자 `{ iss, sub, email, displayName, role, groups }` 조회 |

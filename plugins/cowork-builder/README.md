# Cowork 빌더 플러그인 (`plugins/cowork-builder`)

Cowork 워크스페이스 **안에서 동작하는 미니앱·MCP 커넥터·통합 플러그인(`app+skill`)**을 만들 때만 기본 `cowork` 플러그인에 추가로 설치하는 선택 플러그인입니다.

일반 제품 저장소에서 팀 지식·규칙만 참고할 때는 `plugins/cowork` 기본 플러그인만 사용하세요.

## 포함 스킬 (3종)

| 스킬 | 역할 |
| --- | --- |
| `cowork-app-builder` | Tier 1(무인증) · Tier 2(OAuth 2.0 PKCE SSO + 5대 Foundation API) 인앱 미니앱 설계·구현 |
| `cowork-plugin-packaging` | 통합 플러그인(`app+skill`), MCP 커넥터, `.cowork-plugin/*` 매니페스트 작성 및 Git 호스팅(`/builder/sources`) 동기화 규격 |
| `cowork-builder-test` | 도구 스키마·응답 테스트 엔드포인트(`/api/v1/builder/plugins/:slug/*`) 및 보안 체크리스트 검증 |

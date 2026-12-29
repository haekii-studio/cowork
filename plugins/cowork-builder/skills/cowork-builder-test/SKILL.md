---
name: cowork-builder-test
description: "작성한 Cowork 미니앱·MCP 커넥터·통합 플러그인의 도구 스키마 검증, 테스트 호출(/api/v1/builder/plugins/:slug/*), 보안 체크리스트 점검을 수행할 때 사용한다."
---

# Cowork 플러그인 테스트 · 보안 검증 (`cowork-builder-test`)

새로 만들거나 수정한 미니앱·MCP 커넥터·통합 플러그인을 팀에 공개하기 전에 도구 응답과 보안 경계를 점검합니다.

## 1. 도구 스키마 · 실행 테스트

| 단계 | 엔드포인트 | 확인 사항 |
| --- | --- | --- |
| 1. 도구 목록 확인 | `GET /api/v1/builder/plugins/:slug/tools` | 모든 도구 이름·설명·입력 JSON 스키마가 정확한가? |
| 2. 단건 호출 테스트 | `POST /api/v1/builder/plugins/:slug/test` | 정상 입력, 누락 입력, 권한 거부 시 에러 메시지가 명확한가? |

- Cowork 내장 기본 도구를 기준선으로 점검할 때는 슬러그 `_cowork`를 사용합니다.
- 쓰기 도구가 있는 경우 반드시 `ask_write` 권한 모드에서 승인 카드가 뜨는지 함께 확인합니다.

## 2. 배포 전 보안 체크리스트 (5항목)

1. **`event.origin` 고정 검증**: `postMessage` 수신 핸들러에서 실제 워크스페이스 Origin과 정확히 일치하는지 검사합니다.
2. **최소 스코프**: 실제로 호출하는 Foundation API 스코프만 요청합니다.
3. **PKCE(S256) · 무쿠키**: 서드파티 쿠키 없이 `Authorization: Bearer <accessToken>`을 사용합니다.
4. **상대 경로 딥링크**: `deepLinkPath`는 `/`로 시작하는 상대 경로만 허용합니다.
5. **시크릿 비노출**: `clientSecret`, API 키, Bearer 토큰이 클라이언트 번들·`README`·커밋·테스트 로그에 남지 않습니다.

## 3. 완료 기준

- 도구 목록·단건 테스트가 예상 응답을 반환하는가?
- 보안 체크리스트 5항목 중 미통과 항목이 0건인가?
- 통과하지 못한 항목은 수정 후 재검증하고 결과를 짧게 기록했는가?

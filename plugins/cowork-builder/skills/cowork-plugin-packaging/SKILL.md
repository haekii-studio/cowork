---
name: cowork-plugin-packaging
description: "Cowork 팀 전용 통합 플러그인(app+skill), MCP 커넥터, 가이드·스킬 패키지를 설계하고 로컬·Git 원본에서 스냅샷 publish(ADR-0016)할 때 사용한다."
---

# Cowork 플러그인 패키징 · 스냅샷 배포 (`cowork-plugin-packaging`)

Cowork 코어는 외부 Git 저장소에 직접 연결되지 않습니다. 수정 원본은 로컬·Git 저장소에 두고, Cowork 에이전틱 빌더에는 버전 스냅샷과 CAS 파일을 `publish`합니다.

## 1. 플러그인 3유형과 통합 패키지

| 유형 | 역할 | 권장 조합 |
| --- | --- | --- |
| **앱 · 화면** | 외부 웹 제품을 사이드바에 연결하고 OAuth 2.0 PKCE SSO로 연동 | 단독 또는 `app + skill` 통합 |
| **MCP 커넥터** | Streamable HTTP / SSE 엔드포인트를 연결해 에이전트에 도구 노출 | 도구 사용법 스킬과 함께 묶기 권장 |
| **스킬 · 지침** | 마크다운 절차서(`SKILL.md`, `references/*`)와 팀 가이드를 스냅샷 배포 | 에이전트·로컬 작업 공용 |

- 하나의 제품이 화면과 스킬을 모두 제공하면 별도 항목으로 쪼개지 않고 **통합 플러그인(`app + skill`)**으로 묶어 설치·권한을 한 번에 관리합니다.

## 2. 단일 스냅샷 배포(`publish`) 절차

1. 로컬 또는 Git 저장소에서 `docs/guides/*`, `SKILL.md`, `references/*`를 수정·리뷰합니다.
2. 버전 번호를 올린 뒤 `POST /api/v1/catalog/items/:itemType/:slug/revisions`로 새 버전 스냅샷을 `publish`합니다(`catalog:write` · `knowledge.write` 권한 필요).
3. 웹 에이전틱 빌더에서는 발행된 버전과 내용 확인, 연결 테스트, 권한 모드 및 에이전트 연결만 관리합니다.
4. 공식 카탈로그 구독 및 전체 API·스코프 표는 [publish-and-scopes.md](references/publish-and-scopes.md)를 확인합니다.

## 3. 에이전트 권한 모드 3종 선택 기준

| 모드 | 동작 | 권장 대상 |
| --- | --- | --- |
| `read_only` | 읽기 전용 도구만 허용, 쓰기 호출 차단 | 지식 조회·현황 확인용 |
| `ask_write` | 쓰기 도구는 대화방 승인 카드를 거쳐 실행 (**기본 권장**) | 알림 발송·일정 등록·문서 제안 |
| `auto_allow` | 연결된 에이전트가 도구 즉시 실행 | 멱등적이고 부작용이 없는 내부 자동화 |

## 4. 완료 점검

- 수정 원본이 로컬·Git에 남아 있고, 웹에서 임의로 덮어쓰지 않는 단일 흐름을 지켰는가?
- 에이전트 기본 권한 모드를 불필요하게 `auto_allow`로 두지 않았는가?
- 배포 토큰·시크릿 원문이 저장소 파일이나 로그에 남지 않았는가?

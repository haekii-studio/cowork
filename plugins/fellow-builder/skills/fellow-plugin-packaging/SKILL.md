---
name: fellow-plugin-packaging
description: "Fellow 팀 전용 통합 플러그인(app+skill), MCP 커넥터, 가이드·스킬 패키지를 .fellow-plugin/* 규격으로 설계하고 Git 호스팅(/builder/sources, ADR-0021)에 연결·동기화할 때 사용한다."
---

# Fellow 플러그인 패키징 · Git 소스 동기화 (`fellow-plugin-packaging`)

플러그인의 단일 원본은 **Git 호스팅 저장소**입니다(`ADR-0021`). 웹 수동 생성·수정·스냅샷 `publish` API는 폐지되어 `410 Gone (PLUGIN_SOURCE_GIT_ONLY)`을 반환합니다.

## 1. 플러그인 3유형과 통합 패키지

| 유형 | 역할 | 권장 조합 |
| --- | --- | --- |
| **앱 · 화면** | 외부 웹 제품을 사이드바에 연결하고 OAuth 2.0 PKCE SSO로 연동 | 단독 또는 `app + skill` 통합 |
| **MCP 커넥터** | Streamable HTTP / SSE 엔드포인트를 연결해 에이전트에 도구 노출 | 도구 사용법 스킬과 함께 묶기 권장 |
| **스킬 · 지침** | 마크다운 절차서(`SKILL.md`, `references/*`)와 팀 가이드를 동기화 | 에이전트·로컬 작업 공용 |

- 하나의 제품이 화면과 스킬을 모두 제공하면 별도 항목으로 쪼개지 않고 **통합 플러그인(`app + skill`)**으로 묶어 설치·권한을 한 번에 관리합니다.

## 2. Git 소스 단일 동기화 절차 (`ADR-0021`)

1. 저장소 안에 `.fellow-plugin/plugin.json`(단일 플러그인) 또는 `.fellow-plugin/marketplace.json`(다중 플러그인 묶음·공개 인덱스)을 작성합니다. (레거시 `.cowork-plugin/*`도 하위 호환 폴백으로 인식됩니다.)
2. `skills/*/SKILL.md`, `.mcp.json`, `./assets/logo.{png,svg,webp}`를 단일 원본으로 커밋·푸시합니다.
3. Fellow `/builder/sources`에서 Git 호스팅 연결(GitHub · GitLab · Gitea) 또는 공개 저장소 URL을 추가한 뒤, 감지된 후보 저장소를 활성화합니다.
4. `/builder/plugins/$slug`는 읽기 전용 진단 뷰입니다. 설치·보안 승인/재승인·에이전트 연결·권한 모드·`지금 동기화`만 웹에서 운영합니다.
5. API·스코프 상세는 [publish-and-scopes.md](references/publish-and-scopes.md)를 확인합니다.

## 3. 에이전트 권한 모드 3종 선택 기준

| 모드 | 동작 | 권장 대상 |
| --- | --- | --- |
| `read_only` | 읽기 전용 도구만 허용, 쓰기 호출 차단 | 지식 조회·현황 확인용 |
| `ask_write` | 쓰기 도구는 대화방 승인 카드를 거쳐 실행 (**기본 권장**) | 알림 발송·일정 등록·문서 제안 |
| `auto_allow` | 연결된 에이전트가 도구 즉시 실행 | 멱등적이고 부작용이 없는 내부 자동화 |

## 4. 완료 점검

- 수정 원본이 Git 저장소에 있고 `.fellow-plugin/plugin.json` 또는 `.fellow-plugin/marketplace.json`이 올바른가?
- 에이전트 기본 권한 모드를 불필요하게 `auto_allow`로 두지 않았는가?
- 배포 토큰·시크릿 원문이 저장소 파일이나 로그에 남지 않았는가?

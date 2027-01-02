---
name: fellow
description: "Fellow 워크스페이스 Remote MCP(/mcp) 연결, 프로젝트 폴더 격리 설정, fellow_init_project 온보딩, 어떤 Fellow 스킬(knowledge · context-sync · catalog)을 써야 할지 안내할 때 사용한다."
---

# Fellow 기본 연결 · 온보딩 (`fellow`)

일반 제품 저장소에서 Fellow 워크스페이스의 지식베이스·규칙·스킬·카탈로그를 **폴더 단위로 안전하게 격리 연결**하는 진입점 스킬입니다.

## 0. 연결 상태 먼저 확인

1. 현재 프로젝트에 `.mcp.json`(프로젝트 로컬 MCP) 또는 전역 Fellow MCP 연결이 있는지 확인합니다.
2. 기본 인증은 **OAuth 2.1 원클릭 브라우저 로그인**입니다. 에이전틱 빌더에게 PAT 발급, 환경 변수 등록, 터미널 명령어 복붙을 기본으로 요구하지 않습니다.
3. `.agents/context.lock.json` 또는 `.fellow-project.json`(레거시 `.cowork-project.json`)이 있으면 해당 비비밀 `project` 슬러그를 `project_context` 인자로 전달합니다.
4. 연결 정보가 없으면 [connection-setup.md](references/connection-setup.md)를 열고, 토큰 없는 OAuth 2.1 URL만 설정한 뒤 브라우저 로그인 승인을 안내합니다.

## 1. 프로젝트 폴더 격리 4원칙

1. **폴더별 파일 격리**: `.mcp.json`, `AGENTS.md`, `.agents/`를 현재 프로젝트 폴더 안에만 둡니다.
2. **Git 제외 보호**: `.gitignore`에 `.mcp.json`과 도구별 스킬 심링크(`.claude/skills/`, `.cursor/skills/`, `.codex/skills/`)를 반드시 추가합니다. 비비밀 폴더 표식인 `.fellow-project.json`(`{ "schemaVersion": 1, "project": "<slug>" }`)은 사내 저장소에 커밋할 수 있습니다.
3. **무토큰 기본 · 시크릿 비저장**: 기본 연결은 OAuth 2.1 URL만 기록합니다. CI·헤드리스 등 예외로 PAT를 쓸 때도 파일·답변·커밋에 토큰 원문을 절대 적지 않고 환경변수 이름(`${FELLOW_TOKEN}`)만 사용합니다.
4. **자동 호출 금지**: 사용자가 명시적으로 `"Fellow로 온보딩해 줘"`라고 요청하기 전에는 개인·외부 저장소에서 `fellow_init_project`를 호출하지 않습니다.

## 2. 새·기존 저장소 온보딩 절차 (`fellow_init_project`)

사용자가 현재 저장소의 Fellow 온보딩을 명시적으로 요청했을 때만 순서대로 수행합니다.

1. 저장소의 프레임워크·주요 파일(`package.json`, `tsconfig.json`, `server/`, `web/`, `Dockerfile` 등)을 빠르게 파악합니다.
2. `fellow_init_project`를 호출해 프로젝트를 등록(또는 기존 조회)합니다.
   - 인자: `slug`, `name`, `repo_slug?`, `visibility?`, `stacks?`, `files?`, `keywords?`
3. 반환된 추천 목록을 사용자에게 짧게 보여 주고, 선택한 `canonicalKey`를 `fellow_pull_context`로 `.agents/skills/`와 `docs/guides/`에 배치합니다.
4. Claude Code 등 별도 스킬 경로를 쓰는 도구를 위해 `.claude/skills/<slug>` → `.agents/skills/<slug>` 심링크(Git 제외)를 연결합니다.
5. `fellow_check_drift`로 초기 동기화 상태를 검증하고 마칩니다.

## 3. 작업별 하위 스킬 라우팅

| 사용자 요청 · 작업 | 이동할 스킬 |
| --- | --- |
| 팀 제품·도메인·정책·용어 조회, 변경 자동 제안, 저장소 스캔 | `knowledge` |
| `.agents/context.lock.json` 기준 규칙·스킬 채택, 드리프트 검진, 프리징, 역기여 | `context-sync` |
| 승인된 가이드·스킬·MCP 명세·번들 검색 및 파일 열람 | `catalog` |
| Fellow 안에서 실행되는 미니앱·통합 플러그인(`app+skill`) 제작 | `fellow-builder` 플러그인 추가 설치 |

## 4. 완료 기준

- `.gitignore`에 `.mcp.json`과 도구별 임시 스킬 링크 경로가 포함되어 있는가?
- 파일·커밋·응답에 토큰 원문이 남아 있지 않은가?
- 온보딩 수행 시 `fellow_check_drift` 결과까지 확인했는가?

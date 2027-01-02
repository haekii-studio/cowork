# @fellow/cli

`fellow`는 Fellow의 **표준 Skill · Rule · MCP 배포**와 **지식베이스(Ontology) HTTP 클라이언트**를 제공하는 독립 CLI 패키지입니다. ([ADR-0026](../docs/adr/0026-fellow-standard-context-platform-and-cli.md))

- `server/` 및 `client/` 소스를 직접 import하지 않고 HTTP API 계약으로만 통신합니다.
- OAuth 2.1 PKCE 토큰 및 PAT는 OS 키체인(Windows DPAPI / macOS Keychain / Linux `secret-tool`)에 저장하며 원문을 화면에 출력하지 않습니다.
- 모든 명령은 `-o json` 구조화 출력과 닫힌 에러 코드 체계를 지원합니다.

## 설치 및 검증

Node.js 24 이상과 `pnpm`이 필요합니다.

```bash
cd cli
pnpm install
pnpm check
```

## 빠른 시작

```bash
# 1. 프로젝트 락파일(.fellow/lock.json) 초기화
fellow init --project my-app --url https://fellow.example.com

# 2. 로그인 (.fellow/lock.json의 serverUrl 자동 감지)
fellow login
# 또는 CI / 비대화형 PAT 로그인
fellow login --token <PAT>

# 3. 표준 자산 설치 및 도구별 네이티브 자동 배치
fellow install skill.code-review rule.server-nestjs mcp.github

# 4. CI 드리프트 검사 (파일 미수정)
fellow pull --frozen -o json

# 5. 로컬 원천 자산 직접 발행 / 개선안 역기여
fellow publish ./skills/my-skill --changelog "초기 발행"
fellow propose ./skills/my-skill --summary "예외 처리 가이드 보강"
```

## 주요 명령어

| 명령어 | 설명 |
| --- | --- |
| `fellow init [--project <slug>] [--url <url>] [--targets <list>]` | `.fellow/lock.json` 비비밀 메타데이터 초기화 |
| `fellow install <keys...> [--targets <list>]` | Skill · Rule · MCP 다운로드(CAS 캐시) 및 네이티브 자동 배치 |
| `fellow pull [--frozen] [--remote]` | `tracked` 자산 재동기화 또는 드리프트 결정론적 차단(`--frozen`) |
| `fellow drift` | 로컬 해시와 서버 최신 버전 드리프트 검진 |
| `fellow publish <path>` | 로컬 원천 `SKILL.md` 패키지 또는 `.md` 규칙 직접 발행 |
| `fellow propose <path> --summary <text>` | 개선안을 카탈로그 승인 큐에 역기여 제안 |
| `fellow login [--url <url>] [--profile <name>] [--token <pat>]` | OAuth 2.1 PKCE 또는 PAT 로그인 |
| `fellow logout [--profile <name>]` | 토큰 폐기 및 키체인 삭제 |
| `fellow whoami` / `fellow profile list` / `fellow profile use <name>` | 계정 확인 및 멀티 워크스페이스 프로필 전환 |
| `fellow kb pinned` / `search` / `get` / `propose` | 팀 지식베이스 조회 및 변경 제안 |

## 도구별 네이티브 배치 어댑터

- **Antigravity**: `.agents/skills/<slug>/` (단일 원본)
- **Claude Code**: `.claude/skills/<slug>` 심링크(Windows 정션) + `.mcp.json` 병합
- **Cursor**: `.cursor/skills/<slug>` 심링크(Windows 정션) + `.cursor/rules/fellow-<slug>.mdc` + `.cursor/mcp.json` 병합
- **Codex**: `.codex/skills/<slug>` 심링크(Windows 정션) + `AGENTS.md` 초압축 관리 블록(`<!-- managed:context:start -->`)
- **MCP**: `.mcp.json` 기존 수동 설정 보존 병합

## 에러 코드 계약 (`-o json`)

실패 시 stdout에 `{ "ok": false, "error": { "code", "message", "hint?", "details?" } }`를 출력합니다.

- `E_AUTH_REQUIRED`: 인증 토큰 누락·만료
- `E_INTERACTION_REQUIRED`: 비대화형 환경에서 브라우저 로그인/서버 URL 필요
- `E_DRIFT_DETECTED`: `pull --frozen` 드리프트·누락·불일치 감지
- `E_PERMISSION_DENIED`: 권한 또는 프로젝트 접근 거부 (`403`)
- `E_GIT_SOURCE_PROTECTED`: Git 연결 자산 직접 덮어쓰기 차단 (`410`)
- `E_NOT_FOUND`: 경로·항목·락파일 부재 (`404`)
- `E_VALIDATION_FAILED`: 입력·형식·상태 검증 실패

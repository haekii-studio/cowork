# @fellow/cli

`fellow`는 Fellow의 **XState v5 워크플로우 하네스**와 **지식베이스 HTTP 클라이언트**를 하나로 제공하는 독립 CLI 패키지입니다.

- `server/` 및 `client/` 소스를 직접 import하지 않고 HTTP API 계약으로만 통신합니다.
- 네이티브 C++ 애드온·LLM SDK·로컬 DB 의존성이 없습니다.
- OAuth 토큰 및 PAT는 OS 키체인(Windows DPAPI / macOS Keychain / Linux `secret-tool`)에 보관하며 화면에 원문을 출력하지 않습니다.

## 설치 및 빌드

Node.js 24 이상과 `pnpm`이 필요합니다.

```bash
cd cli
pnpm install
pnpm build
pnpm check
```

## 빠른 시작

```bash
# 1. 저장소 초기화 (AGENTS.md 5줄 블록, .fellow/config.yml, Git 훅)
fellow init --hooks githooks

# 2. 워크플로우 시작
fellow start builtin:spec-and-decision

# 3. 다음 단계 전이 (필요 시 --scope, --evidence JSON 전달)
fellow next

# 4. 가드 검증 및 완료 전이
fellow verify

# 5. 현재 상태 확인
fellow status
```

사소한 수동 수정이 필요할 때는 `--quick` 모드로 시작하거나 커밋 시 `FELLOW_SKIP_HOOK=1`을 사용할 수 있습니다.

## 주요 명령어

| 명령어 | 설명 |
| --- | --- |
| `fellow init [--hooks lefthook\|githooks] [--pack <ref>]` | 진입 블록(`AGENTS.md`), `.fellow/config.yml`, pre-commit 훅 설정 |
| `fellow start <pack> [--quick]` | 팩 기반 XState 워크플로우 시작 |
| `fellow next [event] [--scope <s>] [--evidence <json>]` | 이벤트 기반 상태 전이 및 가이드 주입 |
| `fellow verify [--skip-commands]` | 가드 검증 실행 및 통과 시 최종 상태 전이 |
| `fellow status [--json]` | 현재 상태·가드 결과·전이 이력 조회 |
| `fellow hook pre-commit` | 완료 여부(`isFinal` / `quickMode`) 검증 |
| `fellow login [--url <url>] [--profile <name>] [--token <pat>]` | OAuth 2.1 PKCE 브라우저 로그인 또는 PAT 저장 |
| `fellow logout [--profile <name>]` | 토큰 폐기 및 키체인 삭제 |
| `fellow whoami [--profile <name>] [--json]` | 현재 프로필 및 사용자 정보 확인 |
| `fellow profile list` / `fellow profile use <name>` | 멀티 워크스페이스 프로필 조회·전환 |
| `fellow kb pinned [--profile <name>] [--json]` | 핵심(pinned) 지식 요약 조회 |
| `fellow kb search [q] [--namespace <ns>]` | 지식베이스 검색 |
| `fellow kb get <entityKey> [--impact]` | 항목 상세·관계·영향도 조회 |
| `fellow kb propose <entityKey> --domain <g> --patch <json> --reason <text>` | 지식 변경 제안 등록 |

## 멀티 워크스페이스 로그인

```bash
fellow login --url https://fellow.example.com --profile work
fellow login --url http://localhost:3000 --profile local --token <PAT>
fellow profile list
fellow profile use work
```

환경변수 우선순위:

- `FELLOW_TOKEN`: 키체인보다 우선 적용되는 일회성 Bearer 토큰
- `FELLOW_CONFIG_DIR`: 기본 `~/.fellow` 대신 사용할 설정 디렉터리
- `FELLOW_PROFILE`: 기본 프로필 대신 사용할 프로필 이름
- `FELLOW_TOKEN_STORE_MODE=file`: 격리 테스트용 0600 파일 저장소 모드

## 팩 구조

워크플로우 팩은 `flow.yml`(XState v5 선언형 상태 머신)과 `guides/`, `templates/`, `guards/` 디렉터리로 구성됩니다. 우선순위는 **공개 기준 < 비공개·사내 기준 < 저장소 `localOverrides`** 순입니다.

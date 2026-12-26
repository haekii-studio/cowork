# ADR-0012: Co-op 데스크톱 앱(`client/` 워크스페이스) · 다중 호스트 · 로컬 프로바이더 3종

## 맥락

[ADR-0001](./0001-architecture-baseline.md)에서 Post-MVP로 예고했던 데스크톱 앱이 구체화되면서 다음 요구사항이 확정되었다.

1. **다중 Co-op 호스트 연결**: 한 개발자가 여러 조직(예: A사 Co-op 서버, B사 Co-op 서버)의 셀프호스트 인스턴스를 하나의 앱에서 등록·전환하고 비활성 호스트 알림까지 수신해야 한다.
2. **로컬 프로바이더 직접 실행**: 브라우저(HTTPS Mixed Content · CORS · 로컬 프로세스 실행 제약)에서는 불가능한 로컬 CLI 에이전트(**Claude · Codex · Antigravity**) 연결과 로컬 MCP 자동 탐색을 제공해야 한다.
3. **UI 단일 원본 유지 및 추후 모바일 확장**: 현재 `web/` UI 소스코드를 중복 없이 Electron 데스크톱 앱과 추후 Capacitor(Android · iOS) 앱에서 재사용해야 한다.
4. **클라이언트 워크스페이스 명칭 정합성**: 조직 표준(`haekii-studio/agents` `v0.3.1` `vibe` · `agent-context`)이 웹 전용은 `web/`, 웹과 데스크톱·모바일이 공존하는 멀티 플랫폼은 `client/` 대칭 구조를 채택했다.

## 결정

### 1. `client/` 멀티 플랫폼 워크스페이스 승격

- `web/`을 `client/apps/web/`으로 히스토리 보존 이동(`git mv`)하고, `client/`를 단일 `pnpm workspace` 루트로 승격한다.
  - `client/apps/web/` (`@coop/web`): 기존 React 19 + Vite + Haekii UI v2 단일 UI 원본. 웹/PWA 빌드(`build`)와 앱 내장용 빌드(`build:app`, `VitePWA` 비활성화)를 모두 생성한다.
  - `client/apps/desktop/` (`@coop/desktop`): Electron Main · Preload · 로컬 프로바이더 엔진 · 패키징. `apps/web/dist`를 소비한다.
  - `client/packages/desktop-contract/` (`@coop/desktop-contract`): IPC 채널 상수 · Zod v4 런타임 스키마 · `DesktopBridge` 타입만 담은 순수 TS 패키지(Node · Electron 런타임 의존성 0).
  - *(추후 Phase)* `client/apps/mobile/`: Capacitor Android · iOS 껍데기(`apps/web/dist` 소비).
- 공통 외부 의존성(`react`, `react-dom`, `@haekii-studio/ui`, `@haekii-studio/ui-react`, `typescript`, `zod`, `vite`, `eslint`, `prettier`, `@types/node`)은 `client/pnpm-workspace.yaml`의 `catalog:`로 단일 고정한다.
- UI 화면이 대부분 동일한 하이브리드 구조이므로 `packages/app-core`나 `packages/ui`를 조기 분리하지 않는다.
- 서버 Docker 빌드(`deploy/Dockerfile`)와 웹 CI(`web-check`)는 `ELECTRON_SKIP_BINARY_DOWNLOAD=1` 및 `pnpm --filter @coop/web...`를 적용해 데스크톱 네이티브 바이너리를 격리한다.

### 2. Electron 셸 보안 · 커스텀 프로토콜 · 시크릿 격리

- **특권 커스텀 프로토콜**: 프로덕션 `coop://app`, 개발 `coop-dev://app`을 `app.whenReady()` 전에 동기 등록한다(`standard`, `secure`, `supportFetchAPI`, `corsEnabled`, `stream`; 프로덕션에만 `codeCache: true`).
  - 커스텀 스킴은 `new URL(url).origin`이 `"null"`로 직렬화되므로 동일 출처 비교는 `protocol` + `host` 직접 비교로 수행한다.
  - 프로덕션 정적 파일 서빙은 `path.resolve` + `fs.realpathSync` + `root + path.sep` 접두 검증으로 경로 탈출을 차단한다.
- **외부 호스트 헤더 정리**: 메인 윈도우에서 외부 Co-op 서버로 나가는 요청의 합성 `Origin: coop://app` 및 `Sec-Fetch-*` 헤더를 `onBeforeSendHeaders`에서 제거해 리버스 프록시·CORS·CSRF 차단을 예방한다(개발 루프백은 유지).
- **IPC 2중 검증 및 샌드박스**: `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`를 강제하고, `preload`는 단일 CJS 번들로 묶어 정적 AST 검증(동적 `import()`/`require()` 금지, `electron` 외 `require` 금지)한다. 모든 `ipcMain` 핸들러는 `isTrustedSender`(`webContents.id` 및 `mainFrame` 일치) 검증과 `@coop/desktop-contract` Zod 스키마 검증을 거친다.
- **OS 보안 저장소 (`safeStorage`)**: 호스트 카탈로그 전체 JSON을 암호화해 임시파일(`pid` + UUID) 작성 후 `rename`으로 원자적 저장한다. 키링 초기화 등으로 복호화에 실패하면 SHA-256 내용 해시 접미사(`.undecryptable`)로 1회 백업 후 빈 기본 카탈로그로 복구한다. Linux에서는 `XDG_CURRENT_DESKTOP` 토큰 검사 후 미인식 환경에 `--password-store=gnome-libsecret`을 지정한다.

### 3. 다중 Co-op 호스트 관리 및 인증 이원화

- **인증 이원화**: 웹 브라우저는 기존 `den_session` `httpOnly` 쿠키를 그대로 유지하고, 데스크톱(및 추후 모바일) 클라이언트는 **디바이스 Bearer 세션 토큰**과 **단기 일회용 WebSocket 티켓**(`/api/v1/auth/ws-ticket`)을 병행 도입한다(Phase 2 서버 구현).
- **정규화 호스트 카탈로그**: `connectionId` 단위로 `profiles`(서버 URL · 표시명 · 강조 색상 · 브랜딩 캐시)와 `credentials`(토큰)를 완전 분리한다.
- **호스트 사칭 방지**: 주소 변경이나 신규 경로 연결 시 저장된 토큰을 전송하기 전에 공개 메타 API(`/api/v1/branding`)의 `hostId` 일치 여부를 먼저 검증한다.
- **상태 격리 및 백그라운드 알림**: `localStorage` 키는 `hostId` 네임스페이스로 분리하고, 비활성 호스트의 실시간 알림·배지는 Electron Main 프로세스가 경량 소켓으로 수신해 OS 알림을 전달한다.

### 4. 로컬 프로바이더 1차 범위 (Claude · Codex · Antigravity 3종 CLI)

로컬 LLM(Ollama · LM Studio 등)은 후속 단계로 미루고, 1차는 **Claude · Codex · Antigravity 3종 CLI 에이전트**의 안정적 연결·인증·실행에 집중한다(Phase 3 구현).

| 프로바이더 | 실행 프로토콜 | 인증 · 계정 격리 | 핵심 실전 제약 대응 |
| --- | --- | --- | --- |
| **Claude** (`claude`) | `@anthropic-ai/claude-agent-sdk` `query()` 스트리밍 (`canUseTool` · `onElicitation`) | `HOME` 유지(macOS 키체인 보존) + `CLAUDE_CONFIG_DIR`만 분리. `claude auth login` (Windows는 코드 붙여넣기 플로우) | SDK의 Windows `.cmd`/베어 명령 미지원 대응(실제 `.exe`/`cli.js` 해석), 부모 `CLAUDECODE*` · `FORCE_CODE_TERMINAL` 제거 |
| **Codex** (`codex`) | `codex app-server` 양방향 JSON-RPC over stdio (JSONL) | Shadow Home(`CODEX_HOME` 분리: `auth.json` · `models_cache*.json`만 개별 유지, Windows는 복사/하드링크 폴백). `account/login/start` RPC | `CODEX_INTERNAL_ORIGINATOR_OVERRIDE` 주입(모델 캐시 보호), 유휴 헬퍼 30초 TTL 종료(업데이트 파일 잠금 방지) |
| **Antigravity** (`agy`) | `agy acp` JSON-RPC ACP over stdio (`>= 1.5.1`) | `GEMINI_HOME` + `--gemini-dir` + `--app-data-dir`. `oauth-personal` `--login` 플로우 + `SSH_CONNECTION` 주입으로 OS 키링 단일 공유 우회 | 수동 헬스 체크 시 ACP 세션 기동 금지(압축 해제 지연 회피 → 캐시 `--version` + `acp --help`), `writeTextFile: false`, `AGY_CLI_DISABLE_AUTO_UPDATE=true` |

- **공통 Windows 프로세스 안전 계층**: 자식 실행 시 `ELECTRON_RUN_AS_NODE` · `CHROME_CRASHPAD_PIPE_NAME` 제거, 환경변수 대소문자 정규화, 병렬 `spawn` 파이프 핸들 오상속 방지 직렬화, Windows Job Object 기반 프로세스 트리 종료를 적용한다.
- **통합 실행 동선**: 데스크톱 전용 별도 워크벤치를 먼저 쪼개지 않고, 기존 Co-op 메시지 · 개인 비서 컴포저에서 서버 모델과 로컬 프로바이더 모델을 단일 피커로 선택·실행하며 완료된 대화를 연결된 Co-op 호스트 스레드에 동기화한다.
- **로컬 MCP 자동 탐색(읽기 전용)**: PC의 기존 Claude(`.claude.json`) · Codex(`config.toml`) · Antigravity(`mcp_config.json`) 설정을 읽기 전용으로 스캔해 `${ENV}` 참조만 안전하게 가져오고, 리터럴 시크릿 값은 재입력을 요구한다.

### 5. UI/UX 기준 (Haekii UI v2 × Solar 아이콘)

T3 Code의 프로바이더·환경 연결 UX 장점을 Haekii UI(`neutral` · `flat`/`raised` · Solar 아이콘)로 재해석해 Phase 2~3에서 구현한다.

- **설정 → `로컬 프로바이더`**: 마스터-디테일 레이아웃, 상단 스코프(`이 기기` / 연결 호스트), 미인증 시 붉은 상태 점 + 원인 진단 + CLI 대안 명령 안내 + 인라인 `로그인` 버튼, `checkedAt`과 상태 객체 참조 분리를 통한 리렌더 격리.
- **`제공자 추가` 3단계 마법사**: `1 제공자`(`직접 구성` vs `로그인` 이원화 CTA) → `2 ID`(레이블 · 인스턴스 ID · 강조 색상) → `3 구성`(바이너리 · 홈/섀도 홈 · 실행 인수).
- **컴포저 모델·프로바이더 선택기**: 좌측 세로 프로바이더 아이콘 레일(즐겨찾기 + `+` 바로가기), 검색 가능한 모델 목록, 우측 추론 강도(`Thinking Level`).
- **호스트 연결**: 전체 URL 붙여넣기 자동 파싱 및 공개 메타 검증 후 저장.

## 검토한 대안

- **루트 `desktop/` 별도 락파일 분리**: Main ↔ Renderer IPC 타입 계약과 OpenAPI 클라이언트 타입을 중복 관리하거나 상대 경로로 경계를 깨게 되어 기각.
- **`packages/app-core` · `packages/ui` 조기 분리**: 현재 React 화면 진입점이 `apps/web` 단일하므로 불필요한 간접 계층과 빌드 복잡도가 생겨 기각.
- **원격 서버 URL 직접 로드 전용**: 버전 일치에는 유리하나 오프라인 안내·로컬 프로바이더 제어·추후 모바일 앱스토어 심사 대응이 불리해 `apps/web/dist` 내장 방식을 채택.
- **1차에 로컬 LLM(Ollama · LM Studio) 동시 포함**: 핵심 타깃인 개발 팀의 CLI 에이전트 3종 완성도와 Windows 안정성을 먼저 확보하기 위해 후속 단계로 분리.
- **로컬 에이전트 전용 별도 워크벤치 탭 우선 분리**: 기존 메시지·비서 컴포저와 대화 맥락이 이원화되므로 통합 컴포저 단일 피커(안 A)를 1차 기본으로 채택.

## 후속 영향

- `ADR-0001`~`ADR-0011`은 불변 원칙에 따라 수정하지 않는다.
- 기존 `web/` 경로를 참조하는 `deploy/Dockerfile`, `.github/workflows/check.yml`, `dev.sh`, `dev.ps1`, `AGENTS.md`를 `client/` 기준으로 갱신한다.
- Phase 1 완료 후 Phase 2(서버 Bearer 토큰 · WS 티켓 · `hostId` 메타 + 다중 호스트 UI) → Phase 3(로컬 프로바이더 3종 런타임 + UX + MCP 자동 탐색) 순으로 구현한다.
- 오픈소스 저장소 청결성 원칙에 따라 외부 참고 저장소의 코드를 그대로 복제하지 않고 프로토콜과 설계 기법만 클린룸 구현한다.

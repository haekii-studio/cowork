# Cowork 데스크톱 앱 기술 설계

선행 문서: [ADR-0012](../../adr/0012-desktop-app-and-local-providers.md), [기능 명세](./spec.md)

## 1. 모노레포 배치 (`client/` 워크스페이스)

```text
cowork/
├─ server/                         # NestJS 12 API 호스트 (웹 정적 서빙 유지)
├─ client/                         # 단일 pnpm workspace (catalog: 공유)
│  ├─ pnpm-workspace.yaml
│  ├─ package.json
│  ├─ packages/
│  │  └─ desktop-contract/         # @cowork/desktop-contract (순수 TS + Zod v4)
│  └─ apps/
│     ├─ web/                      # @cowork/web (단일 UI 원본 · FSD v2.1)
│     ├─ desktop/                  # @cowork/desktop (Electron Main · Preload · 패키징)
│     └─ (추후) mobile/            # Capacitor Android · iOS
├─ deploy/Dockerfile               # --filter @cowork/web... + ELECTRON_SKIP_BINARY_DOWNLOAD=1
└─ .github/workflows/check.yml     # server-check · web-check · desktop-check 병렬
```

### FSD 레이어 경계 (`client/apps/web/src/`)

- `shared/platform/runtime.ts`: 순수 런타임 감지(`isDesktopRuntime`), `getDesktopBridge()`, `getPlatformCapabilities()`, `openExternalUrl()`만 둔다. 도메인 상태나 스토어는 두지 않는다.
- `vite-env.d.ts`: `import type { DesktopBridge } from "@cowork/desktop-contract"`만 사용해 웹 번들에 Electron 런타임이 유입되지 않도록 차단한다.
- *(Phase 2)* `features/hosts/`: 다중 Cowork 호스트 연결·검증·전환 UI 및 상태.
- *(Phase 3)* `features/local-providers/`: 로컬 프로바이더 마스터-디테일, 3단계 마법사, 컴포저 레일 피커, MCP 가져오기 UI.

## 2. `@cowork/desktop-contract` IPC 계약

모든 IPC 채널은 `DESKTOP_IPC_CHANNELS` 단일 상수 객체와 Zod v4 스키마를 공유한다.

| 채널 | 방향 | 입력 스키마 | 출력 스키마 | 도입 단계 |
| --- | --- | --- | --- | --- |
| `app:getInfo` | invoke | 없음 | `DesktopPlatformInfo` | Phase 1 |
| `app:openExternal` | invoke | `OpenExternalRequest` (`http:`/`https:`만) | `void` | Phase 1 |
| `window:minimize` | invoke | 없음 | `void` | Phase 1 |
| `window:toggleMaximize` | invoke | 없음 | `WindowState` | Phase 1 |
| `window:close` | invoke | 없음 | `void` | Phase 1 |
| `window:getState` | invoke | 없음 | `WindowState` | Phase 1 |
| `window:stateChanged` | main→renderer | - | `WindowState` | Phase 1 |
| `hosts:getCatalog` | invoke | 없음 | `ConnectionCatalogDocument` | Phase 1 |
| `hosts:setCatalog` | invoke | `ConnectionCatalogDocument` | `ConnectionCatalogDocument` | Phase 1 |
| `providers:list` | invoke | 없음 | `LocalProviderSummary[]` | Phase 1(스텁) → Phase 3 |
| `providers:refresh` | invoke | 없음 | `LocalProviderSummary[]` | Phase 1(스텁) → Phase 3 |
| `providers:statusChanged` | main→renderer | - | `LocalProviderSummary[]` | Phase 1(스텁) → Phase 3 |

*(Phase 3에서 `providers:create`, `providers:login`, `providers:runTurn`, `providers:cancelTurn`, `providers:turnEvent`, `mcp:discoverLocal` 채널을 optional/호환 확장으로 추가한다.)*

### `ConnectionCatalogDocument` (v1)

```ts
{
  schemaVersion: 1,
  activeConnectionId: string | null,
  profiles: Record<string, {
    connectionId: string,
    hostId: string | null,
    label: string,
    serverUrl: string,
    accentColor: string | null,
    lastConnectedAt: string | null,
  }>,
  credentials: Record<string, {
    connectionId: string,
    accessToken: string,
    refreshToken: string | null,
    expiresAt: string | null,
  }>,
}
```

## 3. Electron 셸 보안 구조 (`client/apps/desktop/`)

- **프로토콜 (`src/main/protocol.ts`)**:
  - `registerPrivilegedSchemes()`를 `whenReady()` 전에 호출 (`cowork-dev` / `cowork`).
  - 개발 모드는 `COWORK_DEV_SERVER_URL`(`http://127.0.0.1:5173`)로 프록시한다.
  - 프로덕션 모드는 패키징된 `apps/web/dist`에서 정적 파일을 서빙하며 `realpath` + `root + path.sep` 접두 검증으로 경로 탈출을 차단한다.
  - `isSameAppOrigin()`은 `protocol` + `host`를 직접 비교한다.
- **원격 헤더 필터 (`src/main/network-headers.ts`)**:
  - 메인 윈도우의 외부 요청에서 `Origin: cowork://app`(또는 `cowork-dev://app`) 및 `Sec-Fetch-*` 헤더를 제거한다.
- **암호화 저장소 (`src/main/secure-catalog.ts`)**:
  - Linux 미인식 데스크톱 환경에서 `whenReady()` 전 `--password-store=gnome-libsecret`을 설정한다.
  - `safeStorage.encryptString`으로 전체 문서를 암호화하고 임시파일 작성 후 `rename`으로 원자적 교체한다.
  - 복호화 실패 시 SHA-256 내용 해시 접미사 `.undecryptable` 백업 후 빈 기본 카탈로그를 반환한다.
- **Preload 번들 검증 (`scripts/verify-preload-bundle.mjs`)**:
  - `esbuild`로 단일 `dist/preload.cjs`를 생성한 뒤 동적 `import(`가 없고 `require(...)` 대상이 오직 `"electron"`뿐인지 정적 검사한다.
- **IPC 송신자 검증 (`src/main/ipc.ts`)**:
  - 모든 핸들러가 `event.sender.id === mainWindow.webContents.id && event.senderFrame === mainWindow.webContents.mainFrame`을 확인한 뒤 Zod 스키마 검증을 통과해야 실행된다.

## 4. 단계별 구현 범위

| 단계 | 핵심 산출물 |
| --- | --- |
| **Phase 1 (현재)** | `client/` pnpm workspace 전환, `@cowork/desktop-contract`, `@cowork/desktop` 부팅 셸·보안·`safeStorage`·`cowork://app` 스모크, Docker/CI/문서 동기화 |
| **Phase 2** | 서버 디바이스 Bearer 세션·단기 WS 티켓·`/api/v1/branding` `hostId` 메타, `web/` 동적 API/WS 베이스 URL 추상화, 다중 호스트 등록·전환 UI 및 Main 백그라운드 알림 |
| **Phase 3** | Windows 프로세스 안전 계층(환경변수 정규화 · `spawn` 직렬화 · Job Object), Claude · Codex · Antigravity 드라이버 및 3단계 마법사 · 마스터-디테일 · 컴포저 피커 · 읽기 전용 로컬 MCP 탐색 |

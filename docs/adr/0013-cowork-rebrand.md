# ADR-0013: Cowork 리브랜딩 및 런타임 하위 호환 계층 정비

## 맥락

Den(초기 코드명)에서 Co-op으로 1차 리브랜딩을 거친 뒤, 오픈소스 공개 전환과 데스크톱 앱 릴리스를 앞두고 제품·저장소·패키지·배포·문서 전반의 최종 명칭을 **Cowork**(`haekii-studio/cowork`)로 통일한다.

동시에 이미 운영·개발 중인 환경과 기적용 데이터베이스, 기존 외부 연동(인앱 · Remote MCP · PAT · Bearer 세션)이 갑작스럽게 깨지지 않도록 불변 자산과 런타임 하위 호환 계층을 명확히 경계 짓는다.

## 결정

### 1. 공식 명칭 · 식별자 확정

| 항목 | 이전 (Den / Co-op) | 신규 표준 (Cowork) |
| --- | --- | --- |
| 제품명 | Den / Co-op | **Cowork** |
| GitHub 저장소 | `haekii-studio/den` · `haekii-studio/co-op` | `haekii-studio/cowork` |
| 컨테이너 이미지 | `ghcr.io/haekii-studio/co-op:*` | `ghcr.io/haekii-studio/cowork:*` |
| 컨테이너 서비스명 | `den-app` | `cowork-app` |
| 패키지 스코프 | `@den/server`, `@coop/{client,web,desktop,desktop-contract}` | `@cowork/{server,client,web,desktop,desktop-contract}` |
| Electron `appId` | `org.haekii.coop.desktop` | `org.haekii.cowork.desktop` |
| 커스텀 프로토콜 | `coop://app` · `coop-dev://app` | `cowork://app` · `cowork-dev://app` |
| Renderer 브리지 | `window.coopDesktop` | `window.coworkDesktop` |
| 인앱 매니페스트 | `coop-app.json` | `cowork-app.json` |
| SDK · 빌더 스킬 | `sdk/den-app-sdk`, `skills/coop-app-builder`, `.agents/skills/den-app-builder` | `sdk/cowork-app-sdk`, `skills/cowork-app-builder`, `.agents/skills/cowork-app-builder` |
| Remote MCP URI / 도구 | `den://*`, `den_*` | `cowork://*`, `cowork_*` |
| 환경변수 기본 접두사 | `DEN_*`, `COOP_*` | `COWORK_*` |

### 2. 불변 자산 (수정 금지)

1. **`server/drizzle/0001_initial.sql` ~ `0019_desktop_host_identity.sql`**: 기적용 마이그레이션 SHA-256 체크섬 무결성을 위해 수정하지 않는다.
2. **마이그레이션 이력 테이블 `_den_migrations`**: 기존 DB 호환을 위해 테이블명을 유지한다(실행 로그 접두사만 `[cowork:migrate]`로 변경).
3. **암호화 키 파생 파라미터 (`server/src/shared/security/secret-box.ts`)**: 기존 AES-256-GCM 암호문 복호화 호환을 위해 `HKDF_SALT = "den-secret-box-salt-v1"` · `HKDF_INFO = "den-aes-256-gcm-v1"`을 유지한다.
4. **과거 ADR (`docs/adr/0001-*.md` ~ `0012-*.md`)**: 결정 시점의 역사 기록이므로 본문을 수정하지 않고 이 ADR로 대체 사실을 명시한다.

### 3. 런타임 하위 호환 매트릭스

| 계층 | 신규 기본 | 하위 호환 폴백 |
| --- | --- | --- |
| 환경변수 (`server/src/shared/config/env.ts`) | `COWORK_*` | `COWORK_*` > `COOP_*` > `DEN_*` 3단 우선순위 |
| 로컬 저장 디렉터리 | `./.cowork-{sync-cache,uploads,blobs}` | 환경변수 미설정 + 신규 경로 없음 + `./.den-*` 존재 시 자동 폴백 |
| 스케줄러 비활성 플래그 | `COWORK_DISABLE_SCHEDULER=1` | `COOP_DISABLE_SCHEDULER=1` · `DEN_DISABLE_SCHEDULER=1` |
| 세션/디바이스 쿠키 | `cowork_session`, `cowork_device` | 읽기 시 `den_session`, `den_device` 폴백; 로그아웃 시 모두 삭제 |
| Bearer 세션 토큰 | `cowork_ses_` | `coop_ses_` 접두사 검증 허용 |
| PAT 토큰 | `cowork_pat_` | `den_pat_` 접두사 인증 허용 (시크릿 스캐너 둘 다 탐지) |
| HTTP 인증·MCP 헤더 | `X-Cowork-{Auth-Mode,Device-Id,Project,Project-Marker}` | `X-Coop-{Auth-Mode,Device-Id}`, `X-Den-{Project,Project-Marker}` |
| CORS 오리진 | `cowork://app`, `cowork-dev://app` | `coop://app`, `coop-dev://app` |
| Electron 프록시 헤더 | `x-cowork-*` | `x-coop-*` 허용 |
| 인앱 매니페스트 탐색 | `cowork-app.json` | 없으면 `coop-app.json` 폴백 |
| 인앱 `postMessage` 브리지 | `cowork:app:*` / `cowork:host:*` | 수신 시 `den:app:*` 인식 후 동일 네임스페이스 응답 (`sdk/cowork-app-sdk` 별칭 유지) |
| 브라우저 `localStorage` | `cowork:*` | `theme-store.ts`, `vite.config.ts`, `app-shell.tsx`, `host-storage.ts`에서 레거시 `coop:*` · `den:*` 폴백 읽기 |
| 리치 에디터 멘션 HTML | `span[data-cowork-mention]` | `parseHTML`에서 레거시 `span[data-den-mention]` 동시 파싱 |

### 4. CSS 충돌 분리

기존 `den.css`와 `coop-theme.css`/`coop.css`가 동시에 존재하며 4개 변수(`--{coop,den}-glass-{bg,border,shadow,sheen}`)와 4개 클래스(`.{coop,den}-{detail-title,phone-bar-wrap,phone-tab,settings-group}`)의 이름이 겹치고 있었다. 단순 일괄 치환 전에 아래처럼 분리해 시각 회귀를 방지한다.

- `--den-glass-*` → `--cowork-panel-glass-*` (`--coop-glass-*` → `--cowork-glass-*`)
- `.coop-settings-group(-label)` → `.cowork-settings-nav-group(-label)` (`.den-settings-group` → `.cowork-settings-group`)
- `.den-detail-title` → `.cowork-catalog-detail-title` (`.coop-detail-title` → `.cowork-detail-title`)
- `.den-phone-bar-wrap` / `.den-phone-tab*` → `.cowork-legacy-phone-*` (`.coop-phone-*` → `.cowork-phone-*`)

## 후속 영향

- 로컬 개발 디렉터리는 `cowork`로 복사해 독립 작업 폴더로 전환하며, `.git/worktrees`는 복사 대상에서 제외해 기존 `co-op` 워크트리 연결을 보존한다.
- GitHub 저장소명 변경 후 원격 URL은 `git remote set-url origin git@github.com:haekii-studio/cowork.git`으로 갱신한다.
- Docker Compose 기본 `POSTGRES_DB`/`POSTGRES_USER`는 `cowork`로 변경되므로, 기존 `den` DB 볼륨을 계속 쓸 때는 `.env`에 `POSTGRES_DB=den`, `POSTGRES_USER=den`, `DATABASE_URL=...`을 명시하면 된다.

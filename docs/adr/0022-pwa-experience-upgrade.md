# ADR-0022: Cowork PWA 실사용 고도화 (설치 경험 · 스탠드얼론 셸 · 업데이트/오프라인 · 웹 푸시 · OS 연동)

- **상태**: 채택됨 (Accepted)
- **일자**: 2026-12-31
- **선행 ADR**:
  - [ADR-0008](0008-unified-messaging-and-rich-editor.md) (통합 메시징 · 모바일 채팅 UX)
  - [ADR-0010](0010-ui-v2-and-admin-ia.md) (UI v2 · PhoneBar · 단일 기본 테마 `neutral`)
  - [ADR-0011](0011-domain-level-rbac-and-mobile-forms.md) (모바일 풀스크린 폼 승격)
  - [ADR-0019](0019-smart-notification-routing-and-burst-coalescing.md) (스마트 알림 라우팅 · 연타 묶기 · 배지 동기화)
- **참고 기준**: `pwa-engineering` 스킬 (`haekii-studio/agents`)

## 1. 배경

Cowork 웹 클라이언트(`client/apps/web/`)는 Workbox 기반 Service Worker(`src/sw.ts`), 동적 웹 앱 매니페스트(`/manifest.webmanifest`), 웹 푸시 구독·발송·연타 묶기·배지 동기화, 다수의 `safe-area` CSS를 이미 갖추고 있다. 그러나 웹·모바일이 메인 사용 환경으로 자리 잡으면서 다음 5가지 실사용 빈틈이 확인되었다.

1. **`safe-area` 무력화**: CSS에 `env(safe-area-inset-*)`를 반영해 두었으나 `index.html` viewport에 `viewport-fit=cover`가 빠져 실제 모바일 기기에서 여백이 `0px`로 무시된다.
2. **상·하단 시스템 바 색상 불일치**: `branding-sync.tsx`가 `theme-color`를 단일 브랜드 색(`#14161B`)으로 고정해 라이트 모드에서 상·하단 바 경계 띠가 발생한다.
3. **가상 키보드 및 터치 마감 미흡**: `interactive-widget=resizes-content`와 iOS `visualViewport` 높이 동기화가 없고, 스탠드얼론 UI 크롬 길게 누르기 선택 억제가 적용되어 있지 않다.
4. **강제 새로고침 업데이트와 오프라인 UX 공백**: `register-pwa.ts`가 새 배포 감지 시 즉시 `SKIP_WAITING` + 강제 `location.reload()`를 수행해 메시지·폼 입력 중 내용 유실 위험이 있으며, 사용 중 오프라인 배너와 자동 재동기화 흐름이 없다.
5. **설치 진입점 · 웹 푸시 온보딩 · 뒤로가기 · OS 연동 부재**: 비설치 사용자를 위한 `/install` 안내 및 배너, iOS 비설치 푸시 분기, 스탠드얼론 전용 `[알림 켜기]` 소프트 프롬프트, 빈 히스토리/오버레이 뒤로가기 처리, `launch_handler` · `shortcuts` · `share_target` 매니페스트 확장이 빠져 있다.

## 2. 결정

### 2.1 설치 경험과 환경 4분류

- **실행 모드 단일 판정**: `matchMedia("(display-mode: standalone)")`와 iOS `navigator.standalone`으로 스탠드얼론 실행 여부를 판별한다. 이미 설치 실행 중이면 모든 설치 배너·버튼을 숨긴다.
- **하이브리드 설치 동선**:
  - `beforeinstallprompt` 지원 환경(Chromium Android/데스크톱)은 전역 스토어에 이벤트를 보관해 배너·버튼 클릭 시 즉시 설치 팝업을 띄운다.
  - iOS/iPadOS Safari, 카카오톡 등 인앱 브라우저, 미지원 브라우저는 로그인 없이 접근 가능한 공개 경로 **`/install`**로 이동해 기기별 가이드(`공유 → 홈 화면에 추가`, 외부 브라우저 열기 등)를 제공한다.
- **진입점 4곳과 재노출 주기**: 로그인 화면 하단(상시), 데스크톱 사이드바 하단(`UserDock` 위 슬림 배너), 모바일 홈 상단 슬림 배너(채팅 등 몰입 화면 차단 금지), `PhoneBar`/`UserDock` 메뉴(상시). 배너를 닫으면 7일간 숨기고, `appinstalled` 수신 시 영구 숨긴다.

### 2.2 스탠드얼론 셸과 뒤로가기 3종

- **뷰포트 · `safe-area` 활성화**: `index.html` viewport에 `viewport-fit=cover, interactive-widget=resizes-content`를 선언한다.
- **동적 상·하단 시스템 바 색상 연동**: 라이트·다크 테마 및 모바일/데스크톱 표면색 변경에 맞춰 `<meta name="theme-color">`와 루트 배경색(`--hkui-sys-color-surface-default` / `--hkui-sys-color-surface-lowered`)을 실시간 동기화한다. 브랜드 `themeColor`는 초기 HTML 및 매니페스트 기본값으로 유지한다.
- **가상 키보드 고정**: `window.visualViewport`의 `resize`/`scroll` 변화를 감지해 `--cowork-vvh`, `--cowork-keyboard-inset`, `data-cowork-keyboard="open"`을 반영하여 키보드 표시 시 헤더 이탈 없이 입력창이 키보드 위에 붙게 한다.
- **스탠드얼론 터치 마감**: `html[data-cowork-standalone="true"]`에서 헤더·사이드바·하단 탭바 등 UI 크롬에만 `user-select: none`과 `-webkit-touch-callout: none`을 적용한다. 채팅 본문·입력창·코드 블록은 복사를 허용한다.
- **뒤로가기 3종 계약** (Phase 3 적용):
  1. 알림·딥링크로 빈 히스토리에 진입한 경우 홈(`/`)으로 이동하는 공용 뒤로가기(`useSafeBack`).
  2. 모달·시트·라이트박스 열림 시 히스토리 상태를 쌓고 안드로이드 뒤로가기(`popstate`)에서 창만 닫기.
  3. 외부 오리진 링크는 새 브라우저 창(`target="_blank" rel="noopener noreferrer"`)으로 열어 PWA 창 갇힘 방지.

### 2.3 사용자 확인 업데이트와 실속형 오프라인

- **플로팅 업데이트 배너**: `vite-plugin-pwa` `registerType`을 `"prompt"`로 전환한다. 새 Service Worker가 `waiting` 상태에 도달하면(기존 컨트롤러 존재 시 한정) 비차단 플로팅 `[업데이트]` 배너를 띄우고, 사용자가 직접 누른 경우에만 `SKIP_WAITING` 전송 및 1회 새로고침을 수행한다.
- **실속형 오프라인 UX**:
  - 사용 중 네트워크 단절 시 상단 슬림 오프라인 배너를 띄우고, 연결 복구(`online`) 시 쿼리 캐시 자동 재동기화와 안내 토스트를 실행한다.
  - 오프라인 콜드 스타트 시 프리캐시 앱 셸을 통해 기존 `RootError`의 오프라인 안내 화면과 `[다시 시도]` 버튼을 제공한다.
- **보안 캐시 경계**: 정적 셸·폰트·WebP 파생 이미지만 캐시하고, API·인증·실시간 소켓·동적 `/manifest.webmanifest`는 네비게이션 폴백 `denylist`로 제외한다. 사내 대화 데이터는 영구 디스크 캐시에 쌓지 않는다.

### 2.4 웹 푸시 온보딩과 알림 운영 보강

- **iOS 비설치 분기**: iOS/iPadOS 일반 탭에서는 "미지원 브라우저"로 오표시하지 않고 "홈 화면에 설치하면 알림을 받을 수 있어요" 안내와 `/install` 이동을 제공한다.
- **스탠드얼론 전용 2단계 온보딩**: 일반 브라우저 탭에서는 설치 유도만, 설치된 PWA(`standalone`) 실행 시에만 알림 미결정(`default`) 상태에 `[알림 켜기]` 배너를 노출해 배너 충돌을 차단한다.
- **기기별 차단 복구 및 알림 마감**: `denied` 복구 안내를 iOS PWA / Android PWA / 데스크톱 브라우저로 분기하고, Android 상단 알림바용 단색 `badge` 아이콘을 지정한다. OS 앱 단위 자동 묶음과 기존 방별 `tag` 병합(ADR-0019)을 유지한다.

### 2.5 매니페스트 · 공유 · 네이티브 첨부

- **매니페스트 확장**: 서버 `buildWebManifest()`에 `id`, `launch_handler: { client_mode: "focus-existing" }`, `shortcuts`(받은함·빠른 검색·플러그인), `share_target`(텍스트/URL 및 이미지·파일 POST), `maskable` 안전 여백 전용 아이콘을 추가한다.
- **공유 받기·보내기 및 첨부 점검**: SW + `/share` 라우트로 외부에서 공유받은 콘텐츠를 대화방 선택 후 전송하고, `Web Share API` 내보내기 범위를 확장한다. 모바일 채팅 첨부에서 OS 네이티브 사진첩·카메라·파일 선택기 동선을 점검한다.

## 3. 기각한 대안

1. **`autoUpdate` 즉시 강제 새로고침 유지**: 메시지나 폼을 작성하는 도중 화면이 초기화되어 데이터 유실 위험이 높으므로 사용자 확인 플로팅 배너로 대체했다.
2. **오프라인 대화 본문 디스크 캐시 및 전송 예약 큐**: 공용 기기 보안 위험과 중복 전송·순서 역전·권한 만료 복잡도가 커서 실속형 오프라인 UX를 채택했다.
3. **일반 브라우저 탭에서 알림 켜기 배너 동시 노출**: 설치 배너와 겹쳐 피로도와 권한 차단율(`denied`)이 높아지므로 스탠드얼론 전용 2단계 온보딩으로 분리했다.
4. **앱 내부 자체 사진첩 갤러리 구현**: 웹 보안 모델상 전체 사진첩 스캔이 불가능하며, OS 네이티브 선택기를 호출하는 것이 표준이다.

## 4. 단계별 적용 로드맵

| 단계 | 핵심 적용 범위 | 주요 변경 대상 | 검증 기준 |
| --- | --- | --- | --- |
| **Phase 1** | `viewport-fit=cover`, 동적 `theme-color`, `visualViewport` 키보드 대응, 스탠드얼론 터치 마감, 플로팅 `[업데이트]` 배너, 오프라인 배너·자동 복구 | `index.html`, `vite.config.ts`, `theme-store.ts`, `branding-sync.tsx`, `pwa-shell.ts`, `pwa-runtime-store.ts`, `register-pwa.ts`, `pwa-status-banners.tsx`, CSS, `main.tsx`, `__root.tsx` | `pnpm --filter @cowork/web check` 통과 |
| **Phase 2** | 전역 설치 스토어(4분류·7일 숨김), `/install` 공개 페이지, 진입점 4곳, iOS 비설치 푸시 분기, PWA 전용 `[알림 켜기]` 배너, 기기별 차단 안내, Android `badge` | 설치 스토어·배너·`/install` 라우트(`routeTree.gen.ts` 갱신), `push-devices-section.tsx`, `sw.ts`, `public/brand/` 단색 배지 | `@cowork/web check` · 실기기 시뮬레이션 |
| **Phase 3** | 뒤로가기 3종(`useSafeBack` 홈 폴백, 모달·시트·라이트박스 `popstate` 닫기, 외부 링크 새 창) | 공용 히스토리 훅, 오버레이·라이트박스·링크 처리 | `@cowork/web check` · Android/iOS 동작 확인 |
| **Phase 4** | 매니페스트(`id`, `launch_handler`, `shortcuts`, `share_target`, `maskable`), SW+`/share` 공유 받기, `Web Share API` 내보내기, 사진첩·카메라 첨부 점검 | 서버 `branding.service.ts` 매니페스트, `sw.ts`, `/share` 라우트(`routeTree.gen.ts` 갱신), 공유/첨부 유틸 | 서버 테스트 + `@cowork/web check` |

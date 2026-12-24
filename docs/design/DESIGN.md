---
description: "셀프호스트 팀 워크스페이스 Co-op을 위한 차분하고 정돈된 라이트 우선(Light-First) 디자인 언어입니다. 무채색 잉크 블랙 프라이머리와 순수 중립 내비게이션 표면 위에 순백 작업 캔버스를 1px 헤어라인으로만 나누고, 진입 화면(초기 설정·초대 수락·로그인)에서는 Ordered Bayer 디더링 아트워크 무대로 따뜻한 정체성을 전달합니다. 도구가 작업 뒤로 자연스럽게 물러나는 고신뢰 업무용 UI를 지향합니다."
name: Co-op Soft Light Workspace (Ink Black Neutral)
colors:
  pure-canvas: '#FFFFFF'
  neutral-lowered: '#F4F4F5'
  porcelain-lavender: '#F4F4F5'
  soft-cloud: '#FAFAFA'
  tonal-mist: '#EBEBED'
  deep-charcoal-ink: '#14161B'
  muted-slate-ink: '#63636B'
  whisper-divider: '#E4E4E7'
  haekii-ink: '#14161B'
  haekii-hover: '#272A33'
  haekii-subtle: '#F0F0F2'
  haekii-border: '#D4D4DC'
  info: '#2563EB'
  info-bg: '#EFF6FF'
  info-fg: '#1D4ED8'
  info-border: '#BFDBFE'
  success: '#16A34A'
  success-bg: '#ECFDF3'
  success-fg: '#157347'
  success-border: '#BBF7D0'
  calm-emerald-bg: '#ECFDF3'
  calm-emerald-fg: '#157347'
  warning: '#D97706'
  warning-bg: '#FEF6E7'
  warning-fg: '#A15C07'
  warning-border: '#FDE68A'
  warm-amber-bg: '#FEF6E7'
  warm-amber-fg: '#A15C07'
  danger: '#DC2626'
  danger-hover: '#B91C1C'
  danger-bg: '#FEF2F2'
  danger-fg: '#C81E1E'
  danger-border: '#FECACA'
  surface: '#FFFFFF'
  surface-lowered: '#F4F4F5'
  surface-raised: '#FAFAFA'
  on-surface: '#14161B'
  on-surface-variant: '#63636B'
  outline-variant: '#E4E4E7'
  primary: '#14161B'
  on-primary: '#FFFFFF'
typography:
  headline-lg:
    fontFamily: "Pretendard Variable"
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.025em
  headline-md:
    fontFamily: "Pretendard Variable"
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.025em
  headline-sm:
    fontFamily: "Pretendard Variable"
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: -0.025em
  body-lg:
    fontFamily: "Pretendard Variable"
    fontSize: 15px
    fontWeight: '400'
    lineHeight: '1.6'
  body-md:
    fontFamily: "Pretendard Variable"
    fontSize: 14px
    fontWeight: '400'
    lineHeight: '1.55'
  label-lg:
    fontFamily: "Pretendard Variable"
    fontSize: 14px
    fontWeight: '500'
    lineHeight: 20px
  label-md:
    fontFamily: "Pretendard Variable"
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 18px
  label-sm:
    fontFamily: "Pretendard Variable"
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
  code-mono:
    fontFamily: "JetBrains Mono"
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
rounded:
  selector: 0.375rem
  field: 0.5rem
  box: 0.75rem
  overlay: 1rem
  full: 9999px
spacing:
  gutter: 1px
  space-xs: 0.5rem
  space-sm: 0.75rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
motion:
  state-change:
    duration: 150ms
    timingFunction: ease-out
---

# Design System: Co-op (UI v2)

> **Haekii UI 연동 규약 (v2)**: 이 문서는 Google Stitch V2 프로젝트(`9142113608756845957`)의 `DESIGN.md`와 1:1로 동기화됩니다. `@haekii-studio/ui@0.9.0` · `@haekii-studio/ui-react@0.9.0` 정식 `neutral` 단일 기본 테마, `solid` 기본 재질(3단계 사다리 `solid · frost · glass`), `@haekii-studio/ui/tailwind.css` 브리지를 직접 불러오며, Co-op 전용 레이아웃 프리미티브는 [`web/src/app/styles/coop-theme.css`](../../web/src/app/styles/coop-theme.css)에 둡니다. 관련 결정기록: [`ADR-0010`](../adr/0010-ui-v2-and-admin-ia.md), [`ADR-0011`](../adr/0011-domain-level-rbac-and-mobile-forms.md).

## 1. Visual Theme, Atmosphere & Taste Dials
셀프호스트 팀 워크스페이스 **Co-op**을 위한 차분하고 정돈된 라이트 우선(Light-First) 디자인 언어입니다. 무채색 쿨 뉴트럴 계열의 고요한 내비게이션 표면과 순백의 작업 캔버스를 1px 헤어라인으로만 나누고, 진입 화면(초기 설정·초대 수락·로그인)에서는 Ordered Bayer 디더링 아트워크 무대로 따뜻한 정체성을 전달합니다. 도구가 작업 뒤로 자연스럽게 물러나는 고신뢰 업무용 UI를 지향합니다.

- **Density:** `5 / 10` (Daily App Balanced: 차분한 여백과 빠른 스캔성 균형)
- **Variance:** `4 / 10` (Structured Calm: 진입 화면은 비대칭 2단 무대, 앱 내부는 일관된 Edge-to-Edge Split Shell)
- **Motion:** `3 / 10` (State-Driven 150ms: 장식 모션 금지, 상태 변화·피드백에만 절제된 전환 사용)
- **Mode:** `Operate` (업무용 앱·관리자 화면에서 화려함보다 일관성·스캔성·신뢰도 우선)

## 2. Color Palette & Roles
- **Pure Canvas** (`#FFFFFF` / `--hkui-sys-color-surface-default`): 메인 작업 캔버스, 활성 폼, 본문
- **Neutral Lowered** (`#F4F4F5` / `--hkui-sys-color-surface-lowered`): 통합 좌측 218px 사이드바, 읽기 전용·비활성 입력 칸, 차분한 보조 표면
- **Soft Cloud** (`#FAFAFA` / `--hkui-sys-color-surface-raised`): 편집 가능 입력 칸, 캐릭터 스튜디오 스테이지, 가벼운 호버 표면
- **Tonal Mist** (`#EBEBED` / `--hkui-sys-color-neutral-fill-quiet`): 상단 보더 없는 인셋 하단 유저 독, 활성 내비게이션 필
- **Ink Black Primary** (`#14161B` / `--hkui-sys-color-brand-fill-loud`): 무채색 기본 프라이머리(주 CTA, 토글, 활성 인디케이터, 포커스 링, 로고 마크: 흰 바탕 `18.1:1` AAA, 호버 `#272A33` `14.33:1`, 순흑 금지)
- **Muted Slate Ink** (`#63636B` / `--hkui-sys-color-text-quiet`): 보조 설명, 메타 정보, 비활성 아이콘(흰 바탕 `5.95:1`, `#F4F4F5` 위 `5.42:1`)
- **Whisper Divider** (`rgba(20, 22, 27, 0.08)` / `#E4E4E7` / `--hkui-sys-color-surface-border`): 1px 헤어라인 구조 구분선
- **Neutral Subtle** (`#F0F0F2`) & **Neutral Border** (`#D4D4DC`): 중립 강조 필, `소유자`·`기본` 배지, 선택 라디오 면
- **4대 시맨틱 상태색 (무채색 프라이머리와 독립, WCAG AA 4.5:1+)**
  - **Info (정보)**: 솔리드 `#2563EB` (`5.17:1`) · 면 `#EFF6FF` · 텍스트 `#1D4ED8` (`6.16:1`) · 보더 `#BFDBFE`
  - **Success (성공)**: 솔리드 `#16A34A` · 면 `#ECFDF3` · 텍스트 `#157347` (`5.57:1`) · 보더 `#BBF7D0`
  - **Warning (경고)**: 솔리드 `#D97706` · 면 `#FEF6E7` · 텍스트 `#A15C07` (`4.83:1`) · 보더 `#FDE68A`
  - **Danger (위험 · 파괴적)**: 솔리드 `#DC2626` (`4.83:1`) · 호버 `#B91C1C` · 면 `#FEF2F2` · 텍스트 `#C81E1E` (`5.24:1`) · 보더 `#FECACA`

## 3. Typography, Iconography & Terminology
- **UI Sans**: `Pretendard Variable` 단일 산세리프(고정 scale, `word-break: keep-all`, 제목 자간 `-0.025em`, 본문 14~15px, 행간 1.55~1.6, 본문 너비 65~75ch 이내)
- **Monospace**: `JetBrains Mono` 및 시스템 모노스페이스: 워크스페이스 URL, 초대 링크, 6자리 인증 코드, 모델 ID, 마스킹된 API 키 힌트
- **Icons**: Solar 아이콘 인라인 SVG(`duotone` 활성 / `linear` 비활성, `web/`는 `@iconify-json/solar` 빌드 추출 `@/shared/ui/icon`, Stitch는 `shared/solar-icons.js` `window.COOP_SOLAR_ICONS` 40종 번들, Material Symbols 미사용)
- **Tab Icon Mapping**: 모든 세그먼트·언더라인 탭은 좌측 사이드바와 동일하게 활성 `duotone`(`text-primary`) / 비활성 `linear` 아이콘과 `gap-1.5`를 사용합니다.
  - 팀 보기: `목록`(`layout-list`) · `조직도`(`workflow`)
  - 역할 보기: `목록`(`layout-list`) · `권한 매트릭스`(`layers`)
  - 역할 상세: `권한`(`shield-lock`) · `멤버`(`users`)
  - 에이전트 페이지: `에이전트`(`bot`) · `설정`(`settings`)
  - 에이전트 상세: `기본정보`(`user-id`) · `실행`(`bolt`) · `연결`(`plug`)
- **Team Hierarchy Connector**: 팀 목록 하위 팀(2층)은 굵은 직선 막대 대신 상위 `chevron-down` 정중앙에서 떨어져 원호(`r=8~9px`)로 꺾이는 `1.25px` 헤어라인 SVG `ㄴ` 커넥터(`#D0D0D8`)와 계층 들여쓰기(데스크톱 `left-[47px]` · `r=9px` · `+16px` / 모바일 `left-[43px]` · `r=8px` · `+12px` · 구분선 `ml-[60px]`)를 사용합니다.
- **Settings Nav Icon Mapping**:
  - `워크스페이스`: `브랜딩`(`server`) · `멤버`(`sticker-smile-square`) · `에이전트`(`bot`) · `팀`(`cat`) · `역할`(`shield-lock`)
  - 구분선(`1px #E4E4E7`) 아래 `시스템`: `메일`(`letter`) · `스토리지`(`database`)
  - 비활성 `linear`, 활성 `bold-duotone` (공용 Solar 40종 번들 기준)
- **Font CDN (Stitch 시안)**: `https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css` (`web/`은 npm `pretendard` 로컬 번들)
- **Copy Tone**: 담백하고 친근한 **해요체**. 마케팅 호객 문구 및 특정 회사 제품명 하드코딩 금지.
- **Terminology**: 좌측 `워크스페이스` 그룹(`브랜딩` · `멤버` · `에이전트` · `팀` · `역할`)과 `1px #E4E4E7` 구분선 아래 `시스템` 그룹(`메일` · `스토리지`) 2그룹으로 구성합니다. 역할 상세 내부 탭은 `권한 | 멤버`를 사용하며 7개 도메인 × 단계형 15키 단일 권한 카탈로그와 1인 1역할 정책을 따릅니다(`ADR-0011`). 팀은 `@slug` 컬러 칩과 선택형 Solar 아이콘(Linear · hilos 스타일 팝오버 피커)을 사용합니다. 이전 제품 용어(`봇 · 팀원` 분리 및 과장 카피)는 사용하지 않으며 `에이전트 · 멤버 · 팀 · 역할 · 워크스페이스`로 통일합니다. (`Git 연동` · `감사 로그`의 최종 IA 배치는 후속 Row 8에서 확정합니다.)

## 4. Signature Surfaces & Components
- **Dither Entry Stage** (`/setup`, `/invite`, `/login`): 블러 아트워크 풀블리드 배경 + 중앙 920px 플로팅 카드(`18px` 곡률, `border: 1px solid rgba(255,255,255,0.78)` + 상단 인셋 광택 + 소프트 그림자, `1.05fr` Ordered Bayer 디더링 아트워크 | `1fr` 고명료 반투명 순백 `filled` 폼 + 최하단 브랜드 푸터). 모바일은 상단 디더링 배너 위 `rounded-t-[20px]` 시트에 상단 1px 흰 광택을 더합니다.
- **Edge-to-Edge Split Shell**: 기본 레이아웃은 `split`. 단일 좌측 사이드바(232px, 외곽 68px 아이콘 레일 금지) + 1px `#E4E4E7` 수직 구분선 + 풀블리드 순백 `#FFFFFF` 메인 캔버스(인셋 플로팅 박스 래퍼 금지).
- **Liquid Glass Floating Page Header**: 불투명 상단 바·하단 보더 없이 `56px` 투명 플로팅 헤더 + 상단 프로그레시브 그라데이션 페이드를 기본으로 사용합니다. 제목·브레드크럼은 캔버스 위 플레인 텍스트로 두고, 좌측 원형 버튼(데스크톱 사이드바 토글·모바일 하위 화면 뒤로가기)과 우측 보조 액션 캡슐만 리퀴드 글래스로 띄웁니다(유리 위 유리 중첩 금지). 대표 CTA는 브랜드 알약(데스크톱) 또는 원형(모바일)으로 분리합니다.
- **Centered Fullscreen Settings Shell (관리자 · 개인 설정 공통)**: 예외 없이 모든 관리자(`4`, `4-B`, `4-C`, `4-D`, `4-R`, `4-RD`, `4-RU`, `5`, `5-B`) · 개인 설정 화면에 동일한 셸을 적용합니다. 좌측 `flex: 1 0 218px` `#F4F4F5` 내비게이션은 워크스페이스 이름 헤더 아래 `1px #E4E4E7` 수평 구분선(`.settings-nav-divider`), `워크스페이스` 그룹(`브랜딩 · 멤버 · 에이전트 · 팀 · 역할`)과 `1px` 수평 구분선 아래 `시스템` 그룹(`메일 · 스토리지`, `6px` `rounded-selector`)으로 구성합니다(하단 유저 독 미표시). AI 키 · 모델 설정은 `에이전트` 페이지 내부 `에이전트 | 설정` 2탭으로 통합해 별도 `AI` 그룹을 두지 않습니다. 우측 `flex: 1 0 824px` `#FFFFFF` 영역 안에 `760px` 콘텐츠 컬럼(내부 `px-10`, 실폭 `680px`)과 `64px` 탈출 레일(`.liquid-glass-btn` 원형 `×` + `ESC`)을 배치합니다(`1280px` 기준 좌우 `119px` 대칭 여백, 상단 `pt-9` 수평선 정렬).
- **3-Space Sidebar Switching & Mobile Settings List**:
  - 데스크톱: `workspace`(풀블리드) · `admin`(중앙 집중 설정 셸, 우측 상단 `× / ESC`) · `account`(중앙 집중 설정 셸, 우측 상단 `× / ESC`).
  - 모바일 관리자·개인 설정 진입 시 하단 `PhoneBar`를 숨기고, `#F4F4F5` 바탕 위 순백 면 그룹 리스트(`rounded-[14px]`, 좌측 Solar 아이콘 + 우측 `>`) + 우측 상단 원형 `×` 닫기 목록 화면(`4-0M. AdminSettingsMenuMobile`)을 진입점으로 사용합니다.
  - 하위 설정 화면(`4-M`, `4-BM`, `4-CM`, `4-DM`, `4-IM`, `4-EM`, `5-M`)은 하단 `PhoneBar` 없이 상단 좌측 원형 `←` 버튼으로 상위 목록으로 돌아갑니다.
  - 모바일 상세 화면(`4-CM`, `4-DM`, `4-IM`, `4-EM`)은 텔레그램식 중앙 대형 프로필 헤더로 통일합니다. 상단 플로팅 바(`.coop-page-bar::before` 가림막 비활성화)에는 버튼만 투명하게 띄우고(멤버 상세는 우측 `⋮` 생략), 양쪽 버튼 사이 중앙 공간에 `72~76px` 대형 아바타 + 유일한 H1 이름 + 메타 + `bg-calm-emerald-bg`(`● 활성`) 배지를 배치합니다. `4-CM`(`기본정보`)은 중앙 아바타가 실시간 미리보기를 겸하므로 중복 도트 무대 박스를 두지 않고 본문 첫 줄에 플랫 표정 세그먼트만 배치합니다.
- **Bottom User Dock**: 일반 워크스페이스 사이드바 전용(중앙 집중 설정 셸 미표시). 상단 가로 구분선(`border-top`) 없이 Tonal Mist `#EBEBED` 인셋 박스로 분리합니다.
- **Surface Elevation & Zero Double-Elevation Rule (단일 부유 원칙 · L0/L1/L2)**:
  - **L0 바탕 캔버스**: 메인 캔버스(`#FFFFFF`), 에이전트 스튜디오 도트 무대(`#FAFAFA`), 진입 블러 배경. L2 부유 효과(Liquid Glass · 그림자)는 상단 플로팅 헤더 · 우측 `× / ESC` 탈출 레일 · 워크스페이스 하단 `PhoneBar` · 하단 변경 사항 저장 바(Dirty Action Bar) · 모달/바텀 시트/진입 카드에만 한정합니다.
  - **L1 도킹 솔리드 패널**: 좌측 사이드바(`#F4F4F5`), 우측 인스펙터(`#FFFFFF`). 솔리드 평면으로 유지하며 그 위에 유리·그림자 크롬을 얹지 않습니다.
  - **L2 부유 표면**: 플로팅 헤더 버튼·캡슐, `PhoneBar`, 모달(`16px`), 바텀 시트(`20px`), 진입 카드(`18px`), 무대 유리 카드. 내부 자식 요소에 `.liquid-glass-*`, `.liquid-primary-pill`, `shadow-*`, `backdrop-filter`를 다시 적용하지 않습니다.
  - **같은 면 색조 구분 (Same-Plane Tonal Fill)**: L1·L2 내부의 닫기(`×`), 활성 탭, 세그먼트 썸, 버튼은 부유 효과 대신 배경 색조 대비(`bg-surface-lowered`, `bg-tonal-mist`, `bg-haekii-subtle`, `bg-pure-canvas` + 1px hairline)만으로 구분합니다.
- **Buttons (Dual-Radius · Crisp-vs-Pill Rule)**:
  - **플로팅 크롬 (`9999px` 원·알약)**: 상단 플로팅 헤더, 우측 `× / ESC` 탈출 버튼, `PhoneBar`, 하단 변경 사항 저장 바(및 내부 `되돌리기` · `저장` 알약), 필터 칩, 토글 스위치. 대표 CTA는 `.liquid-primary-pill`(`#14161B`, 높이 `36px`, 상단 1px 인셋 광택 + 소프트 그림자, 데스크톱 알약 / 모바일 원형), 보조 액션은 `.liquid-glass-btn` / `.liquid-glass-capsule`으로 분리합니다.
  - **고정 · 폼 · 모달 · 인스펙터 내부 (`8px` `rounded-field`)**: 주 브랜드 버튼(`#14161B`, 순백 글자, 네온 글로우 없음)은 화면당 최대 1개, 인라인 보조 버튼은 순백 면 + 연한 1px 보더(`bg-pure-canvas border-[#DFDFE4] hover:bg-soft-cloud`), 모달 `×` · 행 `⋮` · 필터 필 · 상태 배지 · 세그먼트 바깥 트랙은 보더 없는 순수 면(tonal fill)으로 유지합니다. 아웃라인 버튼 2개 나란히 배치 금지.
- **Modals, Mobile Full-Page Forms & Bottom Sheets**: 데스크톱 모달은 정돈된 곡률(`16px` `rounded-overlay`) + 고명료 반투명 유리 표면(`rgba(255,255,255,0.88)`, `blur(28px) saturate(190%)`, 상단 1px 흰 광택) + 같은 면 토널 채움 닫기(`×`) 버튼(`rounded-selector` `6px`, `bg-surface-lowered`, 그림자·유리 금지)으로 구성합니다. 내부 입력 칸과 하단 액션 버튼은 `8px`(`rounded-field`)을 유지합니다.
  - **모바일 복합 생성 · 편집 폼**: `4-FM`(멤버 초대), `4-TCM`(새 팀 만들기), `4-RCM`(새 역할 만들기), `5-BM`(AI 키 연결), 새 에이전트, 멤버 배정 등 다필드 폼은 바텀 시트 대신 풀페이지 `<dialog>`(`ResponsiveFormDialog`, `.coop-mobile-fullpage-dialog`)로 열어 키보드 가림과 스크롤 중첩을 방지합니다.
  - **모바일 바텀 시트 (`20px`)**: 짧은 파괴적 확인(`4-GM`, `4-RXM`)과 `(i)` 보조 안내 시트에만 사용합니다.
  - **보조 정책 안내 `(i)` 트리거 (`4-RU` / `4-RUM`)**: 역할 상세 `멤버` 탭의 1인 1역할 안내는 상시 인라인 알러트 박스로 두지 않고 `(i)` 정보 아이콘 버튼으로 제공합니다(데스크톱 `Popover` / 모바일 컴팩트 `BottomSheet`).
- **Inputs & Forms (3단계 명암 · 틴티드 헤어라인 규칙)**: 라벨은 입력 칸 위, `8px` 둥글기, 도움말·오류는 아래. 섹션 내부는 상단 라벨 2열 균일 그리드(모바일 1열 풀폭, `h-10` 통일).
  - **(1) 편집 가능 입력칸**(`input` · `select` · `textarea` · 검색창): 밝은 미색 면 `#FAFAFA` + 연한 1px 보더 `border-whisper-divider/85`(hover `#D1D1D6`, focus `#FFFFFF` + `#14161B` 링).
  - **(2) 인라인 보조 버튼**(`테스트 발송` · `연결 테스트` · `로고 변경` · `+ 스킬 추가` · `취소` · `검색 · 필터 초기화`): 순백 `#FFFFFF` + 연한 1px 보더 `#DFDFE4`(행당 아웃라인 버튼 최대 1개).
  - **(3) 읽기 전용 · 비활성 칸**: 한 톤 가라앉은 `#F4F4F5` 면(읽기 전용은 보더 없음, 비활성은 연한 점선 보더). 시크릿 `제거`는 라벨 우측 인라인 텍스트 액션(`저장됨 · 제거`)으로 배치합니다.
- **Open-Canvas Tables & Full-Bleed Mobile Lists**:
  - 데스크톱(`4`, `4-B`, `5`)은 외곽 박스 없는 Haekii UI 오픈 캔버스 테이블(`.coop-table`). 비호버 행 구분선은 양 끝이 휘지 않는 직선 수평선을 유지하며, `border-radius: 8px`는 `:hover` + `border-bottom-color: transparent` 상태에만 적용합니다.
  - `멤버 · 에이전트 · AI 키` 리스트는 단일 컬럼 3단계 정렬 순환(미정렬 `↕`, 활성 `#14161B` `↑`/`↓`, `오름차순 → 내림차순 → 해제`, 중복 `정렬 초기화` 버튼 미사용)을 지원하며, 모바일은 단일 `[정렬키 ↑]` 버튼을 제공합니다.
  - `팀` 목록은 수동 순서 정렬이 기준이므로 컬럼 정렬 화살표 없이 모든 행 좌측에 6점 드래그 핸들(`⋮⋮`) 수직 레일(`draggable="true"`)을 배치합니다.
  - 멤버 상세(`4-E`, `4-EM`)는 보기·수정 통합형(필수·선택 개인정보 포함, 변경 시 하단 L2 Dirty Action Bar 등장). 초대(`4-F`, `4-FM`)와 탈퇴 확인(`4-G`, `4-GM`)은 `16px` 모달 / `20px` 바텀 시트 리퀴드 글래스 오버레이.
  - 되돌리기 어려운 파괴적 작업은 대상 이름 대신 `탈퇴` · `삭제` 같은 범용 확인어 텍스트 입력 일치 확인을 거쳐야 위험 버튼(`#DC2626`)을 활성화합니다.
  - 모바일(`4-M`, `4-BM`, `5-M`)은 외곽 카드 없는 풀블리드 오픈 리스트(`px-5`, `ml-[72px] mr-5` 얇은 인셋 구분선, 팀 하위 항목은 `ml-[60px]`).
- **Flat Vector Agent Studio**: 순수 2D SVG 기하학 실루엣 + 살짝 기울어진 타원 눈, 선택 색상 동기화 실루엣 피커(`7px` 타일), 3가지 표정(`기본 · 생각 중 · 완료`), 멀티라인 소개 입력. 데스크톱(`4-C`, `4-D`)도 중앙 집중 설정 셸 `760px` 컬럼 안에서 상하 흐름으로 구성합니다. 상단 고정 헤더(`← 에이전트`, `24px` 아바타 · 이름 · 핸들 · 플랫 `● 활성` 배지 + `⋮` 버튼, 3개 언더라인 탭 `기본정보 · 실행 · 연결`) 아래 단일 스크롤 본문으로 배치합니다. 상시 저장 푸터나 모바일 상단 `저장` 버튼을 두지 않고, 변경된(Dirty) 상태에서만 하단 L2 Liquid Glass 알약 플로팅 액션 바(`되돌리기` · `저장`)가 올라옵니다.
  - `4-C`(`기본정보`): 상단 `680×168px` 도트 무대(중앙 아바타 + 플랫 면 표정 세그먼트 단일 구성) + 1줄 10색 피커 · `8×2` 모양 피커 · 기본 정보(`이름 · 핸들 · 멀티라인 소개 3~4줄`) · `응답 지침`(역할 프리셋 토널 칩 3개 + 멀티라인 지침 + 글자 수 카운터).
  - `4-D`(`실행`): 4행 오픈 토널 실행 엔진 라디오 리스트(`8px`) 아래 좌 라벨/우 컨트롤 수평 설정 행(`모델 · 추론 강도 · 호출 범위`).
  - `4-I` / `4-IM`(`연결`): `기본 연결`(워크스페이스 지식 · 팀 피드 · 장기 기억) · `스킬` · `외부 MCP` 3개 섹션을 오픈 리스트 + 토글 스위치로 구성합니다.
- **Liquid Glass (Mobile PhoneBar & Floating Chrome)**: `rgba(244, 244, 246, 0.72)` + 155° sheen + 상단 1px 흰 인셋 광택 + `blur(22px) saturate(190%)` + 부드러운 소프트 그림자.
- **Workspace & System Settings (`4-W/WM`, `4-WS/WSM`, `4-WS2/WSM2`, `4-WF/WFM`)**:
  - `워크스페이스 > 브랜딩`(`4-W/WM`): 단일 토널 라이브 프리뷰 무대 + 로고 · 아이콘 · 기본 정보.
  - `시스템 > 메일`(`4-WS/WSM`): `메일 발송` · `로그인 이메일 2단계 인증` 정책 토글, 균일한 2열 서버 연결 폼, `연결 테스트`. 꺼짐 상태(`4-WS2/WSM2`)에서는 `● 꺼짐` 배지 · 2FA 토글 잠금 · 안내 배너 · 테스트 입력/버튼 `disabled` 차단을 표시합니다.
  - `시스템 > 스토리지`(`4-WF/WFM`): 4행 오픈 토널 라디오(`로컬 스토리지 · Amazon S3 · Cloudflare R2 · S3 호환 MinIO/커스텀`) 아래 선택에 따라 로컬 CAS 요약 또는 외부 버킷 연결 폼과 `연결 테스트`를 전환합니다.
- **Empty States & Crew Assets (`4-B0/B0M`, `4-S0/S0M`)**: Haekii UI v0.9.0(ADR 0072) **Bite Crew 기본(`Glyph Crew` 화면 설정 전환 허용)** 자산을 사용합니다. 빈 상태(`DenEmptyState`)는 크루 3D 매트 WebP Scenes 7종(`empty · search · not-found · error · unselected · welcome · done`, `all-done` → `done` 매핑)을 기본으로 쓰며, `no-access` · `offline`은 테마 연동 순수 SVG `line-field`로 폴백합니다. 아바타는 정사각 중앙 안전 여백을 갖춘 경량 2D SVG(`avatarPresetDataUri({ crew, seed })`)를 사용합니다. 데이터 0건(`4-B0/B0M`)은 검색·필터와 상단 중복 주 CTA를 생략하고 빈 상태의 `+ 첫 에이전트 만들기` 단일 주 CTA에 집중합니다. 검색·필터 결과 없음(`4-S0/S0M`)은 활성 검색어(인라인 `×`)와 필터 필을 유지한 채 `검색 · 필터 초기화` 보조 버튼을 제공합니다.

## 5. Strict Anti-Slop Floor (Never Do)
- 이모지 금지, 순흑 금지, 브랜드 네온 글로우·그라디언트 금지
- 3열 동일 카드 행 및 가짜 통계·업타임 숫자 카드(`99.9%`, `124ms` 등) 금지
- 좌측 외곽 68px 별도 아이콘 레일 금지
- 메인 캔버스를 둥근 인셋 카드로 한 번 더 감싸기 금지 (`split` 기본)
- 사이드바 하단 유저 독 위 가로 구분선(`border-top`) 금지
- 이중 부유(Double Elevation) 금지: 모달 · 바텀 시트 · 유리 캡슐 · 도킹 패널(사이드바 · 우측 인스펙터) 내부에 `.liquid-glass-*` 또는 `shadow-*` 부유 요소 중첩 금지
- 중첩 카드(카드 안의 카드), 아웃라인 버튼 2개 나란히 배치 금지
- 데스크탑 검색바 풀폭 늘이기 금지 (220~280px 컴팩트 유지)
- 일회성 온보딩을 위해 사이드바에 가짜 메뉴 추가 금지 (사이드바 없는 `/onboarding` 전용 화면 사용)
- 3D 클레이·사진풍 에이전트 아바타 및 장식 라벨 금지
- 제네릭 샘플 이름 및 마케팅 클리셰 카피 금지

## Components

Stitch V2 공용 컴포넌트 시트는 `components/`에 있으며, `<!-- COMPONENT: name -->` 마커로 구분합니다.

- **Button & Surface Kit** (`@components/button.html`): `button-floating-primary`, `button-liquid-glass`, `button-liquid-capsule`, `button-filter-pill`, `button-primary`, `button-secondary`, `button-tertiary`, `button-icon`, `button-with-icon`
- **Input Field** (`@components/input-field.html`): `input-field-text`, `input-field-outlined`, `input-field-icon`
- **Select** (`@components/select.html`): `select-native`, `select-custom`
- **Typography** (`@components/typography.html`): `typography-display`, `typography-body`, `typography-label`, `typography-mono`

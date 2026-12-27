---
description: "셀프호스트 팀 워크스페이스 Cowork을 위한 차분하고 정돈된 라이트 우선(Light-First) 디자인 언어입니다. 무채색 잉크 블랙 프라이머리와 순수 중립 내비게이션 표면 위에 순백 작업 캔버스를 1px 헤어라인으로만 나누고, 진입 화면(초기 설정·초대 수락·로그인)에서는 Ordered Bayer 디더링 아트워크 무대로 따뜻한 정체성을 전달합니다. 도구가 작업 뒤로 자연스럽게 물러나는 고신뢰 업무용 UI를 지향합니다."
name: Cowork Soft Light Workspace (Ink Black Neutral)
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

# Design System: Cowork (UI v2)

> **Haekii UI 연동 규약 (v2)**: 이 문서는 Google Stitch V2 프로젝트(`9142113608756845957`)의 `DESIGN.md`와 1:1로 동기화됩니다. `@haekii-studio/ui@0.12.0` · `@haekii-studio/ui-react@0.12.0` 정식 `neutral` 단일 기본 테마, `solid` 기본 재질(3단계 사다리 `solid · frost · glass`), `@haekii-studio/ui/tailwind.css` 브리지를 직접 불러오며, Cowork 전용 레이아웃 프리미티브는 [`client/apps/web/src/app/styles/cowork-theme.css`](../../client/apps/web/src/app/styles/cowork-theme.css)에 둡니다. 관련 결정기록: [`ADR-0010`](../adr/0010-ui-v2-and-admin-ia.md), [`ADR-0011`](../adr/0011-domain-level-rbac-and-mobile-forms.md).

## 1. Visual Theme, Atmosphere & Taste Dials
셀프호스트 팀 워크스페이스 **Cowork**을 위한 차분하고 정돈된 라이트 우선(Light-First) 디자인 언어입니다. 무채색 쿨 뉴트럴 계열의 고요한 내비게이션 표면과 순백의 작업 캔버스를 1px 헤어라인으로만 나누고, 진입 화면(초기 설정·초대 수락·로그인)에서는 Ordered Bayer 디더링 아트워크 무대로 따뜻한 정체성을 전달합니다. 도구가 작업 뒤로 자연스럽게 물러나는 고신뢰 업무용 UI를 지향합니다.

- **Density:** `5 / 10` (Daily App Balanced: 차분한 여백과 빠른 스캔성 균형)
- **Variance:** `4 / 10` (Structured Calm: 진입 화면은 비대칭 2단 무대, 앱 내부는 일관된 Edge-to-Edge Split Shell)
- **Motion:** `3 / 10` (State-Driven 150ms: 장식 모션 금지, 상태 변화·피드백에만 절제된 전환 사용)
- **Mode:** `Operate` (업무용 앱·관리자 화면에서 화려함보다 일관성·스캔성·신뢰도 우선)

## 2. Color Palette & Roles
- **Pure Canvas** (`#FFFFFF` / `--hkui-sys-color-surface-default`): 메인 작업 캔버스, 활성 폼, 본문
- **Neutral Lowered** (`#F4F4F5` / `--hkui-sys-color-surface-lowered`): 통합 좌측 사이드바(워크스페이스 `232px` · 설정 `218px`), 읽기 전용·비활성 입력 칸, 차분한 보조 표면
- **App Rail Surface** (`#F4F4F5` L1 솔리드): 최상위 제품 전환 `56px` 레일(워크스페이스 사이드바와 `1px #E4E4E7` 수직선으로 구분, 하단 통합 유저 독 위에서 수직선 중단)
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
- **Icons**: Solar 아이콘 인라인 SVG(`duotone` 활성 / `linear` 비활성, `web/`는 `@iconify-json/solar` 빌드 추출 `@/shared/ui/icon`, Stitch는 `shared/solar-icons.js` `window.COWORK_SOLAR_ICONS` 40종 번들, Material Symbols 미사용)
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
- **Terminology**: 좌측 `워크스페이스` 그룹(`브랜딩` · `멤버` · `에이전트` · `팀` · `역할`)과 `1px #E4E4E7` 구분선 아래 `시스템` 그룹(`메일` · `스토리지`) 2그룹으로 구성합니다. 역할 상세 내부 탭은 `권한 | 멤버`를 사용하며 7개 도메인 × 단계형 15키 단일 권한 카탈로그와 1인 1역할 정책을 따릅니다(`ADR-0011`). 팀은 `@slug` 컬러 칩과 선택형 Solar 아이콘(Linear · hilos 스타일 팝오버 피커)을 사용합니다. 이전 제품 용어(`봇 · 팀원` 분리, `개인 에이전트`, 과장 카피)는 사용하지 않으며 `에이전트 · 멤버 · 팀 · 역할 · 워크스페이스`로 통일합니다. (`Git 연동` · `감사 로그`의 최종 IA 배치는 추후 확정합니다.)
- **Agent Label & Visual Distinction (워크스페이스 에이전트 구분 규칙)**: 웹 제품에는 개인 에이전트 개념을 두지 않고 워크스페이스 에이전트만 존재합니다. 1차 구분 신호는 **역할별 크루 · 아바타 형태 대비**(멤버 = 원형 `rounded-full` · **Bite Crew 5인** `donut/cheese/onigiri/pudding/mochi` / 에이전트 = 둥근 정사각 `rounded-[7~13px]` · **Glyph Crew 5인** 특수문자 크루 `asterisk/ampersand/plus/tilde/bang`)이며, 둘 다 `피규어(3D)` / `일러스트(2D)` / `픽셀(24×24 SVG)` 스타일 전환, 팀 Appearance Picker와 동일한 8색 팔레트·컬러 휠·HEX 배경 틴트, Active Storage CAS 이미지 업로드(+ `sharp` 지배적 색상 · WebP 파생 · `<SmoothImage>` 캐시 인식 · 초기화)를 지원합니다. 2차 보조 태그는 무채색 **`AI` 마이크로 태그**(`bg-haekii-subtle` `#F0F0F2`, `text-muted-slate-ink` `#63636B`, `10.5px` `font-medium`, `rounded-[4px]`, 보더 없음, `BOT`·`APP` 미사용)입니다. 접근성 `aria-label`·툴팁·탭·섹션 헤더는 정식 용어 `에이전트`를 사용합니다.
  - **메시지 타임라인**: 발화자 이름 옆에 무채색 `AI` 마이크로 태그를 표시해 사람과 에이전트 응답을 즉시 구분합니다.
  - **사이드바 `다이렉트 메시지`**: 아바타 형태 대비 + 에이전트 행에만 컴팩트 `AI` 마이크로 태그를 표시합니다.
  - **`조직` (`sprout` 아이콘 · `멤버 · 에이전트 · 팀`)**: `멤버 · 에이전트 · 팀` 3개 탭으로 일반 사용자도 워크스페이스의 사람·에이전트·팀 구조를 한곳에서 둘러보고 바로 대화를 시작할 수 있습니다. `에이전트` 탭에서는 둥근 정사각 실루엣과 무채색 `AI` 마이크로 태그·실행 엔진을 함께 표기합니다.
  - **우측 `참여자 패널`**: `에이전트 (N)` · `멤버 (N)` 섹션을 분리하므로 개별 행에는 중복 `AI` 태그를 생략합니다.
- **Extension 3-Layer Separation (확장 3계층 분리)**:
  - **연결 제품 (Apps)**: `iframe + Cowork SSO(OAuth PKCE)`로 연결된 독립 외부 웹 제품. 좌측 `56px` 제품 전환 레일에만 배치하고 선택 시 풀블리드로 엽니다.
  - **재사용 UI 블록 (Blocks / A2UI)**: 대화 흐름 안이나 우측 패널에서 바로 조작하는 선언형 UI 부품(승인 카드, 투표, 요약, 미니 폼). 레일·사이드바 메뉴를 따로 두지 않습니다.
  - **스킬 · MCP**: 에이전트 및 외부 로컬 코딩 에이전트용 지식·도구 계층.

## 4. Signature Surfaces & Components
- **Dither Entry Stage** (`/setup`, `/invite`, `/login`): 블러 아트워크 풀블리드 배경 + 중앙 920px 플로팅 카드(`18px` 곡률, `border: 1px solid rgba(255,255,255,0.78)` + 상단 인셋 광택 + 소프트 그림자, `1.05fr` Ordered Bayer 디더링 아트워크 | `1fr` 고명료 반투명 순백 `filled` 폼 + 최하단 브랜드 푸터). 모바일은 상단 디더링 배너 위 `rounded-t-[20px]` 시트에 상단 1px 흰 광택을 더합니다.
- **Workspace Body Shell (App Rail `56px` + Workspace Sidebar `232px` + Participant Panel)**: 기존 "외곽 68px 아이콘 레일 금지" 조항을 역할 한정 허용 규칙으로 대체합니다.
  - **좌측 제품 전환 레일 (`56px`, `#F4F4F5` L1 솔리드)**: 오직 최상위 제품 전환(`워크스페이스 ↔ 독립 연결 제품`)에만 쓰며 Cowork 내부 메뉴를 올리지 않습니다. 최상단에 워크스페이스 로고를 고정하고, `1px #E4E4E7` 수평 구분선 아래 각 연결 제품의 고유 컬러·벡터 로고 타일과 하단 원형 **나침반 `탐색` 버튼**(연결 제품 · 스킬 · MCP 탐색 및 등록 진입점)을 배치합니다.
  - **워크스페이스 사이드바 (`232px`, `#F4F4F5` L1 솔리드, 워크스페이스 선택 시에만 표시)**: 외부 제품은 레일로 분리하고 `익스텐션`은 나침반 `탐색`으로 통합하며, `캘린더`는 코어에 두지 않고 필요한 조직이 외부 연결 제품으로 붙입니다. 상단 워크스페이스 헤더 + 빠른 검색(`Ctrl+K`), 상단 고정 **`조직`**(`sprout` 아이콘: `멤버 · 에이전트 · 팀` 3탭) 단일 항목, **`채널 · 그룹`**(`▾`/`▸` 접기·열기 아코디언 토글 + 접힘 시 미읽음 총계 배지 + `[+]`, 각 항목 호버 설정 `⚙` 진입점), **`다이렉트 메시지`**(`▾`/`▸` 접기·열기 아코디언 토글 + 접힘 시 미읽음 총계 배지 + `[+]`, 각 항목 호버 설정 `⚙` 진입점) 순서로 구성합니다.
  - **모바일 하단 `PhoneBar` (`[ 알림 | 홈 | 앱 | 내 프로필 ]` + 분리 원형 `검색`)**: 워크스페이스 루트 `/`를 모바일 `홈` 허브(상단 워크스페이스 이름 · `조직` 진입 행 + `채널 · 그룹` · `다이렉트 메시지` 아코디언)로 두고 진입 시 `홈`을 기본 활성화합니다. 좌측 `알림`(`bell`, 미읽음 배지), 중앙 `홈`(`home`), `앱`(`widget-4`), 4번째 **원형 내 프로필 아바타**(`UserAvatar`, 열림 시 링 강조 · 바텀 필 자리에서 위로 펼쳐지는 상향 확장 시트에 내 프로필 카드 → `/account` · 관리자 시 워크스페이스 관리 → `/admin` · 익스텐션 탐색 → `/catalog` · 로그아웃 배치)와 오른쪽에 한 칸 띄운 동일 높이 원형 `검색` 버튼(`/search` 풀페이지 통합 검색)으로 구성합니다.
  - **채팅 UI 패턴 (사람 협업 · 에이전트 협업 공통)**: 채널 북마크 바, 캡슐 날짜 필 + `여기부터 새 메시지` 구분선, 5분 연속 메시지 그룹핑(좌측 거터 호버 시각), 인용 답장 연결선, 코드 블록(언어 헤더 + `복사`), PDF 문서 인라인 프리뷰 · PR/링크 언펄 카드, **Solar 아이콘 구조화 반응 필**(이모지 금지), 스레드 아바타 스택 요약 행, 우상단 L2 호버 액션 툴바, 라이브 타이핑 인디케이터, 리치 컴포저(`Aa` 서식 툴바 · 인용 답장 도킹 · 첨부 대기 칩 · 예약 전송). 에이전트 대화는 중첩 박스 대신 **통합 세로 타임라인 스텝퍼**(사고 과정 + 도구 실행), 응답 하단 액션 바, 대기열 + `중지` 버튼을 사용합니다.
  - **대화방 유형별 설정 4종 분리**: `채널 설정`(`C-4` · `C-4M`: 개요 · 알림 3단계 · 참여자 · 기본 참여 에이전트 · 북마크 · 보관), `그룹 대화 설정`(`C-5`: 개요 · 참여자 · 알림 · 비공개 채널 전환 · 나가기), `사람 1:1 DM 설정`(`C-6`: 프로필 · 알림/음소거 · 상단 고정 · 공유 파일/링크 · 목록에서 숨기기), `에이전트 1:1 DM 설정`(`C-7`: 모델/추론 오버라이드 · 도구 승인 예외 · 세션/문맥/예약 작업 · 알림/고정).
  - **외부 제품 풀블리드 모드**: 외부 제품을 선택하면 `232px` 워크스페이스 사이드바가 완전히 사라지고 `56px` 레일 + 남은 화면 100% 풀블리드 `iframe` 영역으로 전환해 사이드바 충돌을 없앱니다.
  - **우측 토글 `참여자 패널` (`260px`, `#FFFFFF` L1 도킹 솔리드)**: 대화방 헤더 토글 버튼으로 열고 닫으며, 방 참여 `에이전트`와 `멤버` 목록을 섹션으로 분리해 보여 줍니다(좌측 `1px #E4E4E7` 수직선만 사용, 유리·그림자 중첩 금지).
  - **메인 작업 캔버스**: 풀블리드 순백 `#FFFFFF` 캔버스를 유지하며 인셋 플로팅 박스 래퍼로 감싸지 않습니다. 데스크톱 대화방 타임라인과 채팅 입력 박스는 전체 너비로 늘이지 않고 `max-w-[720px]` 중앙 정렬 컬럼으로 가독 폭을 유지합니다.
- **Liquid Glass Floating Page Header**: 불투명 상단 바·하단 보더 없이 `56px` 투명 플로팅 헤더 + 상단 프로그레시브 그라데이션 페이드를 기본으로 사용합니다. 제목·브레드크럼은 캔버스 위 플레인 텍스트로 두고, 좌측 원형 버튼(데스크톱 사이드바 토글·모바일 하위 화면 뒤로가기)과 우측 보조 액션 캡슐만 리퀴드 글래스로 띄웁니다(유리 위 유리 중첩 금지). 대표 CTA는 브랜드 알약(데스크톱) 또는 원형(모바일)으로 분리합니다.
- **Centered Fullscreen Settings Shell (관리자 · 개인 설정 공통)**: 예외 없이 모든 관리자(`4`, `4-B`, `4-C`, `4-D`, `4-R`, `4-RD`, `4-RU`, `5`, `5-B`) · 개인 설정 화면에 동일한 셸을 적용합니다. 좌측 `flex: 1 0 218px` `#F4F4F5` 내비게이션은 워크스페이스 이름 헤더 아래 `1px #E4E4E7` 수평 구분선(`.settings-nav-divider`), `워크스페이스` 그룹(`브랜딩 · 멤버 · 에이전트 · 팀 · 역할`)과 `1px` 수평 구분선 아래 `시스템` 그룹(`메일 · 스토리지`, `6px` `rounded-selector`)으로 구성합니다(하단 유저 독 미표시). AI 키 · 모델 설정은 `에이전트` 페이지 내부 `에이전트 | 설정` 2탭으로 통합해 별도 `AI` 그룹을 두지 않습니다. 우측 `flex: 1 0 824px` `#FFFFFF` 영역 안에 `760px` 콘텐츠 컬럼(내부 `px-10`, 실폭 `680px`)과 `64px` 탈출 레일(`.liquid-glass-btn` 원형 `×` + `ESC`)을 배치합니다(`1280px` 기준 좌우 `119px` 대칭 여백, 상단 `pt-9` 수평선 정렬).
- **3-Space Sidebar Switching & Mobile Settings List**:
  - 데스크톱: `workspace`(풀블리드) · `admin`(중앙 집중 설정 셸, 우측 상단 `× / ESC`) · `account`(중앙 집중 설정 셸, 우측 상단 `× / ESC`).
  - 모바일 관리자·개인 설정 진입 시 하단 `PhoneBar`를 숨기고, `#F4F4F5` 바탕 위 순백 면 그룹 리스트(`rounded-[14px]`, 좌측 Solar 아이콘 + 우측 `>`) + 우측 상단 원형 `×` 닫기 목록 화면(`4-0M. AdminSettingsMenuMobile`)을 진입점으로 사용합니다.
  - 하위 설정 화면(`4-M`, `4-BM`, `4-CM`, `4-DM`, `4-IM`, `4-EM`, `5-M`)은 하단 `PhoneBar` 없이 상단 좌측 원형 `←` 버튼으로 상위 목록으로 돌아갑니다.
  - 모바일 상세 화면(`4-CM`, `4-DM`, `4-IM`, `4-EM`)은 텔레그램식 중앙 대형 프로필 헤더로 통일합니다. 상단 플로팅 바(`.cowork-page-bar::before` 가림막 비활성화)에는 버튼만 투명하게 띄우고(멤버 상세는 우측 `⋮` 생략), 양쪽 버튼 사이 중앙 공간에 `72~76px` 대형 아바타 + 유일한 H1 이름 + 메타 + `bg-calm-emerald-bg`(`● 활성`) 배지를 배치합니다. `4-CM`(`기본정보`)은 중앙 아바타가 실시간 미리보기를 겸하므로 중복 도트 무대 박스를 두지 않고 본문 첫 줄에 플랫 표정 세그먼트만 배치합니다.
- **Bottom User Dock (디스코드식 하단 통합 유저 독)**: 일반 워크스페이스 · 외부 제품 풀블리드 모드 전용(중앙 집중 설정 셸 미표시). 상단 가로 구분선(`border-top`) 없이 Tonal Mist `#EBEBED` L1 단일 평면 인셋 박스로 분리합니다. 알림 벨은 멘션 · 에이전트 승인 요청 · 미읽음 공지 · 외부 앱 알림이 모이는 글로벌 `받은함` 진입점입니다.
  - **워크스페이스 모드 (`56px` 레일 + `232px` 사이드바 = `288px`)**: 알림 벨과 사용자 아바타 블록이 레일과 사이드바를 가로질러 하나로 묶입니다(`m-2`, `rounded-[10px]`, 좌측 아바타·이름·상태 / 우측 알림 벨·설정 버튼). 레일과 사이드바 사이 `1px #E4E4E7` 수직선은 이 박스 위에서 멈춥니다.
  - **외부 제품 풀블리드 모드 (`56px` 레일만 표시)**: 같은 하단 독이 `56px` 레일 폭 안으로 세로 압축(`[벨]`, `[설정]`, `[아바타]`)되어 `iframe`을 가리지 않으면서 글로벌 앵커를 유지합니다.
- **Surface Elevation & Zero Double-Elevation Rule (단일 부유 원칙 · L0/L1/L2)**:
  - **L0 바탕 캔버스**: 메인 캔버스(`#FFFFFF`), 에이전트 스튜디오 도트 무대(`#FAFAFA`), 진입 블러 배경. L2 부유 효과(Liquid Glass · 그림자)는 상단 플로팅 헤더 · 우측 `× / ESC` 탈출 레일 · 워크스페이스 하단 `PhoneBar` · 하단 변경 사항 저장 바(Dirty Action Bar) · 모달/바텀 시트/진입 카드에만 한정합니다.
  - **L1 도킹 솔리드 패널**: 좌측 사이드바(`#F4F4F5`), 우측 인스펙터(`#FFFFFF`). 솔리드 평면으로 유지하며 그 위에 유리·그림자 크롬을 얹지 않습니다.
  - **L2 부유 표면**: 플로팅 헤더 버튼·캡슐, `PhoneBar`, 모달(`16px`), 바텀 시트(`20px`), 진입 카드(`18px`), 무대 유리 카드. 내부 자식 요소에 `.liquid-glass-*`, `.liquid-primary-pill`, `shadow-*`, `backdrop-filter`를 다시 적용하지 않습니다.
  - **같은 면 색조 구분 (Same-Plane Tonal Fill)**: L1·L2 내부의 닫기(`×`), 활성 탭, 세그먼트 썸, 버튼은 부유 효과 대신 배경 색조 대비(`bg-surface-lowered`, `bg-tonal-mist`, `bg-haekii-subtle`, `bg-pure-canvas` + 1px hairline)만으로 구분합니다.
- **Buttons (Dual-Radius · Crisp-vs-Pill Rule)**:
  - **플로팅 크롬 (`9999px` 원·알약)**: 상단 플로팅 헤더, 우측 `× / ESC` 탈출 버튼, `PhoneBar`, 하단 변경 사항 저장 바(및 내부 `되돌리기` · `저장` 알약), 필터 칩, 토글 스위치. 대표 CTA는 `.liquid-primary-pill`(`#14161B`, 높이 `36px`, 상단 1px 인셋 광택 + 소프트 그림자, 데스크톱 알약 / 모바일 원형), 보조 액션은 `.liquid-glass-btn` / `.liquid-glass-capsule`으로 분리합니다.
  - **고정 · 폼 · 모달 · 인스펙터 내부 (`8px` `rounded-field`)**: 주 브랜드 버튼(`#14161B`, 순백 글자, 네온 글로우 없음)은 화면당 최대 1개, 인라인 보조 버튼은 순백 면 + 연한 1px 보더(`bg-pure-canvas border-[#DFDFE4] hover:bg-soft-cloud`), 모달 `×` · 행 `⋮` · 필터 필 · 상태 배지 · 세그먼트 바깥 트랙은 보더 없는 순수 면(tonal fill)으로 유지합니다. 아웃라인 버튼 2개 나란히 배치 금지.
- **Modals, Mobile Full-Page Forms & Bottom Sheets**: 데스크톱 모달은 정돈된 곡률(`16px` `rounded-overlay`) + 고명료 반투명 유리 표면(`rgba(255,255,255,0.88)`, `blur(28px) saturate(190%)`, 상단 1px 흰 광택) + 같은 면 토널 채움 닫기(`×`) 버튼(`rounded-selector` `6px`, `bg-surface-lowered`, 그림자·유리 금지)으로 구성합니다. 내부 입력 칸과 하단 액션 버튼은 `8px`(`rounded-field`)을 유지합니다.
  - **모바일 복합 생성 · 편집 폼**: `4-FM`(멤버 초대), `4-TCM`(새 팀 만들기), `4-RCM`(새 역할 만들기), `5-BM`(AI 키 연결), 새 에이전트, 멤버 배정 등 다필드 폼은 바텀 시트 대신 풀페이지 `<dialog>`(`ResponsiveFormDialog`, `.cowork-mobile-fullpage-dialog`)로 열어 키보드 가림과 스크롤 중첩을 방지합니다.
  - **모바일 바텀 시트 (`20px`)**: 짧은 파괴적 확인(`4-GM`, `4-RXM`)과 `(i)` 보조 안내 시트에만 사용합니다.
  - **보조 정책 안내 `(i)` 트리거 (`4-RU` / `4-RUM`)**: 역할 상세 `멤버` 탭의 1인 1역할 안내는 상시 인라인 알러트 박스로 두지 않고 `(i)` 정보 아이콘 버튼으로 제공합니다(데스크톱 `Popover` / 모바일 컴팩트 `BottomSheet`).
- **Inputs & Forms (3단계 명암 · 틴티드 헤어라인 규칙)**: 라벨은 입력 칸 위, `8px` 둥글기, 도움말·오류는 아래. 섹션 내부는 상단 라벨 2열 균일 그리드(모바일 1열 풀폭, `h-10` 통일).
  - **(1) 편집 가능 입력칸**(`input` · `select` · `textarea` · 검색창): 밝은 미색 면 `#FAFAFA` + 연한 1px 보더 `border-whisper-divider/85`(hover `#D1D1D6`, focus `#FFFFFF` + `#14161B` 링).
  - **(2) 인라인 보조 버튼**(`테스트 발송` · `연결 테스트` · `로고 변경` · `+ 스킬 추가` · `취소` · `검색 · 필터 초기화`): 순백 `#FFFFFF` + 연한 1px 보더 `#DFDFE4`(행당 아웃라인 버튼 최대 1개).
  - **(3) 읽기 전용 · 비활성 칸**: 한 톤 가라앉은 `#F4F4F5` 면(읽기 전용은 보더 없음, 비활성은 연한 점선 보더). 시크릿 `제거`는 라벨 우측 인라인 텍스트 액션(`저장됨 · 제거`)으로 배치합니다.
- **Open-Canvas Tables & Full-Bleed Mobile Lists**:
  - 데스크톱(`4`, `4-B`, `5`)은 외곽 박스 없는 Haekii UI 오픈 캔버스 테이블(`.cowork-table`). 비호버 행 구분선은 양 끝이 휘지 않는 직선 수평선을 유지하며, `border-radius: 8px`는 `:hover` + `border-bottom-color: transparent` 상태에만 적용합니다.
  - `멤버 · 에이전트 · AI 키` 리스트는 단일 컬럼 3단계 정렬 순환(미정렬 `↕`, 활성 `#14161B` `↑`/`↓`, `오름차순 → 내림차순 → 해제`, 중복 `정렬 초기화` 버튼 미사용)을 지원하며, 모바일은 단일 `[정렬키 ↑]` 버튼을 제공합니다.
  - `팀` 목록은 수동 순서 정렬이 기준이므로 컬럼 정렬 화살표 없이 모든 행 좌측에 6점 드래그 핸들(`⋮⋮`) 수직 레일(`draggable="true"`)을 배치합니다.
  - 멤버 상세(`4-E`, `4-EM`)는 보기·수정 통합형(필수·선택 개인정보 포함, 변경 시 하단 L2 Dirty Action Bar 등장). 초대(`4-F`, `4-FM`)와 탈퇴 확인(`4-G`, `4-GM`)은 `16px` 모달 / `20px` 바텀 시트 리퀴드 글래스 오버레이.
  - 되돌리기 어려운 파괴적 작업은 대상 이름 대신 `탈퇴` · `삭제` 같은 범용 확인어 텍스트 입력 일치 확인을 거쳐야 위험 버튼(`#DC2626`)을 활성화합니다.
  - 모바일(`4-M`, `4-BM`, `5-M`)은 외곽 카드 없는 풀블리드 오픈 리스트(`px-5`, `ml-[72px] mr-5` 얇은 인셋 구분선, 팀 하위 항목은 `ml-[60px]`).
- **Crew Avatar Studio (`4-C`, `4-CM`, `/account`)**: 사용자와 에이전트 모두 `CrewAvatarPicker`(멤버 = Bite Crew 5인 원형 / 에이전트 = Glyph Crew 5인 둥근 정사각)로 통일합니다. `피규어(3D)` / `일러스트(2D)` / `픽셀(24×24 SVG)` 스타일 세그먼트, 팀 Appearance Picker와 동일한 8색 스와치 + 커스텀 컬러 휠 + HEX 입력, 드래그 앤 드롭 이미지 업로드(Active Storage CAS · 지배적 색상 추출 · WebP 파생 · 초기화)를 단일 컴포넌트에서 제공합니다. 데스크톱(`4-C`, `4-D`)은 중앙 집중 설정 셸 `760px` 컬럼 안에서 상하 흐름으로 구성하며, 상단 고정 헤더(`← 에이전트`, `24px` 아바타 · 이름 · 핸들 · 플랫 `● 활성` 배지 + `⋮` 버튼, 3개 언더라인 탭 `기본정보 · 실행 · 연결`) 아래 단일 스크롤 본문으로 배치합니다. 상시 저장 푸터나 모바일 상단 `저장` 버튼을 두지 않고, 변경된(Dirty) 상태에서만 하단 L2 Liquid Glass 알약 플로팅 액션 바(`되돌리기` · `저장`)가 올라옵니다.
  - `4-C`(`기본정보`): `CrewAvatarPicker`(`crew="glyph"`) · 기본 정보(`이름 · 핸들 · 멀티라인 소개 3~4줄`) · `응답 지침`(역할 프리셋 토널 칩 3개 + 멀티라인 지침 + 글자 수 카운터).
  - `4-D`(`실행`): 4행 오픈 토널 실행 엔진 라디오 리스트(`8px`) 아래 좌 라벨/우 컨트롤 수평 설정 행(`모델 · 추론 강도 · 호출 범위`).
  - `4-I` / `4-IM`(`연결`): `기본 연결`(워크스페이스 지식 · 대화 기록 · 장기 기억) · `스킬` · `외부 MCP` 3개 섹션을 오픈 리스트 + 토글 스위치로 구성합니다.
- **Liquid Glass (Mobile PhoneBar & Floating Chrome)**: `rgba(244, 244, 246, 0.72)` + 155° sheen + 상단 1px 흰 인셋 광택 + `blur(22px) saturate(190%)` + 부드러운 소프트 그림자.
- **Workspace & System Settings (`4-W/WM`, `4-WS/WSM`, `4-WS2/WSM2`, `4-WF/WFM`)**:
  - `워크스페이스 > 브랜딩`(`4-W/WM`): 단일 토널 라이브 프리뷰 무대 + 로고 · 아이콘 · 기본 정보.
  - `시스템 > 메일`(`4-WS/WSM`): `메일 발송` · `로그인 이메일 2단계 인증` 정책 토글, 균일한 2열 서버 연결 폼, `연결 테스트`. 꺼짐 상태(`4-WS2/WSM2`)에서는 `● 꺼짐` 배지 · 2FA 토글 잠금 · 안내 배너 · 테스트 입력/버튼 `disabled` 차단을 표시합니다.
  - `시스템 > 스토리지`(`4-WF/WFM`): 4행 오픈 토널 라디오(`로컬 스토리지 · Amazon S3 · Cloudflare R2 · S3 호환 MinIO/커스텀`) 아래 선택에 따라 로컬 CAS 요약 또는 외부 버킷 연결 폼과 `연결 테스트`를 전환합니다.
- **Empty States & Crew Assets (`4-B0/B0M`, `4-S0/S0M`)**: Haekii UI **Bite Crew(멤버 아바타 · 기본 빈 상태) / Glyph Crew(에이전트 아바타)** 역할 분리 자산을 사용합니다. 빈 상태(`CoworkEmptyState`)는 Bite Crew 3D 매트 WebP Scenes 7종(`empty · search · not-found · error · unselected · welcome · done`, `all-done` → `done` 매핑)을 기본으로 쓰며, `no-access` · `offline`은 테마 연동 순수 SVG `line-field`로 폴백합니다. 아바타는 `피규어(3D WebP)` / `일러스트(2D SVG)` / `픽셀(24×24 SVG)`와 8색 배경 틴트 및 업로드 이미지(`SmoothImage`)를 지원하며, 화면 설정(`display.tsx`)에서는 별도 크루 전환 토글 대신 입체감(`Flat · Soft · Deep`)만 노출합니다. 입체감(`Soft · Deep`) 라이트 모드에서는 `@haekii-studio/ui@0.12.0`의 `--hkui-sys-bevel-rim-bottom`으로 하단 이중선을 제거하고, `tabs(filled)` · `segmented-control`의 연한 트랙 보더 및 동심 곡률(`10px - 4px - 1px = 5px`)을 유지합니다. 외부 앱 공간(`/explore`, `/apps/$slug`)은 데스크톱 워크스페이스 사이드바를 숨기고 56px 단독 레일만 표시하며, 모바일에서 실제 앱이 열린 상태(`/apps/$slug`, `/explore?app=<slug>`)에서는 하단 `PhoneBar`를 숨기고 상단 `←` 뒤로가기 버튼을 제공합니다. 데이터 0건(`4-B0/B0M`)은 검색·필터와 상단 중복 주 CTA를 생략하고 빈 상태의 `+ 첫 에이전트 만들기` 단일 주 CTA에 집중합니다. 검색·필터 결과 없음(`4-S0/S0M`)은 활성 검색어(인라인 `×`)와 필터 필을 유지한 채 `검색 · 필터 초기화` 보조 버튼을 제공합니다.

## 5. Strict Anti-Slop Floor (Never Do)
- 이모지 금지, 순흑 금지, 브랜드 네온 글로우·그라디언트 금지
- 3열 동일 카드 행 및 가짜 통계·업타임 숫자 카드(`99.9%`, `124ms` 등) 금지
- 좌측 제품 전환 레일(`56px`)에 Cowork 내부 메뉴 중복 배치 금지 (최상위 제품 전환 전용)
- 개인 에이전트 개념 및 `개인 봇` · `내 봇` · `사내 봇` 분리 금지 (워크스페이스 에이전트 단일 모델)
- 사이드바에 외부 연결 `앱` 섹션 중복 배치 금지 (외부 제품은 좌측 `56px` 레일 전용)
- 메인 캔버스를 둥근 인셋 카드로 한 번 더 감싸기 금지 (`split` 기본)
- 사이드바 하단 통합 유저 독 위 가로 구분선(`border-top`) 금지 및 레일·사이드바 수직선이 독 내부를 관통하는 배치 금지
- 이중 부유(Double Elevation) 금지: 모달 · 바텀 시트 · 유리 캡슐 · 도킹 패널(사이드바 · 우측 인스펙터) 내부에 `.liquid-glass-*` 또는 `shadow-*` 부유 요소 중첩 금지
- 중첩 카드(카드 안의 카드), 아웃라인 버튼 2개 나란히 배치 금지
- 데스크탑 검색바 풀폭 늘이기 금지 (220~280px 컴팩트 유지)
- 일회성 온보딩을 위해 사이드바에 가짜 메뉴 추가 금지 (사이드바 없는 `/onboarding` 전용 화면 사용)
- 사진풍 가짜 사람 얼굴 스톡 이미지 및 장식 라벨 금지
- 제네릭 샘플 이름 및 마케팅 클리셰 카피 금지

## Components

Stitch V2 공용 컴포넌트 시트는 `components/`에 있으며, `<!-- COMPONENT: name -->` 마커로 구분합니다.

- **Button & Surface Kit** (`@components/button.html`): `button-floating-primary`, `button-liquid-glass`, `button-liquid-capsule`, `button-filter-pill`, `button-primary`, `button-secondary`, `button-tertiary`, `button-icon`, `button-with-icon`
- **Input Field** (`@components/input-field.html`): `input-field-text`, `input-field-outlined`, `input-field-icon`
- **Select** (`@components/select.html`): `select-native`, `select-custom`
- **Typography** (`@components/typography.html`): `typography-display`, `typography-body`, `typography-label`, `typography-mono`

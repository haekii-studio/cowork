# Design System: Co-op

> **Haekii UI 쇼케이스 규약 (v1)**: 이 문서는 Google Stitch 표준 `DESIGN.md` 규격을 따르며, 실제 CSS 토큰 진실 원천(SSOT)은 [`web/src/app/styles/coop-theme.css`](../../web/src/app/styles/coop-theme.css)에 둡니다.

## 1. Visual Theme & Atmosphere
셀프호스트 팀 워크스페이스 **Co-op**을 위한 차분하고 정돈된 라이트 우선(Light-First) 디자인 언어입니다. 포슬린 라벤더 계열의 고요한 내비게이션 표면과 순백의 작업 캔버스를 1px 헤어라인으로만 나누고, 진입 화면(초기 설정·초대 수락·로그인)에서는 Ordered Bayer 디더링 아트워크 무대로 따뜻한 정체성을 전달합니다. 게이머 잡음, 과한 그라디언트, 중첩 카드를 배제하고 부드러운 **해요체**로 대화합니다.

## 2. Color Palette & Roles
*(OKLCH 계산 엔진은 `coop-theme.css`의 `--hkui-thm-*` 변수에서 자동 파생되며, 아래 Hex는 라이트 모드 기준 해석값입니다.)*

- **Pure Canvas** (`#FFFFFF` / `--hkui-sys-color-surface-default`) — 메인 작업 캔버스, 활성 폼, 채팅 본문
- **Porcelain Lavender** (`#F5F4F8` / `--hkui-sys-color-surface-lowered`) — 통합 좌측 216~248px 사이드바, 차분한 보조 표면
- **Soft Cloud** (`#FAF9FC` / `--hkui-sys-color-surface-raised`) — 캐릭터 스튜디오 스테이지, 가벼운 호버 표면
- **Tonal Mist** (`#EAE7F3` / `--hkui-sys-color-neutral-fill-quiet`) — 상단 보더 없는 인셋 하단 유저 독, 활성 내비게이션 필
- **Deep Charcoal Ink** (`#181726` / `--hkui-sys-color-text-normal`) — 제목·본문 주 텍스트 (`#000000` 순흑 금지)
- **Muted Slate Ink** (`#6C6A7E` / `--hkui-sys-color-text-quiet`) — 보조 설명, 메타 정보, 비활성 아이콘
- **Whisper Divider** (`rgba(24, 23, 38, 0.08)` / `--hkui-sys-color-surface-border`) — 1px 헤어라인 구조 구분선
- **Haekii Soft Violet** (`#6B5CE7` / `--hkui-sys-color-brand-fill-loud`) — 단일 브랜드 포인트(주 CTA, 활성 인디케이터, 포커스 링; 네온 글로우 금지)

## 3. Typography & Iconography
- **UI Sans**: `Pretendard Variable` (`word-break: keep-all`, 타이트한 제목 자간 `-0.025em`, 본문 14~15px, 편안한 행간 1.55~1.6)
- **Monospace**: 시스템 모노스페이스 — 워크스페이스 URL, 초대 링크, 6자리 이메일 인증 코드, 마스킹된 API 키 힌트
- **Icons**: `@iconify-json/solar` 빌드 추출 인라인 SVG (`@/shared/ui/icon`) — 활성 `duotone`, 비활성 `linear` 통일
- **Copy Tone**: 담백하고 친근한 **해요체** (`다시 만나서 반가워요`, `함께 일할 팀원을 초대해 보세요`). 마케팅 호객 문구(`30초 만에`) 및 특정 회사 제품명 하드코딩 금지.

## 4. Signature Surfaces & Components
- **Dither Entry Stage** (`/setup`, `/invite/$token`, `/login`): 블러 아트워크 풀블리드 배경 + 중앙 920px 둥근 플로팅 카드(`1.05fr` WebGL/Canvas Ordered Bayer 디더링 아트워크 | `1fr` 미니멀 `filled` 폼 + 하단 `BrandMark` 푸터).
- **Edge-to-Edge Split Shell**: 기본 레이아웃은 `split`. 단일 좌측 사이드바(외곽 68px 좁은 아이콘 레일 금지) + 1px 구분선 + 풀블리드 메인 캔버스(인셋 플로팅 박스 래퍼 금지).
- **3-Space Sidebar Switching**: `workspace`(워크스페이스) · `admin`(`← 워크스페이스로` + `봇 · AI` / `조직 · 보안` / `연동`) · `account`(`← 워크스페이스로` + 개인 설정). 중복 상단 부제 줄 없이 복귀 링크만 깔끔하게 배치.
- **Bottom User Dock**: 상단 가로 구분선(`border-top`) 없이 부드러운 Tonal Mist 인셋 박스로 분리.
- **Liquid Glass (Mobile PhoneBar & Floating Chrome)**: `rgba(255,255,255,0.44)` + 155° sheen + 3중 인셋 Fresnel 스페큘러 + `blur(18px) saturate(210%)`.
- **Flat Vector Bot Studio**: 3D 클레이·사진 슬롭 대신 순수 2D SVG 기하학 실루엣 + 살짝 기울어진 타원 눈(`BotAvatar`), 선택 색상이 그대로 동기화되는 실루엣 피커, 3가지 실시간 표정(`기본 · 생각 중 · 완료`), **멀티라인 `<Textarea>` 소개 입력**.

## 5. Anti-Patterns (Strictly Banned)
- 좌측 외곽 68px 별도 아이콘 레일 금지
- 메인 캔버스를 둥근 인셋 카드로 한 번 더 감싸기 금지 (`split` 기본)
- 사이드바 하단 유저 독 위 가로 구분선 금지
- 중첩 카드(카드 안의 카드), 아웃라인 버튼 2개 나란히 배치 금지
- 데스크탑 검색바 풀폭 늘이기 금지 (240~280px 컴팩트 유지)
- 가짜 통계·업타임 숫자 카드(`99.9%` 등) 및 순흑(`#000000`)·네온 글로우 금지
- 일회성 온보딩을 위해 사이드바에 가짜 `홈` 메뉴 추가 금지 (사이드바 없는 `/onboarding` 전용 화면 사용)

# 아이콘 권장 가이드 및 내장 컴포넌트 자산 (`@haekii-studio/ui`)

Haekii UI는 범용 UI 아이콘 팩을 패키지에 묶어 두지 않습니다(ADR 0057). 앱의 성격에 맞는 검증된 외부 아이콘 라이브러리를 골라 쓰고, 컴포넌트 전용 그림 자산(빈 상태 일러스트·아바타 프리셋)만 필요한 서브패스로 불러옵니다.

## 1. 아이콘 라이브러리 추천과 연동

### 인기 아이콘 라이브러리 추천

프로젝트에 이미 표준 아이콘 라이브러리가 없다면 아래 네 가지 중 하나를 골라 앱 전체에 일관되게 사용합니다.

| 라이브러리             | 설치 예시                                                      | 특징 · 추천 상황                                                                                    | 라이선스              |
| ---------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------- |
| **Lucide** (기본 권장) | `lucide-react` / `lucide-angular` / `lucide`                   | 깔끔한 균일 선(1.5~2px), 트리셰이킹과 프레임워크 생태계 지원이 가장 넓음. 업무용 웹 앱 기본값       | ISC                   |
| **Solar (Iconify)**    | `@iconify-json/solar` + `@iconify/react` 또는 `@iconify/utils` | 부드러운 라운드·스쿼클 감성(`-linear`, `-bold-duotone`, `-bold`). Haekii UI 확인 사이트 공식 아이콘 | CC BY 4.0 (출처 표기) |
| **Phosphor**           | `@phosphor-icons/react` / `@iconify-json/ph`                   | 6가지 웨이트(`thin`~`duotone`) 일관 전환이 필요한 제품, 디자인 밀도가 높은 인터페이스               | MIT                   |
| **Tabler**             | `@tabler/icons-react` / `@iconify-json/tabler`                 | 5,000+ 아이콘으로 대시보드·어드민·데이터 도구의 특수 도메인 아이콘까지 한 세트로 해결               | MIT                   |

### 컴포넌트 슬롯에 아이콘 넣기

Haekii UI의 버튼·배지·탭·사이드바·입력 칸 슬롯은 어떤 SVG 아이콘이든 `currentColor`와 크기 규칙(`1em` 또는 컴포넌트 토큰)에 맞춰 정렬합니다.

```tsx
// React + Lucide 예시
import { Plus, Search } from "lucide-react";
import { Button } from "@haekii-studio/ui-react";

<Button color="brand" start={<Plus size={16} aria-hidden="true" />}>
  새 문서
</Button>;
<Button variant="outlined" iconOnly aria-label="검색">
  <Search size={16} aria-hidden="true" />
</Button>;
```

- 글자 옆 장식 아이콘에는 `aria-hidden="true"`를 붙입니다.
- 아이콘 전용 버튼에는 반드시 버튼에 `aria-label`을 부여합니다.

### 컴포넌트 자체 기본 아이콘 10종 전역 교체 (`@haekii-studio/ui/core/icons`)

날짜 선택기·콜아웃·토스트·셀렉트·콤보박스가 자체적으로 그리는 최소 기본 아이콘 10종(`calendar`, `close`, `check`, `chevron-down`, `chevron-left`, `chevron-right`, `info`, `success`, `warning`, `danger`)은 별도 설치 없이 기본 내장되어 있습니다. 앱에서 쓰는 외부 아이콘 라이브러리 스타일과 통일하려면 앱 진입점에서 `configureIcons()`를 1회 호출합니다.

```ts
import { configureIcons, resetIcons } from "@haekii-studio/ui/core/icons";

// 1) 내장 10종의 표현만 변경 ("linear" | "duotone" | "solid")
configureIcons({}, { variant: "duotone" });

// 2) 특정 자리(또는 10종 전체)를 프로젝트 아이콘 SVG로 교체
configureIcons({
  calendar:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">...</svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">...</svg>',
});

// 필요 시 기본값 복원
resetIcons();
```

## 2. 빈 상태(`EmptyState`) 크루 씬 7종 (`@haekii-studio/ui/assets/empty-state`)

`EmptyState`는 크루별 **Scenes 7종**(`illustration` 슬롯, `art="3d" | "2d"`)을 기본 표현으로 제공합니다.

- **상태 7종 (`SceneKind`)**:
  - `empty`: 빈 화면 (초기 상태·데이터 없음)
  - `search`: 검색·필터 결과 없음
  - `not-found`: 404 · 존재하지 않는 페이지/항목
  - `error`: 50X · 서버/불러오기 오류
  - `unselected`: 목록-상세 분할 보기 미선택
  - `welcome`: 첫 방문 환영 화면
  - `done`: 할 일·알림·검토 모두 완료
- **표현 스타일**: `클레이(3D WebP)` · `일러스트(2D SVG)` (아바타는 `클레이 · 일러스트 · 픽셀` 3종 지원).

```tsx
import { EmptyState } from "@haekii-studio/ui-react";
import biteDone from "@haekii-studio/ui/assets/crews/bite/3d/scenes/done.webp";

<EmptyState
  art="3d"
  illustration={<img src={biteDone} alt="" loading="lazy" decoding="async" />}
  title="모든 알림을 확인했습니다"
  description="새 알림이 도착하면 여기에 표시됩니다."
/>;
```

```ts
// 2D 일러스트 크루 씬 헬퍼
import { scene2dDataUri } from "@haekii-studio/ui/assets/empty-state";
```

> Cowork 래퍼(`CoworkEmptyState`)에서는 `all-done`을 `done`으로, `no-access` · `offline`을 `error`로 매핑해 모든 빈 상태를 크루 씬(`클레이` · `일러스트`)으로 일관되게 렌더링합니다.

## 3. 아바타(`Avatar`) 기본 프리셋 (`@haekii-studio/ui/assets/avatars`)

`Avatar` 컴포넌트에서 프로필 사진이 없는 사용자·팀을 표현하는 시드 기반 결정적 SVG(`viewBox="0 0 128 128"`) 36종입니다. 확인 사이트 `/components/avatar/#avatar-presets`에서 시드 미리보기와 코드 복사를 할 수 있습니다.

- **스타일 3종 × 각 12종**:
  - `aura` (`aura-01` ~ `aura-12`): 오로라 그라데이션 + 표정
  - `pastel` (`pastel-01` ~ `pastel-12`): 파스텔 말랑 도형 + 표정
  - `tile` (`tile-01` ~ `tile-12`): 단색 컬러 표정 타일

```ts
import { avatarPresetDataUri, pickAvatar } from "@haekii-studio/ui/assets/avatars";

const src = avatarPresetDataUri({ style: "aura", seed: user.email });
const { id, name, svg, dataUri } = pickAvatar(user.id, "pastel");
```

주요 내보내기: `AVATAR_PRESET_STYLES`, `AURA_PRESETS`, `PASTEL_PRESETS`, `TILE_PRESETS`, `listAvatarPresets`, `renderAvatarPresetSvg`, `pickAvatar`, `avatarPresetDataUri`, `hashSeed`.

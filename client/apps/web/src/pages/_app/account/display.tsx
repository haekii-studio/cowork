import { createFileRoute } from "@tanstack/react-router";
import { Button, SegmentedControl } from "@haekii-studio/ui-react";
import {
  useFellowTheme,
  type FellowArtworkDitherStyle,
  type FellowColorScheme,
  type FellowDepth,
  type FellowMaterial,
  type FellowScale,
  type FellowShellLayout,
} from "@/shared/model/theme-store";
import { FellowToggle } from "@/shared/ui/fellow-toggle";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";
import { SettingRow } from "@/shared/ui/setting-row";

export const Route = createFileRoute("/_app/account/display")({
  component: AccountDisplayPage,
});

/**
 * S-4. 개인 설정 · 화면 (/account/display).
 */
function AccountDisplayPage() {
  const {
    scheme,
    setScheme,
    layout,
    setLayout,
    scale,
    setScale,
    material,
    setMaterial,
    depth,
    setDepth,
    resetSurfaceEffects,
    artworkDitherStyle,
    setArtworkDitherStyle,
    artworkShimmer,
    setArtworkShimmer,
  } = useFellowTheme();

  const materialLabel = material === "frost" ? "프로스트" : "솔리드";
  const depthLabel = depth === "raised" ? "입체" : "면";

  return (
    <SettingsPageFrame
      title="화면"
      mobileTitle="화면"
      backTo="/account"
      description="밝기 모드, 화면 배치, 크기와 재질 · 입체감을 원하는 대로 맞출 수 있어요."
    >
      <section aria-label="화면 모드" className="flex flex-col divide-y divide-surface">
        <SettingRow
          title="화면 모드"
          description="기기 설정 또는 라이트 · 다크 고정"
          control={
            <SegmentedControl
              label="화면 모드"
              size="m"
              fit="content"
              value={scheme}
              onValueChange={(value) => setScheme(value as FellowColorScheme)}
              options={[
                { value: "system", label: "시스템" },
                { value: "light", label: "라이트" },
                { value: "dark", label: "다크" },
              ]}
            />
          }
        />

        <SettingRow
          title="레이아웃"
          description="워크스페이스 · 빌더 배치 (설정은 항상 Flat)"
          control={
            <SegmentedControl
              label="레이아웃"
              size="m"
              fit="content"
              value={layout}
              onValueChange={(value) => setLayout(value as FellowShellLayout)}
              options={[
                { value: "inset", label: "Inset" },
                { value: "flat", label: "Flat" },
              ]}
            />
          }
        />

        <SettingRow
          title="화면 크기"
          description="버튼과 여백 크기를 조절해요."
          control={
            <SegmentedControl
              label="화면 크기"
              size="m"
              fit="content"
              value={scale}
              onValueChange={(value) => setScale(value as FellowScale)}
              options={[
                { value: "95", label: "작게" },
                { value: "100", label: "기본" },
                { value: "105", label: "크게" },
              ]}
            />
          }
        />
      </section>

      <section aria-label="재질 · 입체감" className="border-t border-surface pt-6 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet m-0">
            재질 · 입체감
          </h2>
          <button
            type="button"
            className="inline-flex items-center min-h-9 px-2 -mr-2 text-[12px] font-medium text-quiet hover:text-normal transition-colors"
            onClick={resetSurfaceEffects}
          >
            기본값 복원
          </button>
        </div>

        {/* 실시간 미리보기 무대 */}
        <div
          className="fellow-dot-stage relative rounded-[14px] border border-surface p-4 flex flex-wrap items-center justify-between gap-3 overflow-hidden"
          aria-label="재질 및 입체감 미리보기"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="accent" size="m">
              주요 버튼
            </Button>
            <Button variant="outlined" size="m">
              보조 버튼
            </Button>
            <div className="fellow-liquid-glass-capsule px-2.5 gap-1.5">
              <Icon name="sparkles" size={14} className="text-quiet" />
              <span className="text-[12px] font-medium text-normal">플로팅 캡슐</span>
            </div>
          </div>
          <div className="fellow-menu-popover flex items-center gap-2 px-3 py-2 min-w-[160px]">
            <Icon name="layers" size={15} className="text-quiet shrink-0" />
            <div className="flex flex-col leading-tight">
              <span className="text-[12px] font-medium text-normal">떠 있는 표면</span>
              <span className="text-[10.5px] text-quiet">
                {materialLabel} · {depthLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col divide-y divide-surface">
          <SettingRow
            title="재질"
            description="프로스트는 떠 있는 창과 헤더에 반투명 흐림을 적용해요."
            control={
              <SegmentedControl
                label="재질"
                size="m"
                fit="content"
                value={material}
                onValueChange={(value) => setMaterial(value as FellowMaterial)}
                options={[
                  { value: "solid", label: "솔리드" },
                  { value: "frost", label: "프로스트" },
                ]}
              />
            }
          />

          <SettingRow
            title="입체감"
            description="입체는 상단 림과 은은한 외곽 그림자를 더해요."
            control={
              <SegmentedControl
                label="입체감"
                size="m"
                fit="content"
                value={depth}
                onValueChange={(value) => setDepth(value as FellowDepth)}
                options={[
                  { value: "flat", label: "면" },
                  { value: "raised", label: "입체" },
                ]}
              />
            }
          />
        </div>
      </section>

      <section aria-label="화면 효과" className="border-t border-surface pt-6 flex flex-col gap-2">
        <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
          화면 효과
        </h2>
        <div className="flex flex-col divide-y divide-surface">
          <SettingRow
            layout="stack"
            title="아트워크 디더링 스타일"
            description="로그인 배경 아트워크의 디더링 질감을 선택해요."
            control={
              <SegmentedControl
                label="아트워크 디더링 스타일"
                size="m"
                fit="equal"
                className="w-full sm:w-auto"
                value={artworkDitherStyle}
                onValueChange={(value) => setArtworkDitherStyle(value as FellowArtworkDitherStyle)}
                options={[
                  { value: "bayer", label: "베이어" },
                  { value: "halftone", label: "컬러 도트" },
                  { value: "palette", label: "10색 팔레트" },
                ]}
              />
            }
          />

          <SettingRow
            title="배경 아트워크 물결 쉬머"
            description="로그인 배경에 천천히 빛이 흔들리는 효과를 켜요. 모션 축소 설정이 켜져 있으면 멈춰요."
            control={
              <FellowToggle
                checked={artworkShimmer}
                ariaLabel="배경 아트워크 물결 쉬머"
                onChange={setArtworkShimmer}
              />
            }
          />
        </div>
      </section>
    </SettingsPageFrame>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { Button, SegmentedControl } from "@haekii-studio/ui-react";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import {
  useCoworkTheme,
  type CoworkArtworkDitherStyle,
  type CoworkColorScheme,
  type CoworkDepth,
  type CoworkMaterial,
  type CoworkScale,
  type CoworkShellLayout,
} from "@/shared/model/theme-store";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";

export const Route = createFileRoute("/_app/account/display")({
  component: AccountDisplayPage,
});

/**
 * S-4. 개인 설정 · 화면 (/account/display).
 */
function AccountDisplayPage() {
  const isMobile = useIsMobile();
  const segmentSize = isMobile ? "m" : "s";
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
  } = useCoworkTheme();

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
        <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">화면 모드</span>
            <span className="text-[12.5px] text-quiet">
              기기 설정을 따르거나 라이트 · 다크 모드로 고정해요.
            </span>
          </div>
          <SegmentedControl
            label="화면 모드"
            size={segmentSize}
            fit="content"
            value={scheme}
            onValueChange={(value) => setScheme(value as CoworkColorScheme)}
            options={[
              { value: "system", label: "시스템" },
              { value: "light", label: "라이트" },
              { value: "dark", label: "다크" },
            ]}
          />
        </div>

        <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">레이아웃</span>
            <span className="text-[12.5px] text-quiet">
              워크스페이스와 빌더 화면의 배치를 선택해요. 설정 화면은 항상 Flat으로 표시돼요.
            </span>
          </div>
          <SegmentedControl
            label="레이아웃"
            size={segmentSize}
            fit="content"
            value={layout}
            onValueChange={(value) => setLayout(value as CoworkShellLayout)}
            options={[
              { value: "inset", label: "Inset" },
              { value: "flat", label: "Flat" },
            ]}
          />
        </div>

        <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">화면 크기</span>
            <span className="text-[12.5px] text-quiet">
              버튼과 여백의 크기를 취향에 맞게 조절해요.
            </span>
          </div>
          <SegmentedControl
            label="화면 크기"
            size={segmentSize}
            fit="content"
            value={scale}
            onValueChange={(value) => setScale(value as CoworkScale)}
            options={[
              { value: "95", label: "작게" },
              { value: "100", label: "기본" },
              { value: "105", label: "크게" },
            ]}
          />
        </div>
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
          className="cowork-dot-stage relative rounded-[14px] border border-surface p-4 flex flex-wrap items-center justify-between gap-3 overflow-hidden"
          aria-label="재질 및 입체감 미리보기"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="accent" size="s">
              주요 버튼
            </Button>
            <Button variant="outlined" size="s">
              보조 버튼
            </Button>
            <div className="cowork-liquid-glass-capsule px-2.5 gap-1.5">
              <Icon name="sparkles" size={14} className="text-quiet" />
              <span className="text-[12px] font-medium text-normal">플로팅 캡슐</span>
            </div>
          </div>
          <div className="cowork-menu-popover flex items-center gap-2 px-3 py-2 min-w-[160px]">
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
          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">재질</span>
              <span className="text-[12.5px] text-quiet">
                기본은 불투명한 솔리드이며, 프로스트를 고르면 떠 있는 창과 헤더에 반투명 배경 흐림이 적용돼요.
              </span>
            </div>
            <SegmentedControl
              label="재질"
              size={segmentSize}
              fit="content"
              value={material}
              onValueChange={(value) => setMaterial(value as CoworkMaterial)}
              options={[
                { value: "solid", label: "솔리드" },
                { value: "frost", label: "프로스트" },
              ]}
            />
          </div>

          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">입체감</span>
              <span className="text-[12.5px] text-quiet">
                기본은 그림자가 없는 면이며, 입체를 고르면 상단 림과 은은한 외곽 그림자가 적용돼요.
              </span>
            </div>
            <SegmentedControl
              label="입체감"
              size={segmentSize}
              fit="content"
              value={depth}
              onValueChange={(value) => setDepth(value as CoworkDepth)}
              options={[
                { value: "flat", label: "면" },
                { value: "raised", label: "입체" },
              ]}
            />
          </div>
        </div>
      </section>

      <section aria-label="화면 효과" className="border-t border-surface pt-6 flex flex-col gap-2">
        <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
          화면 효과
        </h2>
        <div className="flex flex-col divide-y divide-surface">
          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">아트워크 디더링 스타일</span>
              <span className="text-[12.5px] text-quiet">
                로그인 배경 아트워크의 디더링 질감을 선택해요.
              </span>
            </div>
            <SegmentedControl
              label="아트워크 디더링 스타일"
              size={segmentSize}
              fit="content"
              value={artworkDitherStyle}
              onValueChange={(value) => setArtworkDitherStyle(value as CoworkArtworkDitherStyle)}
              options={[
                { value: "bayer", label: "베이어" },
                { value: "halftone", label: "컬러 도트" },
                { value: "palette", label: "10색 팔레트" },
              ]}
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">배경 아트워크 물결 쉬머</span>
              <span className="text-[12.5px] text-quiet">
                로그인 배경에 천천히 빛이 흔들리는 효과를 켜요. 모션 축소 설정이 켜져 있으면 멈춰요.
              </span>
            </div>
            <CoworkToggle
              checked={artworkShimmer}
              ariaLabel="배경 아트워크 물결 쉬머"
              onChange={setArtworkShimmer}
            />
          </div>
        </div>
      </section>
    </SettingsPageFrame>
  );
}

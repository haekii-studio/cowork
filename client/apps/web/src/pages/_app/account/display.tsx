import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Button, SegmentedControl } from "@haekii-studio/ui-react";
import { avatarPresetDataUri, type AvatarCrew } from "@haekii-studio/ui/assets/avatars";
import {
  useCoworkTheme,
  type CoworkArtworkDitherStyle,
  type CoworkColorScheme,
  type CoworkDepthLevel,
  type CoworkScale,
  type CoworkShellLayout,
  type CoworkTransparency,
} from "@/app/providers/theme-store";
import { meQueryOptions } from "@/shared/api/cowork-api";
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
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const {
    scheme,
    setScheme,
    layout,
    setLayout,
    scale,
    setScale,
    transparency,
    setTransparency,
    depthLevel,
    setDepthLevel,
    resetSurfaceEffects,
    crew,
    setCrew,
    artworkDitherStyle,
    setArtworkDitherStyle,
    artworkShimmer,
    setArtworkShimmer,
  } = useCoworkTheme();

  const avatarSrc = avatarPresetDataUri({ crew, seed: user.id });
  const transparencyLabel = transparency === "frosted" ? "Frosted" : "Solid";
  const depthLabel =
    depthLevel === "flat" ? "Flat" : depthLevel === "soft" ? "Soft" : "Deep";

  return (
    <SettingsPageFrame
      title="화면"
      mobileTitle="화면"
      backTo="/account"
      description="밝기 모드, 화면 배치, 크기와 투명도 · 입체감을 원하는 대로 맞출 수 있어요."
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
            size="s"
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
              분할은 화면 끝까지 넓게 채우고, 카드형은 본문을 둥근 카드로 띄워 보여 줘요.
            </span>
          </div>
          <SegmentedControl
            label="레이아웃"
            size="s"
            fit="content"
            value={layout}
            onValueChange={(value) => setLayout(value as CoworkShellLayout)}
            options={[
              { value: "split", label: "분할" },
              { value: "inset", label: "카드형" },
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
            size="s"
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

      <section aria-label="투명도 · 입체감" className="border-t border-surface pt-6 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet m-0">
            투명도 · 입체감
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
          aria-label="투명도 및 입체감 미리보기"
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
              <span className="text-[10.5px] text-quiet font-mono">
                {transparencyLabel} · {depthLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col divide-y divide-surface">
          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">투명도</span>
              <span className="text-[12.5px] text-quiet">
                기본은 불투명한 Solid이며, Frosted를 고르면 떠 있는 창과 헤더에 반투명 배경 흐림이 적용돼요.
              </span>
            </div>
            <SegmentedControl
              label="투명도"
              size="s"
              fit="content"
              value={transparency}
              onValueChange={(value) => setTransparency(value as CoworkTransparency)}
              options={[
                { value: "solid", label: "Solid" },
                { value: "frosted", label: "Frosted" },
              ]}
            />
          </div>

          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">입체감</span>
              <span className="text-[12.5px] text-quiet">
                기본은 그림자가 없는 Flat이며, Soft · Deep으로 림과 그림자 깊이를 높여요. Frosted와 Deep을 함께 켜면 글래스 효과가 적용돼요.
              </span>
            </div>
            <SegmentedControl
              label="입체감"
              size="s"
              fit="content"
              value={depthLevel}
              onValueChange={(value) => setDepthLevel(value as CoworkDepthLevel)}
              options={[
                { value: "flat", label: "Flat" },
                { value: "soft", label: "Soft" },
                { value: "deep", label: "Deep" },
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
              size="s"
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

      <section aria-label="크루 캐릭터" className="border-t border-surface pt-6 flex flex-col gap-2">
        <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
          크루 캐릭터
        </h2>
        <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={avatarSrc}
              alt=""
              className="w-10 h-10 rounded-full bg-surface-lowered border border-surface shrink-0"
            />
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">기본 크루</span>
              <span className="text-[12.5px] text-quiet">
                프로필 아바타와 빈 화면 일러스트에 쓸 기본 크루예요.
              </span>
            </div>
          </div>
          <SegmentedControl
            label="크루 캐릭터"
            size="s"
            fit="content"
            value={crew}
            onValueChange={(value) => setCrew(value as AvatarCrew)}
            options={[
              { value: "bite", label: "Bite Crew (간식)" },
              { value: "glyph", label: "Glyph Crew (기호)" },
            ]}
          />
        </div>
      </section>
    </SettingsPageFrame>
  );
}

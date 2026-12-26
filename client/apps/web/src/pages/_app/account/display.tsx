import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Button, SegmentedControl } from "@haekii-studio/ui-react";
import { avatarPresetDataUri, type AvatarCrew } from "@haekii-studio/ui/assets/avatars";
import {
  useCoworkTheme,
  type CoworkArtworkDitherStyle,
  type CoworkColorScheme,
  type CoworkDepth,
  type CoworkMaterial,
  type CoworkScale,
  type CoworkShellLayout,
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
    material,
    setMaterial,
    depth,
    setDepth,
    surfaceOpacity,
    setSurfaceOpacity,
    surfaceBlur,
    setSurfaceBlur,
    shadowStrength,
    setShadowStrength,
    resetSurfaceEffects,
    crew,
    setCrew,
    artworkDitherStyle,
    setArtworkDitherStyle,
    artworkShimmer,
    setArtworkShimmer,
  } = useCoworkTheme();

  const avatarSrc = avatarPresetDataUri({ crew, seed: user.id });
  const isSolid = material === "solid";
  const isFlat = depth === "flat";

  return (
    <SettingsPageFrame
      title="화면"
      mobileTitle="화면"
      backTo="/account"
      description="밝기 모드, 화면 배치, 크기와 표면 재질 · 입체감을 원하는 대로 맞출 수 있어요."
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

      <section aria-label="표면 · 입체감" className="border-t border-surface pt-6 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet m-0">
            표면 · 입체감
          </h2>
          <button
            type="button"
            className="text-[12px] font-medium text-quiet hover:text-normal transition-colors"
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
              <span className="text-[10.5px] text-quiet font-mono">
                {material} · {depth}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col divide-y divide-surface">
          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">표면 재질</span>
              <span className="text-[12.5px] text-quiet">
                기본은 단색 면이며, 반투명 · 글래스를 고르면 떠 있는 창과 헤더에 일괄 적용돼요.
              </span>
            </div>
            <SegmentedControl
              label="표면 재질"
              size="s"
              fit="content"
              value={material}
              onValueChange={(value) => setMaterial(value as CoworkMaterial)}
              options={[
                { value: "solid", label: "면" },
                { value: "frost", label: "반투명" },
                { value: "glass", label: "글래스" },
              ]}
            />
          </div>

          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <label htmlFor="cowork-opacity-range" className="text-[13.5px] font-medium text-normal">
                표면 불투명도
              </label>
              <span className="text-[12.5px] text-quiet">
                {isSolid
                  ? "반투명 · 글래스 재질에서 조절해요."
                  : "떠 있는 헤더, 메뉴, 입력창의 불투명도를 일괄 조절해요."}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0 sm:w-[220px]">
              <input
                id="cowork-opacity-range"
                type="range"
                min={50}
                max={96}
                step={2}
                value={surfaceOpacity}
                disabled={isSolid}
                onChange={(e) => setSurfaceOpacity(Number(e.target.value))}
                className="flex-1 accent-[var(--hkui-sys-color-brand-fill-loud)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              />
              <span className="w-[38px] text-right font-mono text-[12px] text-quiet tabular-nums">
                {isSolid ? "100%" : `${surfaceOpacity}%`}
              </span>
            </div>
          </div>

          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <label htmlFor="cowork-blur-range" className="text-[13.5px] font-medium text-normal">
                블러 강도
              </label>
              <span className="text-[12.5px] text-quiet">
                {isSolid
                  ? "반투명 · 글래스 재질에서 조절해요."
                  : "배경 흐림(backdrop blur) 세기를 일괄 조절해요."}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0 sm:w-[220px]">
              <input
                id="cowork-blur-range"
                type="range"
                min={0}
                max={32}
                step={1}
                value={surfaceBlur}
                disabled={isSolid}
                onChange={(e) => setSurfaceBlur(Number(e.target.value))}
                className="flex-1 accent-[var(--hkui-sys-color-brand-fill-loud)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              />
              <span className="w-[38px] text-right font-mono text-[12px] text-quiet tabular-nums">
                {isSolid ? "0px" : `${surfaceBlur}px`}
              </span>
            </div>
          </div>

          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">입체감</span>
              <span className="text-[12.5px] text-quiet">
                기본은 그림자 없는 평면이며, 입체를 켜면 버튼 · 카드 · 오버레이에 림과 그림자가 더해져요.
              </span>
            </div>
            <SegmentedControl
              label="입체감"
              size="s"
              fit="content"
              value={depth}
              onValueChange={(value) => setDepth(value as CoworkDepth)}
              options={[
                { value: "flat", label: "평면" },
                { value: "raised", label: "입체" },
              ]}
            />
          </div>

          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <label htmlFor="cowork-shadow-range" className="text-[13.5px] font-medium text-normal">
                그림자 강도
              </label>
              <span className="text-[12.5px] text-quiet">
                {isFlat
                  ? "입체 모드에서 조절해요."
                  : "입체 모드에서 드리우는 그림자 진하기를 조절해요."}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0 sm:w-[220px]">
              <input
                id="cowork-shadow-range"
                type="range"
                min={0}
                max={80}
                step={4}
                value={shadowStrength}
                disabled={isFlat}
                onChange={(e) => setShadowStrength(Number(e.target.value))}
                className="flex-1 accent-[var(--hkui-sys-color-brand-fill-loud)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              />
              <span className="w-[38px] text-right font-mono text-[12px] text-quiet tabular-nums">
                {isFlat ? "0%" : `${shadowStrength}%`}
              </span>
            </div>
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

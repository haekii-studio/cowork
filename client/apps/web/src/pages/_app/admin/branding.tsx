import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import {
  generateBrandingIconPack,
  validateLogoFile,
  type GeneratedBrandingIconPack,
} from "@/features/branding/icon-pack-generator";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";

export const Route = createFileRoute("/_app/admin/branding")({
  validateSearch: (search: Record<string, unknown>): { tab?: "branding" | "smtp" } =>
    search.tab === "smtp" ? { tab: "smtp" } : {},
  beforeLoad: ({ search }) => {
    if (search.tab === "smtp") {
      throw redirect({ to: "/admin/mail" });
    }
  },
  component: AdminBrandingPage,
});

const ICON_BG_PRESETS = [
  { label: "라이트", value: "#FAFAFA", paddingRatio: 0.12 },
  { label: "화이트", value: "#FFFFFF", paddingRatio: 0.12 },
  { label: "잉크 블랙", value: "#14161B", paddingRatio: 0.12 },
  { label: "블루", value: "#2563EB", paddingRatio: 0.12 },
] as const;

const PADDING_PRESETS = [
  { label: "꽉 차게", value: 0, previewPx: 4 },
  { label: "보통", value: 0.12, previewPx: 10 },
  { label: "여유 있게", value: 0.2, previewPx: 16 },
] as const;

const THEME_COLOR_PRESETS = [
  { label: "잉크 블랙", value: "#14161B" },
  { label: "라이트", value: "#F4F4F5" },
  { label: "블루", value: "#2563EB" },
  { label: "틸", value: "#28B4A6" },
  { label: "크림슨", value: "#DC2626" },
] as const;

function DefaultLogoSvg({
  size,
  darkIcon = false,
  bgColor = "#FFFFFF",
}: {
  size?: number;
  darkIcon?: boolean;
  bgColor?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={size ? "shrink-0" : "w-full h-full"}
      aria-hidden="true"
    >
      {darkIcon ? (
        <>
          <rect
            x="3"
            y="3"
            width="11"
            height="11"
            rx="3.5"
            fill={bgColor === "#2563EB" ? "#FFFFFF" : "#A1A1AA"}
          />
          <rect
            x="10"
            y="10"
            width="11"
            height="11"
            rx="3.5"
            stroke="#FFFFFF"
            strokeWidth="2"
            fill={bgColor}
            fillOpacity="0.85"
          />
        </>
      ) : (
        <>
          <rect x="3" y="3" width="11" height="11" rx="3.5" fill="#14161B" />
          <rect
            x="10"
            y="10"
            width="11"
            height="11"
            rx="3.5"
            stroke="#14161B"
            strokeWidth="2"
            fill="#FFFFFF"
            fillOpacity="0.88"
          />
        </>
      )}
    </svg>
  );
}

/**
 * 4-W / 4-WM. 관리자 · 워크스페이스 · 브랜딩 (/admin/branding).
 */
function AdminBrandingPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [previewMode, setPreviewMode] = useState<"light" | "dark">("light");
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [taglineDraft, setTaglineDraft] = useState<string | null>(null);
  const [themeColorDraft, setThemeColorDraft] = useState<string | null>(null);
  const [themeHexInput, setThemeHexInput] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [iconBgColor, setIconBgColor] = useState("#FAFAFA");
  const [paddingRatio, setPaddingRatio] = useState<number>(0.12);
  const [transparentFavicon, setTransparentFavicon] = useState(true);
  const [generatedPack, setGeneratedPack] = useState<GeneratedBrandingIconPack | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  const name = nameDraft ?? branding.name;
  const tagline = taglineDraft ?? branding.tagline;
  const themeColor = themeColorDraft ?? branding.themeColor;
  const themeInputVal = themeHexInput ?? themeColor;

  useEffect(() => {
    if (!selectedFile) return;
    let cancelled = false;
    void generateBrandingIconPack(selectedFile, {
      backgroundColor: iconBgColor,
      paddingRatio,
      transparentFavicon,
    })
      .then((pack) => {
        if (!cancelled) {
          setGeneratedPack(pack);
          setFormError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setGeneratedPack(null);
          setFormError(
            err instanceof Error ? err.message : "아이콘 세트를 생성하지 못했어요.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setGenerating(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedFile, iconBgColor, paddingRatio, transparentFavicon]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const identityChanged =
        name.trim() !== branding.name ||
        tagline.trim() !== branding.tagline ||
        themeColor.trim().toLowerCase() !== branding.themeColor.toLowerCase();

      let latest = branding;
      if (identityChanged) {
        latest = await coworkApi.branding.update({
          name: name.trim(),
          tagline: tagline.trim(),
          themeColor: themeColor.trim(),
        });
      }
      if (generatedPack) {
        latest = await coworkApi.branding.uploadLogo(generatedPack.payload);
      }
      return latest;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(coworkQueryKeys.branding, updated);
      setNameDraft(null);
      setTaglineDraft(null);
      setThemeColorDraft(null);
      setThemeHexInput(null);
      setSelectedFile(null);
      setGeneratedPack(null);
      setFormError(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast.show({ title: "브랜딩 설정을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      setFormError(
        err instanceof ProblemDetailsError ? err.message : "브랜딩 설정 저장에 실패했어요.",
      );
    },
  });

  const resetLogoMutation = useMutation({
    mutationFn: coworkApi.branding.resetLogo,
    onSuccess: (updated) => {
      queryClient.setQueryData(coworkQueryKeys.branding, updated);
      setSelectedFile(null);
      setGeneratedPack(null);
      setFormError(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast.show({ title: "기본 로고로 복원했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "기본 로고 복원에 실패했어요.",
        color: "danger",
      });
    },
  });

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      validateLogoFile(file);
      setFormError(null);
      setGenerating(true);
      setSelectedFile(file);
    } catch (err) {
      setSelectedFile(null);
      setGeneratedPack(null);
      setFormError(err instanceof Error ? err.message : "지원하지 않는 이미지 형식이에요.");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleResetDraft = () => {
    setNameDraft(null);
    setTaglineDraft(null);
    setThemeColorDraft(null);
    setThemeHexInput(null);
    setSelectedFile(null);
    setGeneratedPack(null);
    setIconBgColor("#FAFAFA");
    setPaddingRatio(0.12);
    setTransparentFavicon(true);
    setFormError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const isDirty =
    name.trim() !== branding.name ||
    tagline.trim() !== branding.tagline ||
    themeColor.trim().toLowerCase() !== branding.themeColor.toLowerCase() ||
    Boolean(selectedFile) ||
    iconBgColor !== "#FAFAFA" ||
    paddingRatio !== 0.12 ||
    !transparentFavicon;

  const previewName = name.trim() || "워크스페이스";
  const hasCustomPreview = Boolean(generatedPack?.previews.logoDataUrl) || branding.hasCustomLogo;
  const previewLogoUrl = generatedPack?.previews.logoDataUrl ?? branding.logoUrl;
  const previewFaviconUrl = generatedPack?.previews.faviconDataUrl ?? branding.faviconUrl;
  const previewAppIconUrl =
    generatedPack?.previews.appleTouchIconDataUrl ?? branding.appleTouchIconUrl;

  const activePadPreset =
    PADDING_PRESETS.find((p) => p.value === paddingRatio) ?? PADDING_PRESETS[1];
  const darkIcon = iconBgColor === "#14161B" || iconBgColor === "#2563EB";
  const isDarkPreview = previewMode === "dark";

  return (
    <SettingsPageFrame
      title="브랜딩"
      description="워크스페이스 이름, 로고, 모바일 앱 아이콘을 관리해요."
      footer={
        <DirtyActionBar
          dirty={isDirty}
          saving={saveMutation.isPending || generating}
          onReset={handleResetDraft}
          onSave={() => {
            if (!name.trim()) {
              setFormError("워크스페이스 이름을 입력해 주세요.");
              return;
            }
            setFormError(null);
            saveMutation.mutate();
          }}
        />
      }
    >
      {formError ? (
        <div
          role="alert"
          className="rounded-[10px] bg-danger-quiet border border-danger-quiet px-4 py-2.5 text-[13px] text-danger-on-quiet"
        >
          {formError}
        </div>
      ) : null}

      {/* 1. 라이브 프리뷰 무대 */}
      <section
        aria-label="브랜딩 미리보기"
        className="rounded-[14px] border border-surface bg-surface-raised p-5 grid grid-cols-1 md:grid-cols-[1.22fr_1fr] gap-5 shrink-0"
      >
        <div className="flex flex-col gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] leading-4 font-semibold tracking-[0.02em] text-quiet">
              웹 · 사이드바 미리보기
            </span>
            <div
              role="group"
              aria-label="미리보기 색상 모드"
              className="inline-flex items-center p-0.5 rounded-selector bg-neutral-quiet/75 gap-0.5"
            >
              {(["light", "dark"] as const).map((mode) => {
                const active = previewMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPreviewMode(mode)}
                    className={
                      active
                        ? "h-9 md:h-6 px-3 md:px-2.5 rounded-[5px] bg-surface text-normal border border-surface text-[12px] md:text-[11px] font-medium transition-colors"
                        : "h-9 md:h-6 px-3 md:px-2.5 rounded-[5px] text-quiet hover:text-normal text-[12px] md:text-[11px] font-medium transition-colors"
                    }
                  >
                    {mode === "light" ? "라이트" : "다크"}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col">
            <div className="inline-flex items-center gap-2 self-start rounded-t-[8px] border border-b-0 border-surface bg-surface px-3 py-1.5 max-w-full">
              <span
                className="w-4 h-4 rounded-[4px] inline-flex items-center justify-center shrink-0 overflow-hidden"
                style={{ backgroundColor: transparentFavicon ? "transparent" : iconBgColor }}
              >
                {hasCustomPreview ? (
                  <img src={previewFaviconUrl} alt="" className="w-full h-full object-contain" />
                ) : (
                  <DefaultLogoSvg size={14} darkIcon={!transparentFavicon && darkIcon} bgColor={iconBgColor} />
                )}
              </span>
              <span className="text-[11.5px] leading-4 font-medium text-normal truncate">
                {previewName}
              </span>
            </div>
            <div
              className="rounded-[10px] rounded-tl-none px-3.5 py-3 flex items-center gap-3 transition-colors"
              style={{
                backgroundColor: isDarkPreview ? "#14161B" : "#F4F4F5",
                border: `1px solid ${isDarkPreview ? "#27272A" : "#E4E4E7"}`,
              }}
            >
              <div
                className="w-7 h-7 rounded-[7px] flex items-center justify-center shrink-0 overflow-hidden"
                style={{
                  backgroundColor: isDarkPreview ? "#1E1E22" : "#FFFFFF",
                  border: `1px solid ${isDarkPreview ? "#323238" : "#E4E4E7"}`,
                }}
              >
                {hasCustomPreview ? (
                  <img src={previewLogoUrl} alt="" className="w-[18px] h-[18px] object-contain" />
                ) : (
                  <DefaultLogoSvg size={18} darkIcon={isDarkPreview} bgColor="#1E1E22" />
                )}
              </div>
              <div className="flex flex-col min-w-0">
                <span
                  className="text-[14px] leading-5 font-semibold tracking-[-0.02em] truncate"
                  style={{ color: isDarkPreview ? "#FFFFFF" : "#14161B" }}
                >
                  {previewName}
                </span>
                <span
                  className="text-[11.5px] leading-4 truncate"
                  style={{ color: isDarkPreview ? "#A1A1AA" : "#63636B" }}
                >
                  {tagline}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t pt-4 md:border-t-0 md:pt-0 md:border-l border-surface md:pl-5 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] leading-4 font-semibold tracking-[0.02em] text-quiet">
              모바일 앱 아이콘
            </span>
            <span className="inline-flex items-center gap-1.5 shrink-0">
              <span
                className="w-2.5 h-2.5 rounded-full border border-surface"
                style={{ backgroundColor: themeColor }}
              />
              <span className="font-mono text-[11px] leading-4 text-quiet">
                {themeColor.toUpperCase()}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-3.5">
            <div
              className="w-[60px] h-[60px] rounded-[15px] border border-surface flex items-center justify-center shrink-0 overflow-hidden transition-all"
              style={{
                backgroundColor: iconBgColor,
                padding: `${activePadPreset.previewPx}px`,
              }}
            >
              {hasCustomPreview ? (
                <img src={previewAppIconUrl} alt="" className="w-full h-full object-contain" />
              ) : (
                <DefaultLogoSvg darkIcon={darkIcon} bgColor={iconBgColor} />
              )}
            </div>
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13px] font-medium text-normal truncate">{previewName}</span>
              <span className="font-mono text-[11px] leading-4 text-quiet whitespace-nowrap">
                180 · 192 · 512px 자동
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 로고 · 아이콘 설정 */}
      <section aria-label="로고 및 아이콘" className="flex flex-col gap-4">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          className="hidden"
          onChange={handleFileChange}
        />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-[52px] h-[52px] rounded-[12px] bg-surface-lowered border border-surface flex items-center justify-center shrink-0 overflow-hidden">
              {hasCustomPreview ? (
                <img src={previewLogoUrl} alt="" className="w-7 h-7 object-contain" />
              ) : (
                <DefaultLogoSvg size={28} />
              )}
            </div>
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[14px] font-medium text-normal">워크스페이스 로고</span>
              <span className="text-[12.5px] leading-4 text-quiet break-keep">
                PNG · WebP · SVG, 최대 2MB · 파비콘과 앱 아이콘을 자동 생성해요.
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="cowork-btn-secondary h-9 px-3.5"
            >
              <Icon name="upload" size={15} />
              <span>로고 변경</span>
            </button>
            <button
              type="button"
              disabled={(!branding.hasCustomLogo && !selectedFile) || resetLogoMutation.isPending}
              onClick={() => {
                if (selectedFile && !branding.hasCustomLogo) {
                  setSelectedFile(null);
                  setGeneratedPack(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                  return;
                }
                resetLogoMutation.mutate();
              }}
              className="inline-flex items-center h-9 px-2.5 rounded-field text-quiet hover:text-normal hover:bg-surface-lowered text-[12px] font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              기본 복원
            </button>
          </div>
        </div>

        <div className="flex flex-col divide-y divide-surface pt-1">
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13px] font-medium text-normal">앱 아이콘 배경색</span>
              <span className="text-[12.5px] leading-4 text-quiet">
                iOS · Android 설치 아이콘에 채워질 배경색
              </span>
            </div>
            <div role="radiogroup" aria-label="앱 아이콘 배경색" className="flex items-center gap-2 shrink-0">
              {ICON_BG_PRESETS.map((preset) => {
                const selected = iconBgColor.toLowerCase() === preset.value.toLowerCase();
                const isLightSwatch =
                  preset.value.toLowerCase() === "#fafafa" ||
                  preset.value.toLowerCase() === "#ffffff";
                return (
                  <button
                    key={preset.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={preset.label}
                    onClick={() => setIconBgColor(preset.value)}
                    className={
                      selected
                        ? "w-9 h-9 md:w-7 md:h-7 rounded-[8px] md:rounded-[7px] border ring-2 ring-brand ring-offset-2 transition-all"
                        : "w-9 h-9 md:w-7 md:h-7 rounded-[8px] md:rounded-[7px] border hover:scale-105 transition-all"
                    }
                    style={{
                      backgroundColor: preset.value,
                      borderColor: isLightSwatch
                        ? "color-mix(in oklch, var(--hkui-sys-color-text-normal) 26%, transparent)"
                        : "var(--hkui-sys-color-surface-border)",
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13px] font-medium text-normal">아이콘 여백</span>
              <span className="text-[12.5px] leading-4 text-quiet">
                모바일 앱 아이콘 안쪽 로고 비율
              </span>
            </div>
            <div
              role="group"
              aria-label="아이콘 여백"
              className="w-full sm:w-[240px] shrink-0 grid grid-cols-3 p-1 rounded-field bg-surface-lowered gap-1"
            >
              {PADDING_PRESETS.map((preset) => {
                const active = paddingRatio === preset.value;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPaddingRatio(preset.value)}
                    className={
                      active
                        ? "h-9 md:h-8 rounded-[5px] text-[12px] font-medium bg-surface text-normal border border-surface"
                        : "h-9 md:h-8 rounded-[5px] text-[12px] font-medium text-quiet hover:text-normal"
                    }
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="py-3 flex items-center justify-between gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13px] font-medium text-normal">파비콘 투명 배경</span>
              <span className="text-[12.5px] leading-4 text-quiet">
                브라우저 탭 아이콘을 배경 없이 투명하게 유지해요.
              </span>
            </div>
            <CoworkToggle
              checked={transparentFavicon}
              ariaLabel="파비콘 투명 배경"
              onChange={setTransparentFavicon}
            />
          </div>
        </div>
      </section>

      {/* 3. 기본 정보 */}
      <section aria-label="기본 정보" className="border-t border-surface pt-6 flex flex-col gap-4">
        <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
          기본 정보
        </h2>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="ws-name" className="text-[13px] font-medium text-normal">
              워크스페이스 이름 <span className="text-danger">*</span>
            </label>
            <span className="font-mono text-[11px] leading-4 text-quiet tabular-nums">
              {name.length} / 40
            </span>
          </div>
          <input
            id="ws-name"
            type="text"
            maxLength={40}
            value={name}
            onChange={(e) => setNameDraft(e.target.value)}
            className="cowork-input"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="ws-tagline" className="text-[13px] font-medium text-normal">
              소개 문구
            </label>
            <span className="font-mono text-[11px] leading-4 text-quiet tabular-nums">
              {tagline.length} / 120
            </span>
          </div>
          <input
            id="ws-tagline"
            type="text"
            maxLength={120}
            value={tagline}
            onChange={(e) => setTaglineDraft(e.target.value)}
            className="cowork-input"
          />
          <span className="text-[12px] leading-4 text-quiet">
            로그인 화면과 브라우저 탭 부제로 표시돼요.
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-6 pt-1">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">모바일 상단 바 색상</span>
            <span className="text-[12.5px] leading-4 text-quiet">
              모바일 브라우저 주소창과 설치된 앱 상단 배경색
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div role="radiogroup" aria-label="테마 색상 프리셋" className="flex items-center gap-2 md:gap-1.5">
              {THEME_COLOR_PRESETS.map((preset) => {
                const selected = themeColor.toLowerCase() === preset.value.toLowerCase();
                const isLightSwatch = preset.value.toLowerCase() === "#f4f4f5";
                return (
                  <button
                    key={preset.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={preset.label}
                    onClick={() => {
                      setThemeColorDraft(preset.value);
                      setThemeHexInput(preset.value);
                    }}
                    className={
                      selected
                        ? "w-9 h-9 md:w-6 md:h-6 rounded-[8px] md:rounded-[6px] border ring-2 ring-brand ring-offset-2 transition-all"
                        : "w-9 h-9 md:w-6 md:h-6 rounded-[8px] md:rounded-[6px] border hover:scale-105 transition-all"
                    }
                    style={{
                      backgroundColor: preset.value,
                      borderColor: isLightSwatch
                        ? "color-mix(in oklch, var(--hkui-sys-color-text-normal) 26%, transparent)"
                        : "var(--hkui-sys-color-surface-border)",
                    }}
                  />
                );
              })}
            </div>
            <input
              type="text"
              maxLength={7}
              value={themeInputVal}
              aria-label="테마 색상 코드"
              onChange={(e) => {
                const val = e.target.value;
                setThemeHexInput(val);
                if (/^#[0-9a-fA-F]{6}$/.test(val)) {
                  setThemeColorDraft(val);
                }
              }}
              className="cowork-input !w-[100px] md:!w-[92px] !h-10 md:!h-9 !px-2.5 font-mono text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),12.5px)]"
            />
          </div>
        </div>
      </section>
    </SettingsPageFrame>
  );
}

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Divider,
  Field,
  FieldGroup,
  Switch,
  Tabs,
  TabsList,
  TabsTab,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { AdminSmtpPanel } from "@/features/admin/admin-smtp-panel";
import {
  generateBrandingIconPack,
  validateLogoFile,
  type GeneratedBrandingIconPack,
} from "@/features/branding/icon-pack-generator";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { SettingsPage, SettingsSection } from "@/shared/ui/layout/settings-page";

export const Route = createFileRoute("/_app/admin/branding")({
  validateSearch: (search: Record<string, unknown>): { tab?: "branding" | "smtp" } =>
    search.tab === "branding" || search.tab === "smtp" ? { tab: search.tab } : {},
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.smtpSettings,
      queryFn: () => denApi.smtp.get(),
    }),
  component: AdminBrandingPage,
});

const THEME_COLOR_PRESETS = [
  { label: "차콜", value: "#111318" },
  { label: "크림", value: "#eae7dc" },
  { label: "코랄", value: "#e04538" },
  { label: "인디고", value: "#2c46d8" },
  { label: "포레스트", value: "#165c44" },
] as const;

const ICON_BG_PRESETS = [
  { label: "크림", value: "#eae7dc" },
  { label: "화이트", value: "#ffffff" },
  { label: "다크", value: "#111318" },
  { label: "슬레이트", value: "#1f2430" },
] as const;

const PADDING_PRESETS = [
  { label: "꽉 차게", value: 0 },
  { label: "보통", value: 0.12 },
  { label: "여유 있게", value: 0.2 },
] as const;

function AdminBrandingPage() {
  const { tab: searchTab } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeTab: "branding" | "smtp" = searchTab ?? "branding";
  const setActiveTab = (next: "branding" | "smtp") => {
    void navigate({
      to: "/admin/branding",
      search: next === "branding" ? {} : { tab: "smtp" },
      replace: true,
    });
  };

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [taglineDraft, setTaglineDraft] = useState<string | null>(null);
  const [themeColorDraft, setThemeColorDraft] = useState<string | null>(null);
  const [identityError, setIdentityError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [iconBgColor, setIconBgColor] = useState("#eae7dc");
  const [paddingRatio, setPaddingRatio] = useState(0.12);
  const [transparentFavicon, setTransparentFavicon] = useState(true);
  const [generatedPack, setGeneratedPack] = useState<GeneratedBrandingIconPack | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  const name = nameDraft ?? branding.name;
  const tagline = taglineDraft ?? branding.tagline;
  const themeColor = themeColorDraft ?? branding.themeColor;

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
          setLogoError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setGeneratedPack(null);
          setLogoError(err instanceof Error ? err.message : "아이콘 세트를 생성하지 못했습니다.");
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

  const updateIdentityMutation = useMutation({
    mutationFn: denApi.branding.update,
    onSuccess: (updated) => {
      queryClient.setQueryData(denQueryKeys.branding, updated);
      setNameDraft(null);
      setTaglineDraft(null);
      setThemeColorDraft(null);
      setIdentityError(null);
      toast.show({
        title: "워크스페이스 이름과 표시 정보를 저장했습니다.",
        color: "success",
      });
    },
    onError: (err) => {
      setIdentityError(
        err instanceof ProblemDetailsError ? err.message : "브랜딩 설정 저장에 실패했습니다.",
      );
    },
  });

  const uploadLogoMutation = useMutation({
    mutationFn: denApi.branding.uploadLogo,
    onSuccess: (updated) => {
      queryClient.setQueryData(denQueryKeys.branding, updated);
      setSelectedFile(null);
      setGeneratedPack(null);
      setLogoError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      toast.show({
        title: "새 로고와 파비콘·PWA 아이콘 세트를 적용했습니다.",
        color: "success",
      });
    },
    onError: (err) => {
      setLogoError(
        err instanceof ProblemDetailsError ? err.message : "로고 업로드에 실패했습니다.",
      );
    },
  });

  const resetLogoMutation = useMutation({
    mutationFn: denApi.branding.resetLogo,
    onSuccess: (updated) => {
      queryClient.setQueryData(denQueryKeys.branding, updated);
      setSelectedFile(null);
      setGeneratedPack(null);
      setLogoError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      toast.show({
        title: "해키스튜디오 기본 로고로 복원했습니다.",
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "기본 로고 복원에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const handleSaveIdentity = (e: FormEvent) => {
    e.preventDefault();
    setIdentityError(null);
    updateIdentityMutation.mutate({
      name: name.trim(),
      tagline: tagline.trim(),
      themeColor: themeColor.trim(),
    });
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      validateLogoFile(file);
      setLogoError(null);
      setGenerating(true);
      setSelectedFile(file);
    } catch (err) {
      setSelectedFile(null);
      setGeneratedPack(null);
      setLogoError(err instanceof Error ? err.message : "지원하지 않는 이미지 형식입니다.");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleApplyLogo = () => {
    if (!generatedPack) return;
    uploadLogoMutation.mutate(generatedPack.payload);
  };

  const previewName = name.trim() || branding.name;
  const previewLogoUrl = generatedPack?.previews.logoDataUrl ?? branding.logoUrl;
  const previewFaviconUrl = generatedPack?.previews.faviconDataUrl ?? branding.faviconUrl;
  const previewAppIconUrl =
    generatedPack?.previews.appleTouchIconDataUrl ?? branding.appleTouchIconUrl;

  const isDirtyIdentity =
    name.trim() !== branding.name ||
    tagline.trim() !== branding.tagline ||
    themeColor.trim().toLowerCase() !== branding.themeColor.toLowerCase();

  return (
    <SettingsPage
      crumbs={[
        { label: "운영 · 관리", to: "/admin/git" },
        { label: "워크스페이스" },
      ]}
      description="회사 이름·로고·아이콘 브랜딩과 초대 메일·로그인 2FA용 SMTP 서버를 한곳에서 설정합니다."
    >
      <div style={{ borderBottom: "1px solid var(--hkui-sys-color-surface-border)" }}>
        <Tabs
          label="워크스페이스 설정 보기"
          variant="plain"
          size="m"
          value={activeTab}
          onValueChange={(next) => setActiveTab(next as "branding" | "smtp")}
        >
          <TabsList>
            <TabsTab value="branding">브랜딩 · 로고</TabsTab>
            <TabsTab value="smtp">SMTP 메일 · 2FA</TabsTab>
          </TabsList>
        </Tabs>
      </div>
      {activeTab === "smtp" ? (
        <AdminSmtpPanel />
      ) : (
        <>
      <SettingsSection
        title="이름 및 표시 정보"
        description="사이드바, 로그인 화면, 브라우저 탭 제목, 모바일 홈 화면 앱 이름에 바로 반영됩니다."
        actions={
          <Badge color="neutral" variant="filled-outlined" size="xs">
            실시간 반영
          </Badge>
        }
        padded
      >
        <form className="den-stack-m" onSubmit={handleSaveIdentity}>
            {identityError ? (
              <Callout color="danger" size="s" role="alert">
                <p>{identityError}</p>
              </Callout>
            ) : null}

            <FieldGroup>
              <Field label="워크스페이스 이름" required>
                <TextField
                  value={name}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="예: 해키스튜디오"
                  maxLength={40}
                  required
                />
              </Field>

              <Field
                label="소개 문구"
                description="로그인 화면과 브라우저 탭 부제로 표시됩니다."
              >
                <TextField
                  value={tagline}
                  onChange={(e) => setTaglineDraft(e.target.value)}
                  placeholder="예: 개발 팀을 위한 셀프호스트 코워크 본부 — Git · 인앱 · AI"
                  maxLength={120}
                />
              </Field>

              <Field
                label="모바일 상단 바 색상 (테마 색상)"
                description="모바일 브라우저 주소창과 설치된 앱의 상단 배경색으로 쓰입니다."
              >
                <div className="den-branding-color-row">
                  <div className="den-branding-swatches">
                    {THEME_COLOR_PRESETS.map((preset) => {
                      const selected = themeColor.toLowerCase() === preset.value.toLowerCase();
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          className="den-branding-swatch"
                          data-selected={selected ? "" : undefined}
                          aria-pressed={selected}
                          title={`${preset.label} (${preset.value})`}
                          aria-label={`${preset.label} ${preset.value}`}
                          onClick={() => setThemeColorDraft(preset.value)}
                        >
                          <span
                            className="den-branding-swatch-dot"
                            style={{ backgroundColor: preset.value }}
                          />
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="den-branding-color-input">
                    <input
                      type="color"
                      aria-label="테마 색상 선택"
                      value={/^#[0-9a-fA-F]{6}$/.test(themeColor) ? themeColor : "#111318"}
                      onChange={(e) => setThemeColorDraft(e.target.value)}
                      className="den-branding-color-picker"
                    />
                    <TextField
                      value={themeColor}
                      onChange={(e) => setThemeColorDraft(e.target.value)}
                      placeholder="#111318"
                      maxLength={7}
                    />
                  </div>
                </div>
              </Field>
            </FieldGroup>

            <div className="den-row-end">
              <Button
                type="submit"
                variant="accent"
                color="brand"
                size="s"
                start={<Icon name="check" size={16} />}
                disabled={!isDirtyIdentity || updateIdentityMutation.isPending}
              >
                {updateIdentityMutation.isPending ? "저장 중..." : "기본 정보 저장"}
              </Button>
            </div>
          </form>
      </SettingsSection>

      <SettingsSection
        title="로고 · 파비콘 · 앱 아이콘"
        description="로고 1장을 올리면 브라우저 파비콘(64px)과 iOS·Android 앱 아이콘(180px · 192px · 512px)을 자동 생성합니다."
        actions={
          <Badge
            color={branding.hasCustomLogo ? "brand" : "neutral"}
            variant="filled-outlined"
            size="xs"
          >
            {branding.hasCustomLogo ? "사용자 로고 적용 중" : "해키스튜디오 기본 로고"}
          </Badge>
        }
        padded
      >
        <div className="den-stack-m">
            {logoError ? (
              <Callout color="danger" size="s" role="alert">
                <p>{logoError}</p>
              </Callout>
            ) : null}

            <div className="den-branding-upload-bar">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="den-sr-only"
                tabIndex={-1}
                aria-label="로고 이미지 파일 선택"
                onChange={handleFileChange}
              />
              <Button
                type="button"
                variant="filled"
                size="s"
                start={<Icon name="upload" size={16} />}
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadLogoMutation.isPending}
              >
                {selectedFile ? "다른 로고 선택" : "로고 이미지 선택"}
              </Button>
              {selectedFile ? (
                <span className="den-muted">
                  선택됨: <strong>{selectedFile.name}</strong> (
                  {Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                </span>
              ) : (
                <span className="den-muted">PNG · WebP · JPEG · SVG, 최대 2MB (정사각 권장)</span>
              )}

              {branding.hasCustomLogo ? (
                <Button
                  type="button"
                  variant="plain"
                  color="danger"
                  size="s"
                  start={<Icon name="refresh" size={16} />}
                  disabled={resetLogoMutation.isPending}
                  onClick={() => resetLogoMutation.mutate()}
                  style={{ marginLeft: "auto" }}
                >
                  {resetLogoMutation.isPending ? "복원 중..." : "기본 로고로 복원"}
                </Button>
              ) : null}
            </div>

            {selectedFile ? (
              <div className="den-branding-options">
                <div className="den-branding-option-group">
                  <span className="den-branding-option-label">모바일 앱 아이콘 배경색</span>
                  <div className="den-branding-swatches">
                    {ICON_BG_PRESETS.map((preset) => {
                      const selected = iconBgColor.toLowerCase() === preset.value.toLowerCase();
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          className="den-branding-swatch"
                          data-selected={selected ? "" : undefined}
                          aria-pressed={selected}
                          onClick={() => setIconBgColor(preset.value)}
                        >
                          <span
                            className="den-branding-swatch-dot"
                            style={{ backgroundColor: preset.value }}
                          />
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                    <input
                      type="color"
                      aria-label="앱 아이콘 배경색 직접 선택"
                      value={iconBgColor}
                      onChange={(e) => setIconBgColor(e.target.value)}
                      className="den-branding-color-picker"
                    />
                  </div>
                </div>

                <div className="den-branding-option-group">
                  <span className="den-branding-option-label">아이콘 여백</span>
                  <div className="den-branding-swatches">
                    {PADDING_PRESETS.map((preset) => {
                      const selected = paddingRatio === preset.value;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          className="den-branding-swatch"
                          data-selected={selected ? "" : undefined}
                          aria-pressed={selected}
                          onClick={() => setPaddingRatio(preset.value)}
                        >
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="den-branding-option-group">
                  <label className="den-switch-label">
                    <Switch
                      size="s"
                      checked={transparentFavicon}
                      onChange={(e) => setTransparentFavicon(e.target.checked)}
                    />
                    <span>브라우저 탭 파비콘은 투명 배경 유지</span>
                  </label>
                </div>
              </div>
            ) : null}

            <Divider />

            <div className="den-branding-preview-grid">
              <div className="den-branding-preview-card" data-hkui-color-scheme="light">
                <span className="den-branding-preview-caption">사이드바 · 라이트</span>
                <div className="den-branding-preview-header">
                  <span className="den-brand-mark" data-size="s">
                    <img src={previewLogoUrl} alt="" className="den-brand-mark-img" />
                  </span>
                  <span className="den-brand-name">{previewName}</span>
                </div>
              </div>

              <div className="den-branding-preview-card" data-hkui-color-scheme="dark">
                <span className="den-branding-preview-caption">사이드바 · 다크</span>
                <div className="den-branding-preview-header">
                  <span className="den-brand-mark" data-size="s">
                    <img src={previewLogoUrl} alt="" className="den-brand-mark-img" />
                  </span>
                  <span className="den-brand-name">{previewName}</span>
                </div>
              </div>

              <div className="den-branding-preview-card">
                <span className="den-branding-preview-caption">브라우저 탭</span>
                <div className="den-branding-browser-tab">
                  <img src={previewFaviconUrl} alt="" className="den-branding-tab-icon" />
                  <span className="den-branding-tab-title">{previewName}</span>
                </div>
              </div>

              <div className="den-branding-preview-card">
                <span className="den-branding-preview-caption">모바일 홈 화면 아이콘</span>
                <div className="den-branding-home-icon-wrap">
                  <img src={previewAppIconUrl} alt="" className="den-branding-home-icon" />
                  <span className="den-branding-home-label">{previewName}</span>
                </div>
              </div>
            </div>

            {selectedFile ? (
              <div className="den-row-end">
                <Button
                  type="button"
                  variant="plain"
                  size="s"
                  onClick={() => {
                    setSelectedFile(null);
                    setGeneratedPack(null);
                    setLogoError(null);
                    if (fileInputRef.current) {
                      fileInputRef.current.value = "";
                    }
                  }}
                >
                  취소
                </Button>
                <Button
                  type="button"
                  variant="accent"
                  color="brand"
                  size="s"
                  start={<Icon name="check" size={16} />}
                  disabled={!generatedPack || generating || uploadLogoMutation.isPending}
                  onClick={handleApplyLogo}
                >
                  {uploadLogoMutation.isPending
                    ? "적용 중..."
                    : generating
                      ? "아이콘 생성 중..."
                      : "로고 및 아이콘 세트 적용"}
                </Button>
              </div>
            ) : null}

            <Callout color="neutral" size="s">
              <p>
                브라우저 탭 파비콘과 사이드바·로그인 로고는 저장 즉시 반영됩니다. 이미 아이폰 홈
                화면에 추가해 둔 바로가기는 iOS 정책상 삭제 후 다시 추가해야 바뀐 아이콘이 적용됩니다.
              </p>
            </Callout>
          </div>
      </SettingsSection>
        </>
      )}
    </SettingsPage>
  );
}

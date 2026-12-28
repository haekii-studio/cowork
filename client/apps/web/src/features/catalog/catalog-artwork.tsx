import { useRef, type ChangeEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, Spinner, useToast } from "@haekii-studio/ui-react";
import { coworkApi } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { CatalogItemSummary, CatalogItemType } from "@/shared/api/types";
import { DitherArtwork, parseArtworkPosition } from "@/shared/ui/dither-artwork";
import { Icon, type IconName } from "@/shared/ui/icon";

interface ArtworkPalette {
  readonly bg: string;
  readonly accent: string;
  readonly orb: string;
  readonly fg: string;
}

const ARTWORK_PALETTES: readonly ArtworkPalette[] = [
  { bg: "oklch(0.56 0.16 258)", accent: "oklch(0.76 0.14 235)", orb: "oklch(0.86 0.10 210)", fg: "#ffffff" },
  { bg: "oklch(0.58 0.17 28)", accent: "oklch(0.76 0.16 55)", orb: "oklch(0.88 0.11 72)", fg: "#ffffff" },
  { bg: "oklch(0.53 0.14 162)", accent: "oklch(0.74 0.14 148)", orb: "oklch(0.87 0.10 132)", fg: "#ffffff" },
  { bg: "oklch(0.52 0.17 302)", accent: "oklch(0.73 0.15 322)", orb: "oklch(0.86 0.10 340)", fg: "#ffffff" },
  { bg: "oklch(0.55 0.14 205)", accent: "oklch(0.75 0.13 185)", orb: "oklch(0.88 0.09 170)", fg: "#ffffff" },
  { bg: "oklch(0.58 0.16 350)", accent: "oklch(0.76 0.14 12)", orb: "oklch(0.88 0.10 38)", fg: "#ffffff" },
  { bg: "oklch(0.54 0.13 78)", accent: "oklch(0.76 0.14 92)", orb: "oklch(0.89 0.10 105)", fg: "#ffffff" },
  { bg: "oklch(0.46 0.10 264)", accent: "oklch(0.66 0.14 246)", orb: "oklch(0.82 0.11 226)", fg: "#ffffff" },
];

const BANNER_CROPS = [
  "20% 38%",
  "74% 32%",
  "50% 56%",
  "32% 68%",
  "82% 58%",
  "44% 24%",
] as const;

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function pickPalette(seed: string): ArtworkPalette {
  const index = hashSeed(seed) % ARTWORK_PALETTES.length;
  return ARTWORK_PALETTES[index] ?? ARTWORK_PALETTES[0]!;
}

function pickIconForItem(item: Pick<CatalogItemSummary, "itemType" | "slug" | "tags">): IconName {
  const text = `${item.slug} ${item.tags.join(" ")}`.toLowerCase();
  if (text.includes("ui") || text.includes("design") || text.includes("css") || text.includes("craft")) {
    return "palette";
  }
  if (text.includes("security") || text.includes("guard") || text.includes("auth") || text.includes("secret")) {
    return "shield";
  }
  if (text.includes("search") || text.includes("audit") || text.includes("review") || text.includes("check")) {
    return "search";
  }
  if (text.includes("code") || text.includes("backend") || text.includes("frontend") || text.includes("api")) {
    return "code";
  }
  if (text.includes("git") || text.includes("release") || text.includes("deploy") || text.includes("sync")) {
    return "refresh";
  }
  if (text.includes("doc") || text.includes("write") || text.includes("korean") || text.includes("spec")) {
    return "document";
  }
  const byType: Record<CatalogItemType, IconName> = {
    app: "grid",
    skill: "wand",
    guide: "document",
    mcp: "link",
    bundle: "shapes",
  };
  return byType[item.itemType];
}

export const CATALOG_TYPE_SHORT_LABELS: Record<CatalogItemType, string> = {
  app: "인앱",
  skill: "스킬",
  guide: "가이드",
  mcp: "MCP 도구",
  bundle: "번들",
};

export interface CatalogAppIconProps {
  item: Pick<CatalogItemSummary, "canonicalKey" | "itemType" | "slug" | "title" | "iconUrl" | "tags">;
  size?: "s" | "m" | "l";
}

/** 앱스토어 스타일 둥근 사각 상품 아이콘. 등록된 iconUrl이 없으면 제품 고유의 팔레트·아이콘을 생성합니다. */
export function CatalogAppIcon({ item, size = "m" }: CatalogAppIconProps) {
  const palette = pickPalette(item.canonicalKey);
  const iconName = pickIconForItem(item);
  const iconPx = size === "l" ? 34 : size === "s" ? 18 : 24;

  if (item.iconUrl) {
    return (
      <div className="cowork-store-app-icon" data-size={size} data-has-image="">
        <img src={item.iconUrl} alt={`${item.title} 아이콘`} loading="lazy" />
      </div>
    );
  }

  return (
    <div
      className="cowork-store-app-icon"
      data-size={size}
      style={{
        background: `linear-gradient(135deg, ${palette.bg} 0%, ${palette.accent} 100%)`,
        color: palette.fg,
      }}
      aria-hidden="true"
    >
      <Icon name={iconName} variant="duotone" size={iconPx} />
    </div>
  );
}

interface SquareLogoTheme {
  readonly bg: string;
  readonly fg: string;
  readonly sub: string;
  readonly glow: string;
}

const SQUARE_LOGO_THEMES: readonly SquareLogoTheme[] = [
  { bg: "linear-gradient(145deg, #2541ff 0%, #1727c9 100%)", fg: "#ffffff", sub: "rgba(255,255,255,0.72)", glow: "rgba(147,197,253,0.34)" },
  { bg: "linear-gradient(145deg, #1b3b2b 0%, #10261b 100%)", fg: "#d9f99d", sub: "rgba(217,249,157,0.7)", glow: "rgba(134,239,172,0.24)" },
  { bg: "linear-gradient(145deg, #d8c7ff 0%, #b79eff 100%)", fg: "#1e1635", sub: "rgba(30,22,53,0.68)", glow: "rgba(255,255,255,0.5)" },
  { bg: "linear-gradient(145deg, #ff7a59 0%, #e0483e 100%)", fg: "#fff7ed", sub: "rgba(255,247,237,0.76)", glow: "rgba(254,215,170,0.32)" },
  { bg: "linear-gradient(145deg, #111827 0%, #090d16 100%)", fg: "#93c5fd", sub: "rgba(147,197,253,0.72)", glow: "rgba(96,165,250,0.34)" },
  { bg: "linear-gradient(145deg, #fef08a 0%, #f59e0b 100%)", fg: "#291d06", sub: "rgba(41,29,6,0.68)", glow: "rgba(255,255,255,0.48)" },
  { bg: "linear-gradient(145deg, #f9a8d4 0%, #c084fc 100%)", fg: "#2e1036", sub: "rgba(46,16,54,0.7)", glow: "rgba(255,255,255,0.45)" },
  { bg: "linear-gradient(145deg, #0f766e 0%, #115e59 100%)", fg: "#ccfbf1", sub: "rgba(204,251,241,0.72)", glow: "rgba(94,234,212,0.3)" },
];

const TYPE_MONO_LABELS: Record<CatalogItemType, string> = {
  app: "IN-APP",
  skill: "SKILL",
  guide: "GUIDE",
  mcp: "MCP",
  bundle: "BUNDLE",
};

export interface CatalogSquareTileProps {
  item: Pick<
    CatalogItemSummary,
    "canonicalKey" | "itemType" | "slug" | "title" | "iconUrl" | "screenshots" | "tags" | "version"
  >;
  size?: "compact" | "card" | "hero" | "orbit";
}

/**
 * 불투명 반투명 베젤 프레임 안에 정사각형 로고·아트워크를 담는 마켓스토어 대표 타일.
 * 업로드된 아이콘 → 첫 스크린샷 → 슬러그 기반 정사각형 로고 포스터 순으로 렌더링합니다.
 */
export function CatalogSquareTile({ item, size = "card" }: CatalogSquareTileProps) {
  const theme = SQUARE_LOGO_THEMES[hashSeed(item.canonicalKey) % SQUARE_LOGO_THEMES.length] ?? SQUARE_LOGO_THEMES[0]!;
  const iconName = pickIconForItem(item);
  const artworkSrc = item.iconUrl || item.screenshots?.[0] || null;
  const isIconic = size === "compact" || size === "hero";
  const iconPx =
    size === "compact" ? 26 : size === "hero" ? 42 : size === "orbit" ? 36 : 48;

  return (
    <div className="cowork-store-tile-bezel" data-size={size}>
      <div className="cowork-store-tile-inner">
        {artworkSrc ? (
          <img
            src={artworkSrc}
            alt={`${item.title} 로고`}
            className="cowork-store-tile-img"
            loading="lazy"
          />
        ) : (
          <div
            className="cowork-store-logo-poster"
            data-compact={isIconic ? "" : undefined}
            style={{
              background: `radial-gradient(95% 95% at 18% 14%, ${theme.glow} 0%, transparent 56%), ${theme.bg}`,
              color: theme.fg,
            }}
            aria-hidden="true"
          >
            {!isIconic ? (
              <span className="cowork-store-logo-kicker" style={{ color: theme.sub }}>
                {TYPE_MONO_LABELS[item.itemType]}
              </span>
            ) : null}
            <div className="cowork-store-logo-mark">
              <Icon name={iconName} variant="duotone" size={iconPx} />
            </div>
            {!isIconic ? (
              <span className="cowork-store-logo-stamp" style={{ color: theme.sub }}>
                {item.slug.replace(/[-_]+/g, " ").toUpperCase()}
              </span>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

export interface CatalogDetailBannerProps {
  item: Pick<
    CatalogItemSummary,
    "canonicalKey" | "itemType" | "slug" | "title" | "iconUrl" | "screenshots" | "tags"
  >;
  coverUrl?: string | null;
  onCoverClick?: () => void;
}

/**
 * 항목 상세 페이지 최상단의 와이드 라운드 커버 배너.
 * 스크린샷이 있으면 실제 이미지를, 없으면 항목 고유의 팔레트와 픽셀 회화 텍스처를 조합해 렌더링합니다.
 */
export function CatalogDetailBanner({
  item,
  coverUrl,
  onCoverClick,
}: CatalogDetailBannerProps) {
  const palette = pickPalette(item.canonicalKey);
  const crop = BANNER_CROPS[hashSeed(item.canonicalKey) % BANNER_CROPS.length] ?? "50% 50%";

  if (coverUrl) {
    return (
      <button
        type="button"
        className="cowork-detail-banner cowork-detail-banner-clickable"
        onClick={onCoverClick}
        aria-label={`${item.title} 대표 이미지 크게 보기`}
      >
        <img
          src={coverUrl}
          alt={`${item.title} 커버`}
          className="cowork-detail-banner-photo"
        />
        <span className="cowork-detail-banner-zoom" aria-hidden="true">
          <Icon name="image" size={14} />
          <span>크게 보기</span>
        </span>
      </button>
    );
  }

  return (
    <div
      className="cowork-detail-banner"
      style={{
        background: `radial-gradient(88% 120% at 16% 18%, ${palette.orb} 0%, transparent 56%), linear-gradient(128deg, ${palette.bg} 0%, ${palette.accent} 100%)`,
      }}
      aria-hidden="true"
    >
      <DitherArtwork
        src="/brand/market-banner.webp"
        pixelSize={2}
        {...parseArtworkPosition(crop)}
        className="cowork-detail-banner-pixel"
      />
      <div className="cowork-detail-banner-scrim" />
    </div>
  );
}

export interface CatalogProductCoverProps {
  item: Pick<
    CatalogItemSummary,
    "canonicalKey" | "itemType" | "slug" | "title" | "iconUrl" | "screenshots" | "tags" | "version"
  >;
  variant?: "card" | "hero";
}

/** 마켓스토어 상품 카드·스포트라이트용 비주얼 커버. 스크린샷 → 아이콘 스튜디오 → 고유 아트워크 순으로 표시합니다. */
export function CatalogProductCover({ item, variant = "card" }: CatalogProductCoverProps) {
  const palette = pickPalette(item.canonicalKey);
  const iconName = pickIconForItem(item);
  const firstShot = item.screenshots?.[0];

  if (firstShot) {
    return (
      <div className="cowork-store-cover" data-variant={variant}>
        <img
          src={firstShot}
          alt={`${item.title} 미리보기`}
          className="cowork-store-cover-photo"
          loading="lazy"
        />
        <span className="cowork-store-cover-chip">{CATALOG_TYPE_SHORT_LABELS[item.itemType]}</span>
      </div>
    );
  }

  if (item.iconUrl) {
    return (
      <div className="cowork-store-cover" data-variant={variant}>
        <img
          src={item.iconUrl}
          alt=""
          aria-hidden="true"
          className="cowork-store-cover-blur"
          loading="lazy"
        />
        <div className="cowork-store-cover-studio">
          <img
            src={item.iconUrl}
            alt={`${item.title} 대표 이미지`}
            className="cowork-store-cover-floating-icon"
            loading="lazy"
          />
        </div>
        <span className="cowork-store-cover-chip">{CATALOG_TYPE_SHORT_LABELS[item.itemType]}</span>
      </div>
    );
  }

  const patternSeed = hashSeed(item.canonicalKey) % 3;

  return (
    <div
      className="cowork-store-cover cowork-store-cover-art"
      data-variant={variant}
      data-pattern={patternSeed}
      style={{
        background: `radial-gradient(110% 110% at 14% 12%, ${palette.orb} 0%, transparent 52%), linear-gradient(135deg, ${palette.bg} 0%, ${palette.accent} 100%)`,
        color: palette.fg,
      }}
    >
      <div className="cowork-store-cover-shapes" aria-hidden="true">
        <span className="cowork-store-cover-orb-a" />
        <span className="cowork-store-cover-orb-b" />
        <span className="cowork-store-cover-grid" />
      </div>
      <div className="cowork-store-cover-emblem" aria-hidden="true">
        <Icon name={iconName} variant="duotone" size={variant === "hero" ? 44 : 34} />
      </div>
      <span className="cowork-store-cover-chip">{CATALOG_TYPE_SHORT_LABELS[item.itemType]}</span>
      {item.tags.length > 0 ? (
        <span className="cowork-store-cover-tag">#{item.tags[0]}</span>
      ) : null}
    </div>
  );
}

const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });
}

export interface CatalogMediaUploaderProps {
  iconUrl: string | null;
  screenshots: readonly string[];
  onIconChange: (next: string | null) => void;
  onScreenshotsChange: (next: string[]) => void;
}

/** 마켓스토어 상품 아이콘(1장)과 스크린샷(최대 6장)을 업로드·미리보기하는 편집기입니다. */
export function CatalogMediaUploader({
  iconUrl,
  screenshots,
  onIconChange,
  onScreenshotsChange,
}: CatalogMediaUploaderProps) {
  const iconInputRef = useRef<HTMLInputElement>(null);
  const shotInputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const uploadMutation = useMutation({
    mutationFn: (payload: {
      target: "icon" | "screenshot";
      mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
      dataBase64: string;
    }) =>
      coworkApi.catalog
        .uploadMedia({ mimeType: payload.mimeType, dataBase64: payload.dataBase64 })
        .then((res) => ({ ...res, target: payload.target })),
    onSuccess: (uploaded) => {
      if (uploaded.target === "icon") {
        onIconChange(uploaded.url);
      } else {
        onScreenshotsChange([...screenshots, uploaded.url].slice(0, 6));
      }
      toast.show({ title: "이미지를 업로드했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "이미지 업로드 실패",
        description:
          err instanceof ProblemDetailsError ? err.message : "이미지 형식을 확인해 주세요.",
        color: "danger",
      });
    },
  });

  const handleSelect = async (
    event: ChangeEvent<HTMLInputElement>,
    target: "icon" | "screenshot",
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
      toast.show({
        title: "지원하지 않는 형식",
        description: "PNG, JPEG, WebP, GIF 이미지만 첨부할 수 있습니다.",
        color: "warning",
      });
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.show({
        title: "파일 크기 초과",
        description: "이미지는 파일당 4MB 이하만 업로드할 수 있습니다.",
        color: "warning",
      });
      return;
    }
    try {
      const dataBase64 = await readFileAsDataUrl(file);
      uploadMutation.mutate({
        target,
        mimeType: file.type as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
        dataBase64,
      });
    } catch {
      toast.show({ title: "이미지 파일을 읽지 못했습니다.", color: "danger" });
    }
  };

  return (
    <div className="cowork-store-media-uploader">
      <input
        ref={iconInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        style={{ display: "none" }}
        onChange={(e) => void handleSelect(e, "icon")}
      />
      <input
        ref={shotInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        style={{ display: "none" }}
        onChange={(e) => void handleSelect(e, "screenshot")}
      />

      <div className="cowork-row-between">
        <div className="cowork-row" style={{ gap: "var(--hkui-sys-space-s)" }}>
          {iconUrl ? (
            <div className="cowork-store-upload-icon-preview">
              <img src={iconUrl} alt="상품 아이콘 미리보기" />
              <button
                type="button"
                className="cowork-store-upload-remove"
                aria-label="아이콘 제거"
                onClick={() => onIconChange(null)}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="cowork-store-upload-icon-slot"
              disabled={uploadMutation.isPending}
              onClick={() => iconInputRef.current?.click()}
            >
              <Icon name="image" size={18} />
            </button>
          )}
          <div className="cowork-stack-2xs">
            <strong style={{ fontSize: "var(--hkui-sys-font-size-s)" }}>상품 아이콘 · 스크린샷</strong>
            <span className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
              아이콘과 미리보기 이미지를 첨부하면 플러그인 카드와 상세 갤러리에 전시됩니다.
            </span>
          </div>
        </div>

        <div className="cowork-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
          <Button
            type="button"
            variant="filled"
            size="xs"
            disabled={uploadMutation.isPending}
            start={
              uploadMutation.isPending ? (
                <Spinner size="s" label="업로드 중" />
              ) : (
                <Icon name="upload" size={13} />
              )
            }
            onClick={() => iconInputRef.current?.click()}
          >
            {iconUrl ? "아이콘 변경" : "아이콘 첨부"}
          </Button>
          <Button
            type="button"
            variant="filled"
            size="xs"
            disabled={screenshots.length >= 6 || uploadMutation.isPending}
            start={<Icon name="image" size={13} />}
            onClick={() => shotInputRef.current?.click()}
          >
            스크린샷 ({screenshots.length}/6)
          </Button>
        </div>
      </div>

      {screenshots.length > 0 ? (
        <div className="cowork-store-upload-shots">
          {screenshots.map((url, idx) => (
            <div key={`${url}-${idx}`} className="cowork-store-upload-shot">
              <img src={url} alt={`스크린샷 ${idx + 1}`} />
              <button
                type="button"
                className="cowork-store-upload-remove"
                aria-label={`스크린샷 ${idx + 1} 제거`}
                onClick={() => onScreenshotsChange(screenshots.filter((_, i) => i !== idx))}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

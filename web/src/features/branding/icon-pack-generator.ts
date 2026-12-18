import type { UploadBrandingLogoPayload } from "@/shared/api/types";

export type AllowedLogoMime = "image/png" | "image/jpeg" | "image/webp" | "image/svg+xml";

export interface IconPackOptions {
  /** iOS / PWA 아이콘 배경색 (#RRGGBB) */
  backgroundColor: string;
  /** 사방 여백 비율 (0 ~ 0.25) */
  paddingRatio: number;
  /** 파비콘을 투명 배경으로 둘지 여부 */
  transparentFavicon: boolean;
}

export interface GeneratedBrandingIconPack {
  payload: UploadBrandingLogoPayload;
  previews: {
    logoDataUrl: string;
    faviconDataUrl: string;
    appleTouchIconDataUrl: string;
    icon192DataUrl: string;
  };
}

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIMES: readonly AllowedLogoMime[] = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("파일을 읽을 수 없습니다."));
      }
    };
    reader.onerror = () => reject(new Error("파일을 읽는 중 오류가 발생했습니다."));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("이미지를 디코딩할 수 없습니다. 유효한 파일인지 확인하세요."));
    img.src = src;
  });
}

function stripDataUrlPrefix(dataUrl: string): string {
  const idx = dataUrl.indexOf(",");
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

function renderSquarePng(
  img: HTMLImageElement,
  size: number,
  options: { backgroundColor: string | null; paddingRatio: number; roundedRadiusRatio?: number },
): string {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("브라우저 Canvas 2D 컨텍스트를 초기화할 수 없습니다.");
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (options.backgroundColor) {
    ctx.fillStyle = options.backgroundColor;
    if (options.roundedRadiusRatio && options.roundedRadiusRatio > 0) {
      const r = Math.round(size * options.roundedRadiusRatio);
      ctx.beginPath();
      ctx.roundRect(0, 0, size, size, r);
      ctx.fill();
    } else {
      ctx.fillRect(0, 0, size, size);
    }
  }

  const naturalW = img.naturalWidth || img.width || size;
  const naturalH = img.naturalHeight || img.height || size;
  const pad = Math.round(size * Math.max(0, Math.min(0.3, options.paddingRatio)));
  const maxBox = Math.max(1, size - pad * 2);
  const scale = Math.min(maxBox / naturalW, maxBox / naturalH);
  const drawW = naturalW * scale;
  const drawH = naturalH * scale;
  const dx = (size - drawW) / 2;
  const dy = (size - drawH) / 2;

  ctx.drawImage(img, dx, dy, drawW, drawH);
  return canvas.toDataURL("image/png");
}

export function validateLogoFile(file: File): AllowedLogoMime {
  if (!ALLOWED_MIMES.includes(file.type as AllowedLogoMime)) {
    throw new Error("PNG, WebP, JPEG, SVG 파일만 업로드할 수 있습니다.");
  }
  if (file.size === 0 || file.size > MAX_LOGO_BYTES) {
    throw new Error("로고 파일은 2MB 이하만 업로드할 수 있습니다.");
  }
  return file.type as AllowedLogoMime;
}

export async function generateBrandingIconPack(
  file: File,
  options: IconPackOptions,
): Promise<GeneratedBrandingIconPack> {
  const mimeType = validateLogoFile(file);
  const logoDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(logoDataUrl);

  const faviconDataUrl = renderSquarePng(img, 64, {
    backgroundColor: options.transparentFavicon ? null : options.backgroundColor,
    paddingRatio: options.transparentFavicon ? Math.min(0.08, options.paddingRatio) : options.paddingRatio,
    roundedRadiusRatio: options.transparentFavicon ? 0 : 0.22,
  });

  // iOS 홈 화면 아이콘은 투명 배경이 검은색으로 채워지므로 항상 불투명 배경을 적용합니다.
  const appleTouchIconDataUrl = renderSquarePng(img, 180, {
    backgroundColor: options.backgroundColor,
    paddingRatio: options.paddingRatio,
  });

  const icon192DataUrl = renderSquarePng(img, 192, {
    backgroundColor: options.backgroundColor,
    paddingRatio: options.paddingRatio,
  });

  const icon512DataUrl = renderSquarePng(img, 512, {
    backgroundColor: options.backgroundColor,
    paddingRatio: options.paddingRatio,
  });

  return {
    payload: {
      logo: {
        mimeType,
        dataBase64: stripDataUrlPrefix(logoDataUrl),
      },
      favicon: {
        mimeType: "image/png",
        dataBase64: stripDataUrlPrefix(faviconDataUrl),
      },
      appleTouchIcon: {
        mimeType: "image/png",
        dataBase64: stripDataUrlPrefix(appleTouchIconDataUrl),
      },
      icon192: {
        mimeType: "image/png",
        dataBase64: stripDataUrlPrefix(icon192DataUrl),
      },
      icon512: {
        mimeType: "image/png",
        dataBase64: stripDataUrlPrefix(icon512DataUrl),
      },
    },
    previews: {
      logoDataUrl,
      faviconDataUrl,
      appleTouchIconDataUrl,
      icon192DataUrl,
    },
  };
}

export const SHARE_TARGET_CACHE = "fellow-share-target-v1";
const STALE_SHARE_TTL_MS = 60 * 60 * 1000;

export interface PendingSharePayload {
  title: string;
  text: string;
  url: string;
  files: File[];
}

interface StoredShareMeta {
  title?: string;
  text?: string;
  url?: string;
  files?: Array<{
    index: number;
    name: string;
    type: string;
    size: number;
  }>;
  createdAt?: number;
}

/**
 * 외부 공유 URL 중 http:/https: 프로토콜만 허용하고 나머지 위험 스킴은 제거합니다.
 */
export function sanitizeSharedUrl(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return "";
  } catch {
    return "";
  }
}

/**
 * title · text · url 공유 항목을 중복 없이 줄바꿈으로 조합합니다.
 */
export function buildInitialShareText(params: {
  title?: string | null;
  text?: string | null;
  url?: string | null;
}): string {
  const parts: string[] = [];
  const title = params.title?.trim() ?? "";
  const text = params.text?.trim() ?? "";
  const safeUrl = sanitizeSharedUrl(params.url);

  if (title) parts.push(title);
  if (text && text !== title) parts.push(text);
  if (safeUrl && !parts.some((part) => part.includes(safeUrl))) {
    parts.push(safeUrl);
  }
  return parts.join("\n");
}

export async function loadPendingSharePayload(
  shareId: string,
): Promise<PendingSharePayload | null> {
  if (typeof window === "undefined" || !("caches" in window)) return null;
  const trimmedId = shareId.trim();
  if (!trimmedId) return null;

  try {
    const cache = await window.caches.open(SHARE_TARGET_CACHE);
    const metaRes = await cache.match(`/__fellow_share_meta/${trimmedId}`);
    if (!metaRes) return null;

    const meta = (await metaRes.json()) as StoredShareMeta;
    const files: File[] = [];
    for (const fileMeta of meta.files ?? []) {
      const fileRes = await cache.match(`/__fellow_share_file/${trimmedId}/${fileMeta.index}`);
      if (!fileRes) continue;
      const blob = await fileRes.blob();
      files.push(
        new File([blob], fileMeta.name || `shared-file-${fileMeta.index + 1}`, {
          type: fileMeta.type || blob.type || "application/octet-stream",
        }),
      );
    }

    return {
      title: meta.title ?? "",
      text: meta.text ?? "",
      url: sanitizeSharedUrl(meta.url),
      files,
    };
  } catch {
    return null;
  }
}

export async function clearPendingSharePayload(shareId?: string | null): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    const cache = await window.caches.open(SHARE_TARGET_CACHE);
    const keys = await cache.keys();
    const targetPrefixMeta = shareId ? `/__fellow_share_meta/${shareId.trim()}` : null;
    const targetPrefixFile = shareId ? `/__fellow_share_file/${shareId.trim()}/` : null;
    const now = Date.now();

    for (const req of keys) {
      const pathname = new URL(req.url).pathname;
      if (
        (targetPrefixMeta && pathname === targetPrefixMeta) ||
        (targetPrefixFile && pathname.startsWith(targetPrefixFile))
      ) {
        await cache.delete(req);
        continue;
      }

      if (pathname.startsWith("/__fellow_share_meta/")) {
        try {
          const res = await cache.match(req);
          const meta = (await res?.json()) as StoredShareMeta | undefined;
          if (meta?.createdAt && now - meta.createdAt > STALE_SHARE_TTL_MS) {
            const staleId = pathname.slice("/__fellow_share_meta/".length);
            await cache.delete(req);
            for (const fReq of keys) {
              if (new URL(fReq.url).pathname.startsWith(`/__fellow_share_file/${staleId}/`)) {
                await cache.delete(fReq);
              }
            }
          }
        } catch {
          await cache.delete(req);
        }
      }
    }
  } catch {
    // 임시 공유 캐시 정리 실패는 무시합니다.
  }
}

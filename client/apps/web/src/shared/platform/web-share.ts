import { isDesktopRuntime } from "@/shared/platform/runtime";

export function canNativeWebShare(): boolean {
  return (
    !isDesktopRuntime() &&
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  );
}

export async function shareContentViaOs(payload: {
  title?: string;
  text?: string;
  url?: string;
}): Promise<"shared" | "cancelled" | "copied" | "failed"> {
  if (canNativeWebShare()) {
    try {
      await navigator.share(payload);
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return "cancelled";
      }
    }
  }

  const fallback = payload.url ?? payload.text ?? payload.title ?? "";
  if (!fallback || typeof navigator === "undefined" || !navigator.clipboard) {
    return "failed";
  }
  try {
    await navigator.clipboard.writeText(fallback);
    return "copied";
  } catch {
    return "failed";
  }
}

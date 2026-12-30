import type { AppBrowserPermission } from "@/shared/api/types";

/**
 * 인앱 iframe의 `allow` 속성 값을 만듭니다.
 * Origin을 생략한 기능은 iframe의 `src` Origin에만 위임되므로, 앱이 다른 Origin으로 이동하면 권한이 따라가지 않습니다.
 */
export function buildAppIframeAllow(
  permissions?: readonly AppBrowserPermission[] | null,
): string | undefined {
  if (!permissions || permissions.length === 0) return undefined;
  return permissions.join("; ");
}

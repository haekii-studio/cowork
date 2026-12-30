import type { AppBrowserPermission } from "@/shared/api/types";
import type { IconName } from "@/shared/ui/icon";

export interface AppBrowserPermissionMeta {
  readonly permission: AppBrowserPermission;
  readonly label: string;
  readonly description: string;
  readonly icon: IconName;
}

export const APP_BROWSER_PERMISSION_LIST: readonly AppBrowserPermissionMeta[] = [
  {
    permission: "microphone",
    label: "마이크",
    description: "앱 화면에서 음성을 녹음할 수 있어요. 처음 쓸 때 브라우저가 한 번 더 확인해요.",
    icon: "microphone",
  },
];

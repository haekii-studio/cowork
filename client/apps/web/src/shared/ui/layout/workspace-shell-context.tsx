import { createContext, useContext } from "react";

export type NewRoomInitialMode = "channel" | "group" | "dm";

export interface RoomSettingsRequest {
  roomId: string;
  nonce: number;
}

export interface WorkspaceTopbarCrumb {
  label: string;
  to?: string;
}

export interface WorkspaceTopbarMeta {
  activeRoomId?: string | null;
  crumbs?: readonly WorkspaceTopbarCrumb[];
  rightPanelOpen?: boolean;
  rightPanelLabel?: string;
  onToggleRightPanel?: () => void;
  onOpenMore?: () => void;
  moreLabel?: string;
}

export interface WorkspaceShellContextValue {
  sidebarOpen: boolean;
  toggleSidebar: () => void;
  topbarMeta: WorkspaceTopbarMeta | null;
  setTopbarMeta: (meta: WorkspaceTopbarMeta | null) => void;
  inboxOpen: boolean;
  setInboxOpen: (open: boolean) => void;
  toggleInbox: () => void;
  openNewRoom: (mode?: NewRoomInitialMode) => void;
  requestRoomSettings: (roomId: string) => void;
  roomSettingsRequest: RoomSettingsRequest | null;
  clearRoomSettingsRequest: () => void;
  openSearch: () => void;
  setPanelResizing: (active: boolean) => void;
}

const WorkspaceShellContext = createContext<WorkspaceShellContextValue>({
  sidebarOpen: true,
  toggleSidebar: () => undefined,
  topbarMeta: null,
  setTopbarMeta: () => undefined,
  inboxOpen: false,
  setInboxOpen: () => undefined,
  toggleInbox: () => undefined,
  openNewRoom: () => undefined,
  requestRoomSettings: () => undefined,
  roomSettingsRequest: null,
  clearRoomSettingsRequest: () => undefined,
  openSearch: () => undefined,
  setPanelResizing: () => undefined,
});

export const WorkspaceShellProvider = WorkspaceShellContext.Provider;

export function useWorkspaceShell(): WorkspaceShellContextValue {
  return useContext(WorkspaceShellContext);
}

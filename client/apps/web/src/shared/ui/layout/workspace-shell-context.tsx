import { createContext, useContext } from "react";

export type NewRoomInitialMode = "channel" | "group" | "dm";

export interface RoomSettingsRequest {
  roomId: string;
  nonce: number;
}

export interface WorkspaceShellContextValue {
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

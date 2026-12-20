import { createContext, useContext, type ReactNode } from "react";

export interface PageChromeValue {
  sidebarToggle: ReactNode;
  openSearch: () => void;
  openMobileMenu: () => void;
  openNotifications: () => void;
  unreadNotificationCount: number;
}

const PageChromeContext = createContext<PageChromeValue>({
  sidebarToggle: null,
  openSearch: () => {},
  openMobileMenu: () => {},
  openNotifications: () => {},
  unreadNotificationCount: 0,
});

export const PageChromeProvider = PageChromeContext.Provider;

export function usePageChrome(): PageChromeValue {
  return useContext(PageChromeContext);
}

import { createContext, useContext, type ReactNode } from "react";

export interface PageChromeValue {
  sidebarToggle: ReactNode;
  openSearch: () => void;
}

const PageChromeContext = createContext<PageChromeValue>({
  sidebarToggle: null,
  openSearch: () => {},
});

export const PageChromeProvider = PageChromeContext.Provider;

export function usePageChrome(): PageChromeValue {
  return useContext(PageChromeContext);
}

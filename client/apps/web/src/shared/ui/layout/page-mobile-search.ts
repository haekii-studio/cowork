import { createContext, useContext, useEffect, useRef } from "react";

export interface PageMobileSearchConfig {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  label: string;
}

interface PageMobileSearchContextValue {
  setSearchConfig: (config: PageMobileSearchConfig | null) => void;
}

export const PageMobileSearchContext = createContext<PageMobileSearchContextValue | null>(null);

/**
 * 관리형 페이지의 목록 검색을 <Page> 모바일 헤더의 접이식 돋보기·알약 검색바로 위임합니다.
 * <Page> 바깥에서 호출되면 false를 반환해 기존 인라인 검색바를 그대로 유지합니다.
 */
export function useRegisterPageMobileSearch(config: PageMobileSearchConfig | null): boolean {
  const ctx = useContext(PageMobileSearchContext);
  const onChangeRef = useRef<((next: string) => void) | null>(config?.onChange ?? null);

  useEffect(() => {
    onChangeRef.current = config?.onChange ?? null;
  }, [config?.onChange]);

  const enabled = config !== null;
  const value = config?.value ?? "";
  const placeholder = config?.placeholder ?? "";
  const label = config?.label ?? "";

  useEffect(() => {
    if (!ctx) return;
    if (!enabled) {
      ctx.setSearchConfig(null);
      return;
    }
    ctx.setSearchConfig({
      value,
      placeholder,
      label,
      onChange: (next) => onChangeRef.current?.(next),
    });
  }, [ctx, enabled, value, placeholder, label]);

  useEffect(() => {
    if (!ctx) return;
    return () => {
      ctx.setSearchConfig(null);
    };
  }, [ctx]);

  return ctx !== null && enabled;
}

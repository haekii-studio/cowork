import { useEffect, useState } from "react";

/**
 * 입력값 변경을 지정한 시간(ms)만큼 지연(디바운스)해 반환합니다.
 * 빈 문자열로 초기화할 때는 지체 없이 즉시 반영합니다.
 */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        setDebounced(value);
      },
      value === "" ? 0 : delayMs,
    );
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return value === "" ? value : debounced;
}

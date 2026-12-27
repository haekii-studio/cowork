import { MutationCache, QueryClient } from "@tanstack/react-query";
import { ProblemDetailsError } from "@/shared/api/http";

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: {
      suppressGlobalError?: boolean;
    };
  }
}

type GlobalMutationErrorHandler = (error: unknown) => void;

let globalMutationErrorHandler: GlobalMutationErrorHandler | null = null;

/**
 * 개별 `onError`가 없는 뮤테이션 실패 시 AppShell 토스트 등 전역 알림을 연결합니다.
 */
export function registerGlobalMutationErrorHandler(
  handler: GlobalMutationErrorHandler | null,
): void {
  globalMutationErrorHandler = handler;
}

export const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.options.onError || mutation.options.meta?.suppressGlobalError) {
        return;
      }
      globalMutationErrorHandler?.(error);
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (failureCount, error) => {
        if (error instanceof ProblemDetailsError && error.status < 500) {
          return false;
        }
        return failureCount < 1;
      },
    },
  },
});

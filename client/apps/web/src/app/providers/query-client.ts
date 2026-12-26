import { QueryClient } from "@tanstack/react-query";
import { ProblemDetailsError } from "@/shared/api/http";

export const queryClient = new QueryClient({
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

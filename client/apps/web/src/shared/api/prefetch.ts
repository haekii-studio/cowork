import type { FetchQueryOptions, QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * 라우트 전환 로더에서 데이터를 미리 적재하되, 개별 API 오류가 화면 이동 자체를 막지 않게 합니다.
 * 실패한 요청은 페이지 내부의 기존 오류·빈 상태 UI로 자연스럽게 이어집니다.
 */
export async function prefetchQuiet<
  TQueryFnData,
  TError = Error,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(
  queryClient: QueryClient,
  options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey>,
): Promise<TData | undefined> {
  try {
    return await queryClient.ensureQueryData(options);
  } catch {
    return undefined;
  }
}

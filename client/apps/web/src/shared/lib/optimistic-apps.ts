import type { QueryClient } from "@tanstack/react-query";
import { fellowQueryKeys } from "@/shared/api/query-keys";
import type {
  AppDetailView,
  AppSummaryView,
  FavoriteAppItemView,
} from "@/shared/api/types";

export interface AppsCacheSnapshot {
  apps: AppSummaryView[] | undefined;
  favorites: FavoriteAppItemView[] | undefined;
  detailSlug?: string;
  detail?: AppDetailView | undefined;
}

export function snapshotAppsCaches(
  queryClient: QueryClient,
  detailSlug?: string,
): AppsCacheSnapshot {
  return {
    apps: queryClient.getQueryData<AppSummaryView[]>(fellowQueryKeys.apps),
    favorites: queryClient.getQueryData<FavoriteAppItemView[]>(fellowQueryKeys.appFavorites),
    ...(detailSlug !== undefined
      ? {
          detailSlug,
          detail: queryClient.getQueryData<AppDetailView>(fellowQueryKeys.appDetail(detailSlug)),
        }
      : {}),
  };
}

export function restoreAppsCaches(
  queryClient: QueryClient,
  snapshot: AppsCacheSnapshot,
): void {
  queryClient.setQueryData(fellowQueryKeys.apps, snapshot.apps);
  queryClient.setQueryData(fellowQueryKeys.appFavorites, snapshot.favorites);
  if (snapshot.detailSlug !== undefined) {
    queryClient.setQueryData(fellowQueryKeys.appDetail(snapshot.detailSlug), snapshot.detail);
  }
}

export function patchAppsFavoriteCache(
  queryClient: QueryClient,
  slug: string,
  nextFavorited: boolean,
): void {
  let matchedApp: AppSummaryView | AppDetailView | undefined;

  queryClient.setQueryData<AppSummaryView[]>(fellowQueryKeys.apps, (prev) => {
    if (!prev) return prev;
    return prev.map((app) => {
      if (app.slug !== slug) return app;
      matchedApp = app;
      return {
        ...app,
        favorited: nextFavorited,
        favoritePosition: nextFavorited ? (app.favoritePosition ?? prev.length) : null,
      };
    });
  });

  queryClient.setQueryData<AppDetailView>(fellowQueryKeys.appDetail(slug), (prev) => {
    if (!prev) return prev;
    matchedApp = prev;
    return {
      ...prev,
      favorited: nextFavorited,
      favoritePosition: nextFavorited ? (prev.favoritePosition ?? 0) : null,
    };
  });

  queryClient.setQueryData<FavoriteAppItemView[]>(fellowQueryKeys.appFavorites, (prev) => {
    if (!prev) return prev;
    if (!nextFavorited) {
      return prev.filter((item) => item.slug !== slug);
    }
    if (prev.some((item) => item.slug === slug)) return prev;
    if (!matchedApp) return prev;
    const entry: FavoriteAppItemView = {
      slug: matchedApp.slug,
      title: matchedApp.title,
      iconUrl: matchedApp.iconUrl,
      launchUrl: matchedApp.launchUrl,
      authMode: matchedApp.authMode,
      capabilities:
        matchedApp.capabilities && matchedApp.capabilities.length > 0
          ? matchedApp.capabilities
          : ["ui"],
      position: prev.length,
    };
    return [...prev, entry];
  });
}

export function patchAppsPinnedCache(
  queryClient: QueryClient,
  slug: string,
  nextPinned: boolean,
): void {
  queryClient.setQueryData<AppDetailView>(fellowQueryKeys.appDetail(slug), (prev) => {
    if (!prev) return prev;
    return { ...prev, pinned: nextPinned };
  });
  queryClient.setQueryData<AppSummaryView[]>(fellowQueryKeys.apps, (prev) => {
    if (!prev) return prev;
    return prev.map((app) => (app.slug === slug ? { ...app, pinned: nextPinned } : app));
  });
}

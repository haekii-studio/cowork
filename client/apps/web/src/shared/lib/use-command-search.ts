import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type { IconName } from "@/shared/ui/icon";
import { CATALOG_TYPE_LABELS, ONTOLOGY_STATUS_LABELS } from "@/shared/ui/status-badge";
import { getSearchableNavItems, type DenNavPath } from "@/shared/ui/layout/nav";

export type SearchScope = "all" | "ontology" | "catalog" | "messages" | "nav";

export const SEARCH_SCOPE_OPTIONS: ReadonlyArray<{
  value: SearchScope;
  label: string;
}> = [
  { value: "all", label: "전체" },
  { value: "ontology", label: "온톨로지" },
  { value: "catalog", label: "플러그인" },
  { value: "messages", label: "대화" },
  { value: "nav", label: "메뉴" },
];

export interface SearchResultItem {
  id: string;
  scope: Exclude<SearchScope, "all">;
  group: "메뉴" | "대화" | "온톨로지" | "플러그인";
  title: string;
  subtitle?: string;
  badge?: string;
  icon: IconName;
  onSelect: () => Promise<void>;
}

export interface UseCommandSearchOptions {
  enabled: boolean;
  isAdmin: boolean;
  query: string;
  scope?: SearchScope;
  limitPerGroup?: number;
}

/**
 * 데스크톱 빠른 검색 다이얼로그와 모바일 전용 /search 페이지가 공용으로 사용하는 통합 검색 훅.
 * 메뉴 · 대화방 · 회사 지식 · 플러그인 결과를 한 곳에서 집계하고 범위별로 거른다.
 */
export function useCommandSearch({
  enabled,
  isAdmin,
  query,
  scope = "all",
  limitPerGroup = 6,
}: UseCommandSearchOptions) {
  const navigate = useNavigate();
  const trimmed = query.trim();
  const [debouncedQuery, setDebouncedQuery] = useState(trimmed);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [trimmed]);

  const ontologyQuery = useQuery({
    queryKey: coworkQueryKeys.ontologyList({ q: debouncedQuery || undefined, size: limitPerGroup }),
    queryFn: () => coworkApi.ontology.list({ q: debouncedQuery || undefined, size: limitPerGroup }),
    enabled: enabled && (scope === "all" || scope === "ontology"),
  });

  const catalogQuery = useQuery({
    queryKey: coworkQueryKeys.catalogList({ q: debouncedQuery || undefined, size: limitPerGroup }),
    queryFn: () => coworkApi.catalog.list({ q: debouncedQuery || undefined, size: limitPerGroup }),
    enabled: enabled && (scope === "all" || scope === "catalog"),
  });

  const roomsQuery = useQuery({
    queryKey: coworkQueryKeys.messagingRooms,
    queryFn: () => coworkApi.messaging.listRooms(),
    enabled: enabled && (scope === "all" || scope === "messages"),
    staleTime: 20_000,
  });

  const navItems = useMemo(() => getSearchableNavItems(isAdmin), [isAdmin]);

  const results = useMemo<SearchResultItem[]>(() => {
    const lower = trimmed.toLowerCase();
    const list: SearchResultItem[] = [];

    if (scope === "all" || scope === "nav") {
      for (const item of navItems) {
        if (
          !lower ||
          item.label.toLowerCase().includes(lower) ||
          (item.description?.toLowerCase().includes(lower) ?? false) ||
          item.to.toLowerCase().includes(lower)
        ) {
          list.push({
            id: `nav:${item.id ?? item.to}`,
            scope: "nav",
            group: "메뉴",
            title: item.label,
            subtitle: item.description,
            badge: item.adminOnly ? "관리" : undefined,
            icon: item.icon,
            onSelect: async () => {
              await navigate({ to: item.to as DenNavPath, search: item.search as never });
            },
          });
        }
      }
    }

    if (scope === "all" || scope === "messages") {
      const rooms = Array.isArray(roomsQuery.data) ? roomsQuery.data : [];
      const matchedRooms = rooms
        .filter((room) => {
          if (!lower) return true;
          return (
            room.title.toLowerCase().includes(lower) ||
            room.description.toLowerCase().includes(lower)
          );
        })
        .slice(0, limitPerGroup);

      for (const room of matchedRooms) {
        list.push({
          id: `msg:${room.id}`,
          scope: "messages",
          group: "대화",
          title: room.title,
          subtitle:
            room.description ||
            (room.kind === "bot_dm"
              ? "에이전트 대화"
              : room.kind === "group"
                ? `채널 · 그룹 · ${room.memberCount}명`
                : "1:1 대화"),
          badge: room.unreadCount > 0 ? `${room.unreadCount}` : undefined,
          icon: room.kind === "bot_dm" ? "sparkles" : room.kind === "group" ? "users" : "chat",
          onSelect: async () => {
            await navigate({ to: "/messages/$roomId", params: { roomId: room.id } });
          },
        });
      }
    }

    if (scope === "all" || scope === "ontology") {
      for (const entity of ontologyQuery.data?.items ?? []) {
        list.push({
          id: `ont:${entity.id}`,
          scope: "ontology",
          group: "온톨로지",
          title: entity.title,
          subtitle: entity.entityKey,
          badge: ONTOLOGY_STATUS_LABELS[entity.status],
          icon: "layers",
          onSelect: async () => {
            await navigate({
              to: "/ontology/$entityKey",
              params: { entityKey: entity.entityKey },
            });
          },
        });
      }
    }

    if (scope === "all" || scope === "catalog") {
      for (const asset of catalogQuery.data?.items ?? []) {
        list.push({
          id: `cat:${asset.id}`,
          scope: "catalog",
            group: "플러그인",
          title: asset.title,
          subtitle: asset.canonicalKey,
          badge: CATALOG_TYPE_LABELS[asset.itemType],
          icon: "shapes",
          onSelect: async () => {
            await navigate({
              to: "/plugins/$slug",
              params: { slug: asset.slug },
              search: { itemType: asset.itemType },
            });
          },
        });
      }
    }

    return list;
  }, [trimmed, scope, navItems, roomsQuery.data, ontologyQuery.data, catalogQuery.data, limitPerGroup, navigate]);

  const grouped = useMemo(() => {
    const map = new Map<
      SearchResultItem["group"],
      Array<{ item: SearchResultItem; idx: number }>
    >();
    results.forEach((item, idx) => {
      const bucket = map.get(item.group) ?? [];
      bucket.push({ item, idx });
      map.set(item.group, bucket);
    });
    return Array.from(map.entries());
  }, [results]);

  const isFetching =
    ontologyQuery.isFetching || catalogQuery.isFetching || roomsQuery.isFetching;

  return {
    results,
    grouped,
    isFetching,
  };
}

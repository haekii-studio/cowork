import { useMemo, useState } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
  type InfiniteData,
} from "@tanstack/react-query";
import {
  Avatar,
  Button,
  Card,
  Select,
  Skeleton,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useCoworkTheme } from "@/app/providers/theme-store";
import { FeedComposerModal } from "@/features/feed/feed-composer-modal";
import { FeedPostCard } from "@/features/feed/feed-post-card";
import { FeedSideRail } from "@/features/feed/feed-side-rail";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  CursorSlice,
  FeedPostKind,
  FeedPostView,
  FeedReactionEmoji,
  FeedVisibility,
} from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Page } from "@/shared/ui/layout/page";
import { usePageChrome } from "@/shared/ui/layout/page-chrome";

export const Route = createFileRoute("/_app/")({
  beforeLoad: () => {
    throw redirect({ to: "/messages" });
  },
  component: FeedHomePage,
});

type KindFilter = "all" | FeedPostKind;
type VisibilityFilter = "all" | FeedVisibility;

function FeedHomePage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { openSearch } = usePageChrome();
  const { crew } = useCoworkTheme();
  const queryClient = useQueryClient();
  const toast = useToast();
  const isAdmin = isAdminRole(user.role);

  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);

  const trimmedQuery = searchInput.trim();
  const filterParams = useMemo(
    () => ({
      q: trimmedQuery || undefined,
      kind: kindFilter === "all" ? undefined : kindFilter,
      visibility: visibilityFilter === "all" ? undefined : visibilityFilter,
      size: 20,
    }),
    [trimmedQuery, kindFilter, visibilityFilter],
  );

  const feedQueryKey = useMemo(() => coworkQueryKeys.feedPosts(filterParams), [filterParams]);

  const feedQuery = useInfiniteQuery({
    queryKey: feedQueryKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      coworkApi.feed.list({
        ...filterParams,
        cursor: pageParam,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const projectsQuery = useQuery({
    queryKey: coworkQueryKeys.projects,
    queryFn: () => coworkApi.projects.list(),
  });

  const myAvatarSrc = useMemo(
    () => avatarPresetDataUri({ crew, seed: user.id }),
    [crew, user.id],
  );

  const reactionMutation = useMutation({
    mutationFn: ({ postId, emoji }: { postId: string; emoji: FeedReactionEmoji }) =>
      coworkApi.feed.toggleReaction(postId, emoji),
    onSuccess: (nextReactions, { postId }) => {
      queryClient.setQueryData<InfiniteData<CursorSlice<FeedPostView>>>(feedQueryKey, (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          pages: prev.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === postId ? { ...item, reactions: nextReactions } : item,
            ),
          })),
        };
      });
    },
    onError: (err) => {
      toast.show({
        title: "반응 반영 실패",
        description:
          err instanceof ProblemDetailsError ? err.message : "잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
    },
  });

  const pinMutation = useMutation({
    mutationFn: ({ postId, pinned }: { postId: string; pinned: boolean }) =>
      coworkApi.feed.setPinned(postId, pinned),
    onSuccess: async (_, { pinned }) => {
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedRoot });
      toast.show({
        title: pinned ? "게시물을 상단에 고정했습니다." : "상단 고정을 해제했습니다.",
        color: "neutral",
      });
    },
    onError: (err) => {
      toast.show({
        title: "고정 상태 변경 실패",
        description: err instanceof ProblemDetailsError ? err.message : "권한을 확인해 주세요.",
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (postId: string) => coworkApi.feed.remove(postId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedRoot });
      toast.show({ title: "게시물을 삭제했습니다.", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: "게시물 삭제 실패",
        description:
          err instanceof ProblemDetailsError ? err.message : "삭제 권한을 확인해 주세요.",
        color: "danger",
      });
    },
  });

  const posts = useMemo(
    () => feedQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [feedQuery.data],
  );
  const hasFilter = Boolean(trimmedQuery) || kindFilter !== "all" || visibilityFilter !== "all";

  return (
    <Page
      crumbs={[{ label: "피드" }]}
      maxWidth={1160}
      toolsActive={Boolean(trimmedQuery || visibilityFilter !== "all")}
      actions={
        <span className="cowork-desktop-only">
          <Button
            variant="outlined"
            size="s"
            start={<Icon name="search" size={15} />}
            onClick={openSearch}
          >
            빠른 검색
          </Button>
        </span>
      }
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          start={<Icon name="plus" size={15} />}
          onClick={() => setComposerOpen(true)}
        >
          글쓰기
        </Button>
      }
      views={
        <div className="cowork-pill-filter-rail" role="tablist" aria-label="피드 유형 필터">
          {(
            [
              { value: "all", label: "전체" },
              { value: "agent_report", label: "에이전트 보고" },
              { value: "post", label: "팀 소식" },
              { value: "announcement", label: "공지" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={kindFilter === opt.value}
              className="cowork-pill-filter-chip"
              data-active={kindFilter === opt.value ? "" : undefined}
              onClick={() => setKindFilter(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      }
      tools={
        <>
          <TextField
            size="s"
            aria-label="피드 검색"
            placeholder="제목·본문·작성자 검색..."
            start={<Icon name="search" size={14} />}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <Select
            size="s"
            aria-label="공개 범위 필터"
            value={visibilityFilter}
            onChange={(e) => setVisibilityFilter(e.target.value as VisibilityFilter)}
          >
            <option value="all">모든 범위</option>
            <option value="org">전사 공개</option>
            <option value="project">프로젝트 한정</option>
            {isAdmin ? <option value="admin_only">운영자 전용</option> : null}
          </Select>
        </>
      }
    >
      <div className="cowork-feed-layout">
        <section className="cowork-feed-main" aria-label="피드 타임라인">
          <button
            type="button"
            className="cowork-feed-trigger"
            onClick={() => setComposerOpen(true)}
          >
            <Avatar src={myAvatarSrc} name={user.displayName} size="s" color="brand" />
            <span className="cowork-feed-trigger-text">
              팀원에게 소식을 공유하거나 이미지·링크·관련 지식을 남겨 보세요...
            </span>
            <Icon name="edit" size={16} />
          </button>

          {feedQuery.isLoading ? (
            <div className="cowork-stack-m">
              {[0, 1, 2].map((idx) => (
                <Card key={idx} variant="outlined" size="m">
                  <div className="cowork-stack-s">
                    <div className="cowork-row">
                      <Skeleton shape="circle" width="36px" height="36px" />
                      <div className="cowork-stack-xs" style={{ flex: 1 }}>
                        <Skeleton shape="text" width="160px" height="16px" />
                        <Skeleton shape="text" width="110px" height="12px" />
                      </div>
                    </div>
                    <Skeleton shape="text" width="75%" height="20px" />
                    <Skeleton shape="text" width="100%" height="48px" />
                  </div>
                </Card>
              ))}
            </div>
          ) : feedQuery.isError ? (
            <CoworkEmptyState
              stage
              kind={typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error"}
              title={
                typeof navigator !== "undefined" && !navigator.onLine
                  ? "네트워크 연결을 기다리고 있습니다"
                  : "피드를 불러오지 못했습니다"
              }
              description={
                typeof navigator !== "undefined" && !navigator.onLine
                  ? "인터넷 연결이 복구되면 최신 피드를 자동으로 불러옵니다."
                  : "잠시 후 다시 시도해 주세요."
              }
              actions={
                <Button variant="outlined" size="s" onClick={() => void feedQuery.refetch()}>
                  다시 시도
                </Button>
              }
            />
          ) : posts.length === 0 ? (
            <CoworkEmptyState
              stage
              kind={hasFilter ? "search" : "empty"}
              title={hasFilter ? "조건에 맞는 게시물이 없습니다" : "아직 피드 게시물이 없습니다"}
              description={
                hasFilter
                  ? "필터나 검색어를 바꾸어 다른 에이전트 보고와 팀 소식을 확인해 보세요."
                  : "첫 번째 팀 소식을 작성하거나 스케줄러 에이전트 보고를 기다려 보세요."
              }
              actions={
                hasFilter ? (
                  <Button
                    variant="outlined"
                    size="s"
                    onClick={() => {
                      setKindFilter("all");
                      setVisibilityFilter("all");
                      setSearchInput("");
                    }}
                  >
                    필터 초기화
                  </Button>
                ) : (
                  <Button
                    color="brand"
                    variant="accent"
                    size="s"
                    start={<Icon name="plus" size={15} />}
                    onClick={() => setComposerOpen(true)}
                  >
                    첫 게시물 작성
                  </Button>
                )
              }
            />
          ) : (
            <>
              {posts.map((post) => (
                <FeedPostCard
                  key={post.id}
                  post={post}
                  busy={pinMutation.isPending || deleteMutation.isPending}
                  onToggleReaction={(postId, emoji) => reactionMutation.mutate({ postId, emoji })}
                  onTogglePin={(postId, pinned) => pinMutation.mutate({ postId, pinned })}
                  onDelete={(postId) => deleteMutation.mutate(postId)}
                />
              ))}

              {feedQuery.hasNextPage ? (
                <div className="cowork-row" style={{ justifyContent: "center" }}>
                  <Button
                    variant="outlined"
                    size="s"
                    disabled={feedQuery.isFetchingNextPage}
                    onClick={() => void feedQuery.fetchNextPage()}
                  >
                    {feedQuery.isFetchingNextPage ? "불러오는 중..." : "이전 게시물 더 보기"}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </section>

        <FeedSideRail isAdmin={isAdmin} />
      </div>

      <FeedComposerModal
        open={composerOpen}
        isAdmin={isAdmin}
        projects={projectsQuery.data ?? []}
        onClose={() => setComposerOpen(false)}
      />
    </Page>
  );
}

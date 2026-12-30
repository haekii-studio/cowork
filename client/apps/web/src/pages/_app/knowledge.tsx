import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  DatePicker,
  LoadMore,
  Pagination,
  Select,
  Spinner,
  Table,
  Tabs,
  TabsList,
  TabsTab,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import {
  buildFilterQueryParams,
  formatValidityRange,
  getKnowledgeErrorMessage,
  KNOWLEDGE_CHANGE_TYPE_LABELS,
  KNOWLEDGE_DOMAIN_MAP,
  KNOWLEDGE_DOMAIN_OPTIONS,
  KNOWLEDGE_STATUS_LABELS,
  KnowledgeDetailDialog,
  KnowledgeEntityDialog,
  knowledgeQueryKeys,
  KnowledgeSupersedeDialog,
  resolveItemValidityBadge,
  type KnowledgeEntitySubmitPayload,
  type KnowledgeItemFilter,
  type KnowledgeSupersedeSubmitPayload,
} from "@/features/knowledge";
import { coworkApi, meQueryOptions } from "@/shared/api/cowork-api";
import type {
  OntologyDomainGroup,
  OntologyEntityDetail,
  OntologyEntitySummary,
} from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { hasPermission } from "@/shared/lib/permissions";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";
import { useTableColumnResize } from "@/shared/ui/use-table-column-resize";

type KnowledgeTab = "items" | "history";

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
const MOBILE_BATCH_SIZE = 25;

export const Route = createFileRoute("/_app/knowledge")({
  component: KnowledgeBasePage,
});

function KnowledgeBasePage() {
  const { data: me } = useSuspenseQuery(meQueryOptions());
  const isMobile = useIsMobile();
  const branding = useWorkspaceBranding();
  const { setTopbarMeta } = useWorkspaceShell();
  const queryClient = useQueryClient();
  const toast = useToast();

  const canPropose = hasPermission(me, "knowledge.propose") || hasPermission(me, "knowledge.write");
  const canWrite = hasPermission(me, "knowledge.write");

  const [tab, setTab] = useState<KnowledgeTab>("items");
  const [itemFilter, setItemFilter] = useState<KnowledgeItemFilter>("active");
  const [domainFilter, setDomainFilter] = useState<OntologyDomainGroup | "all">("all");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [asOfDate, setAsOfDate] = useState("");
  const [search, setSearch] = useState("");
  const [showPinnedIndex, setShowPinnedIndex] = useState(false);
  const [showReviewBanner, setShowReviewBanner] = useState(false);

  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [formState, setFormState] = useState<{ open: boolean; editing: OntologyEntityDetail | null }>({
    open: false,
    editing: null,
  });
  const [supersedeSource, setSupersedeSource] = useState<OntologyEntityDetail | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OntologyEntityDetail | null>(null);
  const [pageSize, setPageSize] = useState<number>(25);

  const debouncedSearch = useDebouncedValue(search, 250);
  const itemsTableScrollRef = useTableColumnResize<HTMLDivElement>(!isMobile && tab === "items");
  const historyTableScrollRef = useTableColumnResize<HTMLDivElement>(!isMobile && tab === "history");

  useEffect(() => {
    setTopbarMeta({
      crumbs: [{ label: branding.name || "Cowork", to: "/" }, { label: "지식베이스" }],
    });
    return () => setTopbarMeta(null);
  }, [branding.name, setTopbarMeta]);

  const filterParams = useMemo(() => buildFilterQueryParams(itemFilter), [itemFilter]);
  const baseFilterParams = useMemo(
    () => ({
      q: debouncedSearch.trim() || undefined,
      domainGroup: domainFilter === "all" ? undefined : domainFilter,
      pinned: pinnedOnly ? true : undefined,
      asOf: asOfDate || undefined,
      validity: filterParams.validity,
      status: filterParams.status,
    }),
    [asOfDate, debouncedSearch, domainFilter, filterParams, pinnedOnly],
  );

  const filterKey = useMemo(
    () => JSON.stringify({ ...baseFilterParams, pageSize }),
    [baseFilterParams, pageSize],
  );
  const [paginationState, setPaginationState] = useState<{
    filterKey: string;
    cursorStack: Array<string | undefined>;
  }>({
    filterKey,
    cursorStack: [undefined],
  });
  const activeCursorStack =
    paginationState.filterKey === filterKey ? paginationState.cursorStack : [undefined];
  const currentPage = activeCursorStack.length;
  const currentCursor = activeCursorStack[activeCursorStack.length - 1];

  const desktopListParams = useMemo(
    () => ({
      ...baseFilterParams,
      cursor: currentCursor,
      size: pageSize,
    }),
    [baseFilterParams, currentCursor, pageSize],
  );

  const statsQuery = useQuery({
    queryKey: knowledgeQueryKeys.stats(asOfDate || undefined),
    queryFn: () => coworkApi.ontology.stats(asOfDate || undefined),
    staleTime: 15_000,
  });

  const listQuery = useQuery({
    queryKey: knowledgeQueryKeys.list(desktopListParams),
    queryFn: () => coworkApi.ontology.list(desktopListParams),
    placeholderData: keepPreviousData,
    enabled: !isMobile && tab === "items",
  });

  const mobileListQuery = useInfiniteQuery({
    queryKey: [...knowledgeQueryKeys.list({ ...baseFilterParams, size: MOBILE_BATCH_SIZE }), "infinite"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      coworkApi.ontology.list({
        ...baseFilterParams,
        cursor: pageParam,
        size: MOBILE_BATCH_SIZE,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: isMobile && tab === "items",
  });

  const pinnedSummaryQuery = useQuery({
    queryKey: knowledgeQueryKeys.pinnedSummary(asOfDate || undefined),
    queryFn: () => coworkApi.ontology.pinnedSummary({ asOf: asOfDate || undefined, limit: 20 }),
    staleTime: 30_000,
  });

  const reviewQuery = useQuery({
    queryKey: knowledgeQueryKeys.reviewCandidates(asOfDate || undefined),
    queryFn: () => coworkApi.ontology.reviewCandidates({ asOf: asOfDate || undefined }),
    staleTime: 60_000,
  });

  const historyQuery = useQuery({
    queryKey: knowledgeQueryKeys.globalRevisions(50),
    queryFn: () => coworkApi.ontology.globalRevisions(50),
    enabled: tab === "history",
  });

  const invalidateKnowledge = () =>
    queryClient.invalidateQueries({ queryKey: knowledgeQueryKeys.root });

  const saveMutation = useMutation({
    mutationFn: async (payload: KnowledgeEntitySubmitPayload) => {
      if (payload.mode === "create") {
        return coworkApi.ontology.create({
          entityKey: payload.entityKey,
          domainGroup: payload.domainGroup,
          title: payload.title || undefined,
          summary: payload.summary || undefined,
          pinned: payload.pinned,
          validFrom: payload.validFrom,
          validTo: payload.validTo,
          attributes: payload.attributes,
          reason: payload.reason,
        });
      }
      return coworkApi.ontology.update(payload.entityKey, {
        title: payload.title || undefined,
        summary: payload.summary || undefined,
        pinned: payload.pinned,
        validFrom: payload.validFrom,
        validTo: payload.validTo,
        attributes: payload.attributes,
        reason: payload.reason,
      });
    },
    onSuccess: async (saved) => {
      await invalidateKnowledge();
      setFormState({ open: false, editing: null });
      toast.show({
        title:
          saved.status === "verified"
            ? "저장하고 바로 반영했어요"
            : "검토 대기 상태로 제출했어요",
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "저장하지 못했어요"),
        color: "danger",
      });
    },
  });

  const togglePinMutation = useMutation({
    mutationFn: ({ entityKey, pinned }: { entityKey: string; pinned: boolean }) =>
      coworkApi.ontology.update(entityKey, {
        pinned,
        reason: pinned ? "핵심 요약 목차 지정" : "핵심 요약 목차 해제",
      }),
    onSuccess: async (_res, vars) => {
      await invalidateKnowledge();
      toast.show({
        title: vars.pinned ? "핵심 항목으로 지정했어요" : "핵심 표시를 해제했어요",
        color: "neutral",
      });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "핵심 상태를 바꾸지 못했어요"),
        color: "danger",
      });
    },
  });

  const approveMutation = useMutation({
    mutationFn: (entityKey: string) => coworkApi.ontology.approve(entityKey),
    onSuccess: async () => {
      await invalidateKnowledge();
      toast.show({ title: "항목을 승인했어요", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "승인하지 못했어요"),
        color: "danger",
      });
    },
  });

  const supersedeMutation = useMutation({
    mutationFn: (payload: KnowledgeSupersedeSubmitPayload) =>
      coworkApi.ontology.supersede(payload.oldEntityKey, {
        newEntityKey: payload.newEntityKey,
        title: payload.title || undefined,
        summary: payload.summary || undefined,
        effectiveFrom: payload.effectiveFrom,
        validTo: payload.validTo,
        pinned: payload.pinned,
        attributes: payload.attributes,
        reason: payload.reason,
      }),
    onSuccess: async (res) => {
      await invalidateKnowledge();
      setSupersedeSource(null);
      setDetailKey(res.createdEntity.entityKey);
      toast.show({ title: "기존 항목을 마감하고 새 항목으로 교체했어요", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "교체하지 못했어요"),
        color: "danger",
      });
    },
  });

  const rollbackMutation = useMutation({
    mutationFn: ({ entityKey, revisionNo }: { entityKey: string; revisionNo: number }) =>
      coworkApi.ontology.rollback(entityKey, revisionNo, `버전 #${revisionNo} 상태로 롤백`),
    onSuccess: async () => {
      await invalidateKnowledge();
      toast.show({ title: "이전 버전으로 롤백했어요", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "롤백하지 못했어요"),
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (entityKey: string) => coworkApi.ontology.remove(entityKey),
    onSuccess: async () => {
      await invalidateKnowledge();
      setDeleteTarget(null);
      setDetailKey(null);
      toast.show({ title: "항목을 삭제했어요", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "삭제하지 못했어요"),
        color: "danger",
      });
    },
  });

  const busy =
    saveMutation.isPending ||
    togglePinMutation.isPending ||
    approveMutation.isPending ||
    supersedeMutation.isPending ||
    rollbackMutation.isPending ||
    deleteMutation.isPending;

  const desktopItems = listQuery.data?.items ?? [];
  const mobileItems = useMemo(
    () => mobileListQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [mobileListQuery.data],
  );
  const items = isMobile ? mobileItems : desktopItems;
  const stats = statsQuery.data;
  const pinnedSummary = pinnedSummaryQuery.data;
  const reviewReport = reviewQuery.data;
  const historyRows = historyQuery.data ?? [];

  const filterChips: ReadonlyArray<{
    id: KnowledgeItemFilter;
    label: string;
    count?: number;
  }> = [
    { id: "active", label: "유효", count: stats?.byValidity?.active },
    { id: "needs-review", label: "검토 대기", count: stats?.byStatus["needs-review"] },
    { id: "scheduled", label: "예정", count: stats?.byValidity?.scheduled },
    { id: "expired", label: "과거 기록", count: stats?.byValidity?.expired },
  ];

  const handleResetFilters = () => {
    setSearch("");
    setDomainFilter("all");
    setPinnedOnly(false);
    setAsOfDate("");
    setItemFilter("active");
  };

  const hasSearchFilter = Boolean(search.trim() || domainFilter !== "all" || pinnedOnly || asOfDate);

  const unfilteredTotalCount = useMemo(() => {
    if (hasSearchFilter || !stats) return undefined;
    if (itemFilter === "needs-review") return stats.byStatus["needs-review"];
    if (itemFilter === "scheduled") return stats.byValidity?.scheduled;
    if (itemFilter === "expired") return stats.byValidity?.expired;
    return stats.byValidity?.active;
  }, [hasSearchFilter, itemFilter, stats]);

  const desktopRangeStart = desktopItems.length > 0 ? (currentPage - 1) * pageSize + 1 : 0;
  const desktopRangeEnd = desktopRangeStart > 0 ? desktopRangeStart + desktopItems.length - 1 : 0;
  const desktopPaginationSummary =
    desktopItems.length === 0
      ? "0건"
      : typeof unfilteredTotalCount === "number"
        ? `${desktopRangeStart}–${desktopRangeEnd} / 전체 ${unfilteredTotalCount.toLocaleString("ko-KR")}건`
        : `${desktopRangeStart}–${desktopRangeEnd}건 표시 중`;

  const handlePreviousPage = () => {
    if (activeCursorStack.length <= 1) return;
    setPaginationState({
      filterKey,
      cursorStack: activeCursorStack.slice(0, -1),
    });
  };

  const handleNextPage = () => {
    const nextCursor = listQuery.data?.nextCursor;
    if (!nextCursor) return;
    setPaginationState({
      filterKey,
      cursorStack: [...activeCursorStack, nextCursor],
    });
  };

  const handlePageSizeChange = (nextSize: number) => {
    setPageSize(nextSize);
  };

  const openEditFromRow = async (item: OntologyEntitySummary) => {
    try {
      const detail = await coworkApi.ontology.get(item.entityKey);
      setFormState({ open: true, editing: detail });
    } catch (err) {
      toast.show({
        title: getKnowledgeErrorMessage(err, "항목을 불러오지 못했어요"),
        color: "danger",
      });
    }
  };

  const renderDialogs = () => (
    <>
      <KnowledgeEntityDialog
        open={formState.open}
        editing={formState.editing}
        canWrite={canWrite}
        busy={saveMutation.isPending}
        onClose={() => setFormState({ open: false, editing: null })}
        onSubmit={(payload) => saveMutation.mutate(payload)}
      />

      <KnowledgeDetailDialog
        entityKey={detailKey}
        canPropose={canPropose}
        canWrite={canWrite}
        busy={busy}
        onClose={() => setDetailKey(null)}
        onOpenEntityKey={(key) => setDetailKey(key)}
        onTogglePin={(entity) =>
          togglePinMutation.mutate({ entityKey: entity.entityKey, pinned: !entity.pinned })
        }
        onApprove={(key) => approveMutation.mutate(key)}
        onEdit={(entity) => {
          setDetailKey(null);
          setFormState({ open: true, editing: entity });
        }}
        onSupersede={(entity) => {
          setDetailKey(null);
          setSupersedeSource(entity);
        }}
        onRollback={(key, revNo) => rollbackMutation.mutate({ entityKey: key, revisionNo: revNo })}
        onRequestDelete={(entity) => setDeleteTarget(entity)}
      />

      <KnowledgeSupersedeDialog
        open={Boolean(supersedeSource)}
        source={supersedeSource}
        busy={supersedeMutation.isPending}
        onClose={() => setSupersedeSource(null)}
        onSubmit={(payload) => supersedeMutation.mutate(payload)}
      />

      <DestructiveConfirmDialog
        open={Boolean(deleteTarget)}
        title="지식 항목 삭제"
        description={
          deleteTarget
            ? `'${deleteTarget.title}' 항목을 삭제할까요? 기존 변경 이력은 기록에 남지만 목록에서는 더 이상 보이지 않아요.`
            : ""
        }
        confirmWord="삭제"
        confirmLabel="삭제"
        busy={deleteMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.entityKey);
        }}
      />
    </>
  );

  const renderStatusBadge = (status: OntologyEntitySummary["status"]) => (
    <Badge
      color={status === "verified" ? "success" : status === "inferred" ? "info" : "warning"}
      variant="filled"
      size="xs"
    >
      {KNOWLEDGE_STATUS_LABELS[status]}
    </Badge>
  );

  if (isMobile) {
    return (
      <div className="min-h-dvh bg-surface flex flex-col">
        <header className="cowork-mobile-bar">
          <div className="cowork-mobile-bar-left gap-2">
            <Link to="/" className="cowork-liquid-glass-btn shrink-0" aria-label="홈으로 돌아가기">
              <Icon name="arrow-left" size={17} />
            </Link>
            <h1 className="text-[20px] font-semibold tracking-[-0.025em] text-normal m-0">
              지식베이스
            </h1>
          </div>
          {canPropose ? (
            <button
              type="button"
              className="cowork-liquid-primary-pill !w-9 !h-9 !p-0 shrink-0"
              aria-label="새 지식 항목 추가"
              onClick={() => setFormState({ open: true, editing: null })}
            >
              <Icon name="plus" size={17} />
            </button>
          ) : null}
        </header>

        <div className="flex-1 overflow-y-auto pt-[calc(62px+env(safe-area-inset-top,0px))] pb-[calc(96px+env(safe-area-inset-bottom,0px))]">
          <div className="px-5 pt-2 pb-3 flex flex-col gap-3">
            <Tabs
              value={tab}
              onValueChange={(value) => setTab(value as KnowledgeTab)}
              variant="plain"
              size="s"
              aria-label="지식베이스 탭"
            >
              <TabsList className="gap-4 border-b border-surface">
                {(
                  [
                    { id: "items", label: "항목", icon: "database" },
                    { id: "history", label: "변경 이력", icon: "clock" },
                  ] as const
                ).map((item) => {
                  const active = tab === item.id;
                  return (
                    <TabsTab
                      key={item.id}
                      value={item.id}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={15} />
                      <span>{item.label}</span>
                    </TabsTab>
                  );
                })}
              </TabsList>
            </Tabs>

            {tab === "items" ? (
              <>
                <TextField
                  type="search"
                  variant="filled"
                  size="m"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="제목, 식별자 검색"
                  aria-label="지식베이스 검색"
                  start={<Icon name="search" size={15} aria-hidden="true" />}
                />
                <div className="cowork-pill-filter-rail pb-0.5">
                  {filterChips.map((chip) => {
                    const active = itemFilter === chip.id;
                    return (
                      <Button
                        key={chip.id}
                        type="button"
                        variant={active ? "filled" : "plain"}
                        color={active ? "brand" : "neutral"}
                        size="s"
                        className={`rounded-full whitespace-nowrap shrink-0 ${
                          active ? "" : "bg-surface-lowered text-quiet"
                        }`}
                        onClick={() => setItemFilter(chip.id)}
                      >
                        {chip.label}
                        {typeof chip.count === "number" ? ` ${chip.count}` : ""}
                      </Button>
                    );
                  })}
                  <span className="h-4 w-px bg-[var(--hkui-sys-color-surface-border)] shrink-0 mx-0.5" aria-hidden="true" />
                  <Button
                    type="button"
                    variant="plain"
                    color={pinnedOnly ? "brand" : "neutral"}
                    size="s"
                    className={`rounded-full whitespace-nowrap shrink-0 ${
                      pinnedOnly
                        ? "bg-brand-quiet text-normal"
                        : "bg-surface-lowered text-quiet"
                    }`}
                    start={<Icon name="star" variant={pinnedOnly ? "duotone" : "linear"} size={13} />}
                    onClick={() => setPinnedOnly((prev) => !prev)}
                  >
                    핵심만
                  </Button>
                </div>
              </>
            ) : null}
          </div>

          {tab === "items" ? (
            mobileListQuery.isLoading ? (
              <div className="py-16 flex justify-center">
                <Spinner size="s" label="지식베이스 불러오는 중" />
              </div>
            ) : items.length === 0 ? (
              <div className="px-5 py-10">
                <CoworkEmptyState
                  size="m"
                  kind={hasSearchFilter ? "search" : "empty"}
                  title="표시할 항목이 없어요"
                  description="필터를 조정하거나 새 지식 항목을 추가해 보세요."
                  actions={
                    canPropose && !hasSearchFilter ? (
                      <Button
                        variant="filled"
                        color="brand"
                        size="s"
                        onClick={() => setFormState({ open: true, editing: null })}
                      >
                        첫 항목 추가하기
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="flex flex-col">
                {items.map((item, idx) => {
                  const domain = KNOWLEDGE_DOMAIN_MAP.get(item.domainGroup);
                  const validityRange = formatValidityRange(item.validFrom, item.validTo);
                  return (
                    <div key={item.id}>
                      {idx > 0 ? (
                        <div className="h-px bg-[var(--hkui-sys-color-surface-border)] ml-[64px] mr-5" />
                      ) : null}
                      <button
                        type="button"
                        className="w-full px-5 py-3 flex items-start gap-3 text-left cursor-pointer"
                        onClick={() => setDetailKey(item.entityKey)}
                      >
                        <span className="w-8 h-8 rounded-[8px] bg-surface-lowered inline-flex items-center justify-center text-quiet shrink-0 mt-0.5">
                          <Icon name={domain?.icon ?? "database"} size={16} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[14px] font-medium text-normal truncate">
                              {item.title}
                            </span>
                            {item.pinned ? (
                              <Icon name="star" variant="duotone" size={13} className="text-normal shrink-0" />
                            ) : null}
                          </div>
                          <div className="mt-0.5 text-[12px] text-quiet truncate cowork-mono">
                            {item.entityKey}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {renderStatusBadge(item.status)}
                            {validityRange ? (
                              <span className="text-[11px] text-quiet">{validityRange}</span>
                            ) : null}
                          </div>
                        </div>
                      </button>
                    </div>
                  );
                })}
                <div className="px-5 pt-4 pb-6">
                  <LoadMore
                    size="m"
                    align="stretch"
                    hasMore={Boolean(mobileListQuery.hasNextPage)}
                    loading={mobileListQuery.isFetchingNextPage}
                    loadedCount={mobileItems.length}
                    totalCount={unfilteredTotalCount}
                    batchSize={MOBILE_BATCH_SIZE}
                    endLabel="모든 항목을 불러왔어요"
                    onLoadMore={() => void mobileListQuery.fetchNextPage()}
                  />
                </div>
              </div>
            )
          ) : historyQuery.isLoading ? (
            <div className="py-16 flex justify-center">
              <Spinner size="s" label="변경 이력 불러오는 중" />
            </div>
          ) : historyRows.length === 0 ? (
            <div className="px-5 py-10">
              <CoworkEmptyState
                size="m"
                kind="empty"
                title="아직 변경 이력이 없어요"
                description="항목을 추가하거나 수정하면 이곳에 기록돼요."
              />
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--hkui-sys-color-surface-border)] px-5">
              {historyRows.map((rev) => {
                const isLatest = rev.revisionNo === rev.currentRevisionNo;
                return (
                  <div key={rev.id} className="py-3 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-medium text-normal truncate">
                        {rev.entityTitle}
                      </span>
                      <span className="cowork-mono text-[11.5px] text-quiet shrink-0">
                        #{rev.revisionNo}
                      </span>
                    </div>
                    <p className="m-0 text-[12.5px] text-quiet">
                      {KNOWLEDGE_CHANGE_TYPE_LABELS[rev.changeType] ?? rev.changeType}
                      {rev.diffSummary ? ` · ${rev.diffSummary}` : ""}
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] text-quiet">
                        {formatRelativeDate(rev.createdAt)}
                      </span>
                      {canWrite && !isLatest ? (
                        <Button
                          variant="outlined"
                          size="xs"
                          disabled={busy}
                          onClick={() =>
                            rollbackMutation.mutate({
                              entityKey: rev.entityKey,
                              revisionNo: rev.revisionNo,
                            })
                          }
                        >
                          롤백
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {renderDialogs()}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-surface">
      <div className="max-w-[1040px] mx-auto px-6 lg:px-10 pt-9 pb-16">
        <header className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-[22px] leading-[28px] font-semibold tracking-[-0.025em] text-normal m-0">
              지식베이스
            </h1>
            <p className="text-[13.5px] text-quiet m-0 mt-1.5">
              제품, 인프라, 정책, 용어와 적용 기간을 한곳에서 관리해요.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {pinnedSummary && pinnedSummary.totalPinnedCount > 0 ? (
              <Button
                variant="outlined"
                size="m"
                start={<Icon name="star" variant={showPinnedIndex ? "duotone" : "linear"} size={14} />}
                onClick={() => setShowPinnedIndex((prev) => !prev)}
              >
                핵심 목차 {pinnedSummary.totalPinnedCount}
              </Button>
            ) : null}
            {canPropose ? (
              <Button
                variant="filled"
                color="brand"
                size="m"
                start={<Icon name="plus" size={15} />}
                onClick={() => setFormState({ open: true, editing: null })}
              >
                {canWrite ? "새 항목 추가" : "항목 제안"}
              </Button>
            ) : null}
          </div>
        </header>

        {showPinnedIndex && pinnedSummary?.markdown ? (
          <div className="mb-5 p-4 rounded-box bg-surface-lowered flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold text-normal">
                에이전트 상시 주입 핵심 목차 ({pinnedSummary.items.length}건)
              </span>
              <Button
                type="button"
                variant="plain"
                size="xs"
                className="text-quiet hover:text-normal"
                onClick={() => setShowPinnedIndex(false)}
              >
                접기
              </Button>
            </div>
            <pre className="m-0 text-[12.5px] leading-[1.6] text-normal cowork-mono whitespace-pre-wrap">
              {pinnedSummary.markdown}
            </pre>
          </div>
        ) : null}

        {reviewReport && reviewReport.totalCount > 0 ? (
          <div className="mb-5 px-4 py-3 rounded-box bg-surface-lowered flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[13px] text-normal">
                <Icon name="warning" size={15} className="text-quiet shrink-0" />
                <span>
                  정리 제안 <strong>{reviewReport.totalCount}건</strong>
                  <span className="text-quiet ml-2">
                    중복 {reviewReport.duplicates.length} · 상충 {reviewReport.conflicts.length} · 만료 임박 {reviewReport.expiringSoon.length}
                  </span>
                </span>
              </div>
              <Button
                type="button"
                variant="plain"
                size="xs"
                className="text-quiet hover:text-normal"
                onClick={() => setShowReviewBanner((prev) => !prev)}
              >
                {showReviewBanner ? "숨기기" : "후보 보기"}
              </Button>
            </div>
            {showReviewBanner ? (
              <div className="pt-2 border-t border-surface flex flex-col gap-1.5">
                {[...reviewReport.conflicts, ...reviewReport.expiringSoon, ...reviewReport.duplicates]
                  .slice(0, 8)
                  .map((cand) => (
                    <div
                      key={`${cand.kind}:${cand.entityKeys.join(",")}`}
                      className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]"
                    >
                      <span className="text-normal">{cand.summary}</span>
                      <div className="flex items-center gap-1.5">
                        {cand.entityKeys.map((k) => (
                          <Button
                            key={k}
                            type="button"
                            variant="plain"
                            size="xs"
                            className="bg-surface text-normal cowork-mono"
                            onClick={() => setDetailKey(k)}
                          >
                            {k}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* 메인 탭 — 검색 박스를 하단으로 분리해 탭 전환 시 세로 흔들림을 제거한다 */}
        <div className="border-b border-surface mb-4">
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as KnowledgeTab)}
            variant="plain"
            size="s"
            aria-label="지식베이스 보기"
          >
            <TabsList className="gap-2">
              {(
                [
                  { id: "items", label: "항목", icon: "database", count: stats?.byValidity?.active },
                  { id: "history", label: "변경 이력", icon: "clock" },
                ] as const
              ).map((item) => {
                const active = tab === item.id;
                return (
                  <TabsTab
                    key={item.id}
                    value={item.id}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={15} />
                    <span>{item.label}</span>
                    {"count" in item && typeof item.count === "number" ? (
                      <span className="text-[12px] text-quiet tabular-nums">{item.count}</span>
                    ) : null}
                  </TabsTab>
                );
              })}
            </TabsList>
          </Tabs>
        </div>

        {tab === "items" ? (
          <>
            <div className="flex flex-col gap-2.5 mb-4">
              {/* 1줄: 검색 + 유형 + 기준 날짜 (row-wrap 없음) */}
              <div className="flex flex-nowrap items-center gap-2 min-w-0">
                <div className="flex-1 min-w-0 max-w-[360px]">
                  <TextField
                    type="search"
                    variant="filled"
                    size="s"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="제목, 식별자 검색"
                    aria-label="지식베이스 검색"
                    start={<Icon name="search" size={15} aria-hidden="true" />}
                  />
                </div>

                <div className="ml-auto shrink-0 flex flex-nowrap items-center gap-2">
                  <div className="w-[116px] lg:w-[132px]">
                    <Select
                      aria-label="유형 필터"
                      variant="filled"
                      size="s"
                      value={domainFilter}
                      onChange={(e) => setDomainFilter(e.target.value as OntologyDomainGroup | "all")}
                    >
                      <option value="all">전체 유형</option>
                      {KNOWLEDGE_DOMAIN_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="w-[136px] lg:w-[152px]">
                    <DatePicker
                      variant="filled"
                      size="s"
                      label="기준 날짜"
                      placeholder="기준 날짜"
                      value={asOfDate || null}
                      onValueChange={(value) => setAsOfDate(value)}
                    />
                  </div>
                </div>
              </div>

              {/* 2줄: 상태 칩 1줄 레일 + 초기화 (row-wrap 없음) */}
              <div className="flex flex-nowrap items-center justify-between gap-2 min-w-0">
                <div className="cowork-pill-filter-rail flex-1">
                  {filterChips.map((chip) => {
                    const active = itemFilter === chip.id;
                    return (
                      <Button
                        key={chip.id}
                        type="button"
                        variant={active ? "filled" : "plain"}
                        color={active ? "brand" : "neutral"}
                        size="s"
                        className={`rounded-full shrink-0 whitespace-nowrap ${
                          active ? "" : "bg-surface-lowered text-quiet hover:text-normal"
                        }`}
                        onClick={() => setItemFilter(chip.id)}
                      >
                        <span>{chip.label}</span>
                        {typeof chip.count === "number" ? (
                          <span className="ml-1 tabular-nums opacity-80">{chip.count}</span>
                        ) : null}
                      </Button>
                    );
                  })}

                  <span
                    className="h-4 w-px bg-[var(--hkui-sys-color-surface-border)] shrink-0 mx-0.5"
                    aria-hidden="true"
                  />

                  <Button
                    type="button"
                    variant="plain"
                    color={pinnedOnly ? "brand" : "neutral"}
                    size="s"
                    className={`rounded-full shrink-0 whitespace-nowrap ${
                      pinnedOnly
                        ? "bg-brand-quiet text-normal"
                        : "bg-surface-lowered text-quiet hover:text-normal"
                    }`}
                    start={<Icon name="star" variant={pinnedOnly ? "duotone" : "linear"} size={13} />}
                    onClick={() => setPinnedOnly((prev) => !prev)}
                  >
                    핵심만
                  </Button>
                </div>

                {hasSearchFilter ? (
                  <Button
                    variant="plain"
                    size="xs"
                    className="shrink-0 whitespace-nowrap"
                    onClick={handleResetFilters}
                  >
                    초기화
                  </Button>
                ) : null}
              </div>
            </div>

            {listQuery.isLoading ? (
              <div className="py-20 flex justify-center">
                <Spinner size="s" label="지식베이스 불러오는 중" />
              </div>
            ) : items.length === 0 ? (
              <CoworkEmptyState
                stage
                kind={hasSearchFilter ? "search" : "empty"}
                title={
                  hasSearchFilter
                    ? "조건에 맞는 항목이 없어요"
                    : itemFilter === "needs-review"
                      ? "검토 대기 항목이 없어요"
                      : itemFilter === "scheduled"
                        ? "예정된 항목이 없어요"
                        : itemFilter === "expired"
                          ? "과거 기록이 없어요"
                          : "등록된 지식 항목이 없어요"
                }
                description={
                  hasSearchFilter
                    ? "검색어나 필터를 조정해서 다시 확인해 보세요."
                    : "제품, 도메인, 정책 같은 핵심 기준을 추가하면 에이전트와 팀이 함께 참고할 수 있어요."
                }
                actions={
                  hasSearchFilter ? (
                    <Button variant="outlined" size="s" onClick={handleResetFilters}>
                      검색 · 필터 초기화
                    </Button>
                  ) : canPropose && itemFilter === "active" ? (
                    <Button
                      variant="filled"
                      color="brand"
                      size="s"
                      start={<Icon name="plus" size={14} />}
                      onClick={() => setFormState({ open: true, editing: null })}
                    >
                      첫 항목 추가하기
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
              <div ref={itemsTableScrollRef}>
              <Table
                className="cowork-table"
                size="m"
                aria-label="지식베이스 항목 목록"
                data-layout="fixed"
                data-resizable=""
              >
                <thead>
                  <tr>
                    <th>항목</th>
                    <th className="w-[74px]">유형</th>
                    <th className="w-[88px]">상태</th>
                    <th className="w-[118px] hidden xl:table-cell">유효 기간</th>
                    <th className="w-[76px] hidden lg:table-cell">수정</th>
                    <th className="w-[156px] text-right">작업</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const domain = KNOWLEDGE_DOMAIN_MAP.get(item.domainGroup);
                    const validityState = resolveItemValidityBadge(item, asOfDate || undefined);
                    const validityRange = formatValidityRange(item.validFrom, item.validTo);
                    return (
                      <tr
                        key={item.id}
                        className="cursor-pointer"
                        onClick={(ev) => {
                          if ((ev.target as HTMLElement).closest("button")) return;
                          setDetailKey(item.entityKey);
                        }}
                      >
                        <td>
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span className="w-7 h-7 rounded-[7px] bg-surface-lowered text-quiet inline-flex items-center justify-center shrink-0 mt-0.5">
                              <Icon name={domain?.icon ?? "database"} size={15} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className="text-[13.5px] font-medium text-normal truncate"
                                  title={item.title}
                                >
                                  {item.title}
                                </span>
                                {item.pinned ? (
                                  <Badge color="brand" variant="filled" size="xs" className="shrink-0">
                                    핵심
                                  </Badge>
                                ) : null}
                              </div>
                              <div
                                className="text-[12px] text-quiet truncate"
                                title={item.summary ? `${item.summary} · ${item.entityKey}` : item.entityKey}
                              >
                                {item.summary ? `${item.summary} · ` : ""}
                                <span className="cowork-mono">{item.entityKey}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap">
                          <span className="text-[12.5px] text-quiet">
                            {domain?.label ?? item.domainGroup}
                          </span>
                        </td>
                        <td className="whitespace-nowrap">{renderStatusBadge(item.status)}</td>
                        <td className="whitespace-nowrap hidden xl:table-cell">
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[12.5px] text-normal tabular-nums">
                              {validityRange ?? "상시 유효"}
                            </span>
                            {validityState === "scheduled" ? (
                              <span className="text-[11px] text-quiet">적용 예정</span>
                            ) : validityState === "expired" ? (
                              <span className="text-[11px] text-quiet">만료됨</span>
                            ) : null}
                          </div>
                        </td>
                        <td className="whitespace-nowrap hidden lg:table-cell">
                          <span
                            className="text-[12px] text-quiet tabular-nums"
                            title={formatFullDateTime(item.updatedAt)}
                          >
                            {formatRelativeDate(item.updatedAt)}
                          </span>
                        </td>
                        <td className="w-[156px] text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            {canWrite && item.status !== "verified" ? (
                              <Button
                                type="button"
                                variant="outlined"
                                color="neutral"
                                size="xs"
                                className="whitespace-nowrap shrink-0"
                                disabled={busy}
                                onClick={() => approveMutation.mutate(item.entityKey)}
                              >
                                승인
                              </Button>
                            ) : null}
                            {canWrite ? (
                              <Button
                                type="button"
                                variant="plain"
                                size="xs"
                                className="w-7 h-7 !p-0 text-quiet hover:text-normal"
                                aria-label={item.pinned ? "핵심 표시 해제" : "핵심 항목 지정"}
                                title={item.pinned ? "핵심 표시 해제" : "핵심 항목 지정"}
                                onClick={() =>
                                  togglePinMutation.mutate({
                                    entityKey: item.entityKey,
                                    pinned: !item.pinned,
                                  })
                                }
                              >
                                <Icon
                                  name="star"
                                  variant={item.pinned ? "duotone" : "linear"}
                                  size={14}
                                />
                              </Button>
                            ) : null}
                            {canPropose || canWrite ? (
                              <Button
                                type="button"
                                variant="plain"
                                size="xs"
                                className="w-7 h-7 !p-0 text-quiet hover:text-normal"
                                aria-label={`${item.title} 수정`}
                                title="수정"
                                onClick={() => void openEditFromRow(item)}
                              >
                                <Icon name="edit" size={14} />
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
              </div>
              <Pagination
                mode="cursor"
                size="m"
                border="top"
                pageSize={pageSize}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                loadedCount={desktopItems.length}
                hasPrevious={activeCursorStack.length > 1}
                hasNext={Boolean(listQuery.data?.nextCursor)}
                disabled={listQuery.isFetching}
                summary={desktopPaginationSummary}
                onPrevious={handlePreviousPage}
                onNext={handleNextPage}
                onPageSizeChange={handlePageSizeChange}
              />
              </>
            )}
          </>
        ) : historyQuery.isLoading ? (
          <div className="py-20 flex justify-center">
            <Spinner size="s" label="변경 이력 불러오는 중" />
          </div>
        ) : historyRows.length === 0 ? (
          <CoworkEmptyState
            stage
            kind="empty"
            title="아직 변경 이력이 없어요"
            description="항목을 추가하거나 수정·승인·롤백하면 이곳에 순서대로 기록돼요."
          />
        ) : (
          <div ref={historyTableScrollRef}>
          <Table
            className="cowork-table"
            size="m"
            aria-label="지식베이스 변경 이력"
            data-layout="fixed"
            data-resizable=""
          >
            <thead>
              <tr>
                <th>항목</th>
                <th className="w-[58px]">버전</th>
                <th className="w-[82px]">작업</th>
                <th className="w-[84px]">상태</th>
                <th className="w-[26%] hidden xl:table-cell">변경 내용</th>
                <th className="w-[74px] hidden lg:table-cell">시각</th>
                <th className="w-[68px] text-right">롤백</th>
              </tr>
            </thead>
            <tbody>
              {historyRows.map((rev) => {
                const isLatest = rev.revisionNo === rev.currentRevisionNo;
                return (
                  <tr key={rev.id}>
                    <td>
                      <Button
                        type="button"
                        variant="plain"
                        size="xs"
                        className="w-full max-w-full justify-start text-left min-w-0 !px-0 !h-auto hover:underline"
                        onClick={() => setDetailKey(rev.entityKey)}
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className="text-[13.5px] font-medium text-normal truncate"
                            title={rev.entityTitle}
                          >
                            {rev.entityTitle}
                          </div>
                          <div
                            className="text-[11.5px] text-quiet cowork-mono truncate"
                            title={rev.entityKey}
                          >
                            {rev.entityKey}
                          </div>
                        </div>
                      </Button>
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="cowork-mono text-[12.5px] text-normal tabular-nums">
                        #{rev.revisionNo}
                      </span>
                    </td>
                    <td className="whitespace-nowrap">
                      <Badge color="neutral" variant="filled" size="xs">
                        {KNOWLEDGE_CHANGE_TYPE_LABELS[rev.changeType] ?? rev.changeType}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap">{renderStatusBadge(rev.statusSnapshot)}</td>
                    <td className="min-w-0 hidden xl:table-cell">
                      <div
                        className="text-[12.5px] text-normal truncate"
                        title={rev.diffSummary ?? undefined}
                      >
                        {rev.diffSummary ?? "-"}
                      </div>
                      {rev.reason ? (
                        <div className="text-[11.5px] text-quiet truncate" title={rev.reason}>
                          {rev.reason}
                        </div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap hidden lg:table-cell">
                      <span
                        className="text-[12px] text-quiet tabular-nums"
                        title={formatFullDateTime(rev.createdAt)}
                      >
                        {formatRelativeDate(rev.createdAt)}
                      </span>
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {canWrite && !isLatest ? (
                        <Button
                          variant="outlined"
                          size="xs"
                          disabled={busy}
                          onClick={() =>
                            rollbackMutation.mutate({
                              entityKey: rev.entityKey,
                              revisionNo: rev.revisionNo,
                            })
                          }
                        >
                          롤백
                        </Button>
                      ) : isLatest ? (
                        <span className="text-[11.5px] text-quiet">현재</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          </div>
        )}
      </div>

      {renderDialogs()}
    </div>
  );
}

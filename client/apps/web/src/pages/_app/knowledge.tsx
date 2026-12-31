import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import {
  Badge,
  Button,
  Combobox,
  type ComboboxOption,
  DatePicker,
  LoadMore,
  Pagination,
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
  KNOWLEDGE_STATUS_LABELS,
  KnowledgeChecksPanel,
  KnowledgeDetailDialog,
  KnowledgeEntityDialog,
  KnowledgeProposalsPanel,
  KnowledgeProvenanceMeta,
  knowledgeQueryKeys,
  KnowledgeSchemaPanel,
  KnowledgeSupersedeDialog,
  resolveEntityTypeMeta,
  resolveItemValidityBadge,
  resolveSafeIconName,
  type KnowledgeEntitySubmitPayload,
  type KnowledgeItemFilter,
  type KnowledgeSupersedeSubmitPayload,
} from "@/features/knowledge";
import { coworkApi, meQueryOptions } from "@/shared/api/cowork-api";
import type {
  KnowledgeDomainGroup,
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

type KnowledgeTab = "items" | "proposals" | "checks" | "schema";

interface KnowledgeSearchParams {
  key?: string;
  tab?: KnowledgeTab;
}

const VALID_TABS = new Set<KnowledgeTab>(["items", "proposals", "checks", "schema"]);
const ALL_DOMAIN_VALUE = "__all__";
const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
const MOBILE_BATCH_SIZE = 25;

export const Route = createFileRoute("/_app/knowledge")({
  validateSearch: (search: Record<string, unknown>): KnowledgeSearchParams => {
    const rawKey = typeof search.key === "string" ? search.key.trim() : "";
    const rawTab = typeof search.tab === "string" ? search.tab : "";
    return {
      key: rawKey || undefined,
      tab: VALID_TABS.has(rawTab as KnowledgeTab) ? (rawTab as KnowledgeTab) : undefined,
    };
  },
  component: KnowledgeBasePage,
});

function KnowledgeBasePage() {
  const { data: me } = useSuspenseQuery(meQueryOptions());
  const routeSearch = Route.useSearch();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const branding = useWorkspaceBranding();
  const { setTopbarMeta } = useWorkspaceShell();
  const queryClient = useQueryClient();
  const toast = useToast();

  const canPropose = hasPermission(me, "knowledge.propose") || hasPermission(me, "knowledge.write");
  const canWrite = hasPermission(me, "knowledge.write");

  const tab: KnowledgeTab = routeSearch.tab ?? "items";
  const [itemFilter, setItemFilter] = useState<KnowledgeItemFilter>("active");
  const [domainFilter, setDomainFilter] = useState<KnowledgeDomainGroup | "all">("all");
  const [typeComboboxResetSeq, setTypeComboboxResetSeq] = useState(0);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [asOfDate, setAsOfDate] = useState("");
  const [search, setSearch] = useState("");
  const [showPinnedIndex, setShowPinnedIndex] = useState(false);

  const detailKey = routeSearch.key ?? null;
  const [formState, setFormState] = useState<{ open: boolean; editing: OntologyEntityDetail | null }>({
    open: false,
    editing: null,
  });
  const [supersedeSource, setSupersedeSource] = useState<OntologyEntityDetail | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OntologyEntityDetail | null>(null);
  const [pageSize, setPageSize] = useState<number>(25);

  const debouncedSearch = useDebouncedValue(search, 250);

  const setDetailKey = (nextKey: string | null) => {
    void navigate({
      to: "/knowledge",
      search: {
        tab: tab === "items" ? undefined : tab,
        key: nextKey ?? undefined,
      },
      replace: true,
    });
  };

  useEffect(() => {
    setTopbarMeta({
      crumbs: [{ label: branding.name || "Cowork", to: "/" }, { label: "지식베이스" }],
    });
    return () => setTopbarMeta(null);
  }, [branding.name, setTopbarMeta]);

  const handleCloseDetail = () => {
    setDetailKey(null);
  };

  const handleTabChange = (nextTab: KnowledgeTab) => {
    void navigate({
      to: "/knowledge",
      search: {
        tab: nextTab === "items" ? undefined : nextTab,
        key: detailKey ?? undefined,
      },
      replace: true,
    });
  };

  const schemaQuery = useQuery({
    queryKey: knowledgeQueryKeys.schema,
    queryFn: () => coworkApi.ontology.schema(),
    staleTime: 60_000,
  });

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
    staleTime: 30_000,
  });

  const pendingProposalsQuery = useQuery({
    queryKey: knowledgeQueryKeys.proposals("pending"),
    queryFn: () => coworkApi.ontology.listProposals({ status: "pending" }),
    staleTime: 15_000,
  });

  const invalidateKnowledge = () =>
    queryClient.invalidateQueries({ queryKey: knowledgeQueryKeys.root });

  const saveMutation = useMutation({
    mutationFn: async (payload: KnowledgeEntitySubmitPayload) => {
      // 제안 전용 권한 사용자는 원본을 덮어쓰지 않고 kb_proposals 대기열에 제출한다.
      if (!canWrite) {
        await coworkApi.ontology.createProposal({
          entityKey: payload.entityKey,
          domainGroup: payload.domainGroup,
          kind: payload.mode === "create" ? "create" : "update",
          afterPatch: {
            title: payload.title || undefined,
            summary: payload.summary || undefined,
            pinned: payload.pinned,
            validFrom: payload.validFrom,
            validTo: payload.validTo,
            attributes: payload.attributes,
          },
          reason: payload.reason,
          sourceChannel: "web",
        });
        return { kind: "proposal" as const };
      }

      if (payload.mode === "create") {
        await coworkApi.ontology.create({
          entityKey: payload.entityKey,
          domainGroup: payload.domainGroup,
          title: payload.title || undefined,
          summary: payload.summary || undefined,
          pinned: payload.pinned,
          validFrom: payload.validFrom,
          validTo: payload.validTo,
          attributes: payload.attributes,
          reason: payload.reason,
          sourceChannel: "web",
        });
        return { kind: "entity" as const };
      }

      await coworkApi.ontology.update(payload.entityKey, {
        title: payload.title || undefined,
        summary: payload.summary || undefined,
        pinned: payload.pinned,
        validFrom: payload.validFrom,
        validTo: payload.validTo,
        attributes: payload.attributes,
        reason: payload.reason,
        sourceChannel: "web",
      });
      return { kind: "entity" as const };
    },
    onSuccess: async (result) => {
      await invalidateKnowledge();
      setFormState({ open: false, editing: null });
      toast.show({
        title:
          result.kind === "proposal"
            ? "원본을 유지한 채 변경 제안을 등록했어요"
            : "저장하고 바로 반영했어요",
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
        sourceChannel: "web",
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
        sourceChannel: "web",
      }),
    onSuccess: async (res) => {
      await invalidateKnowledge();
      setSupersedeSource(null);
      setDetailKey(res.createdEntity.entityKey);
      toast.show({ title: "기존 항목을 마감하고 무중단 교체했어요", color: "success" });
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
      handleCloseDetail();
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

  const schema = schemaQuery.data;
  const entityTypes = useMemo(() => schema?.entityTypes ?? [], [schema?.entityTypes]);
  const domainTypeOptions = useMemo<ComboboxOption[]>(() => {
    const options: ComboboxOption[] = [];
    if (domainFilter !== "all") {
      options.push({ value: ALL_DOMAIN_VALUE, label: "전체 유형" });
    }
    for (const et of entityTypes) {
      options.push({ value: et.slug, label: et.label });
    }
    return options;
  }, [domainFilter, entityTypes]);

  const handleDomainFilterChange = (next: string | null) => {
    if (!next || next === ALL_DOMAIN_VALUE) {
      setDomainFilter("all");
      setTypeComboboxResetSeq((prev) => prev + 1);
      return;
    }
    setDomainFilter(next as KnowledgeDomainGroup);
  };
  const desktopItems = listQuery.data?.items ?? [];
  const mobileItems = useMemo(
    () => mobileListQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [mobileListQuery.data],
  );
  const items = isMobile ? mobileItems : desktopItems;
  const stats = statsQuery.data;
  const pinnedSummary = pinnedSummaryQuery.data;
  const reviewReport = reviewQuery.data;
  const pendingProposalCount = pendingProposalsQuery.data?.length ?? 0;
  const unresolvedChecksCount = reviewReport?.totalCount ?? 0;

  const validityFilterChips: ReadonlyArray<{
    id: KnowledgeItemFilter;
    label: string;
    count?: number;
  }> = [
    { id: "active", label: "유효", count: stats?.byValidity?.active },
    { id: "needs-review", label: "검토 대기", count: stats?.byStatus["needs-review"] },
    { id: "scheduled", label: "예정", count: stats?.byValidity?.scheduled },
    { id: "expired", label: "과거 기록", count: stats?.byValidity?.expired },
  ];

  const mainTabs: ReadonlyArray<{
    id: KnowledgeTab;
    label: string;
    icon: "database" | "git-branch" | "shield" | "sliders";
    count?: number;
    badgeColor?: "neutral" | "warning" | "danger";
  }> = [
    { id: "items", label: "항목", icon: "database", count: stats?.byValidity?.active },
    {
      id: "proposals",
      label: "변경 제안",
      icon: "git-branch",
      count: pendingProposalCount > 0 ? pendingProposalCount : undefined,
      badgeColor: pendingProposalCount > 0 ? "warning" : "neutral",
    },
    {
      id: "checks",
      label: "점검",
      icon: "shield",
      count: unresolvedChecksCount > 0 ? unresolvedChecksCount : undefined,
      badgeColor: unresolvedChecksCount > 0 ? "danger" : "neutral",
    },
    { id: "schema", label: "유형 · 규칙", icon: "sliders" },
  ];

  const handleResetFilters = () => {
    setSearch("");
    setDomainFilter("all");
    setTypeComboboxResetSeq((prev) => prev + 1);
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

  const openEditByKey = async (entityKey: string) => {
    try {
      const detail = await coworkApi.ontology.get(entityKey);
      setFormState({ open: true, editing: detail });
    } catch (err) {
      toast.show({
        title: getKnowledgeErrorMessage(err, "항목을 불러오지 못했어요"),
        color: "danger",
      });
    }
  };

  const renderStatusBadge = (status: OntologyEntitySummary["status"]) => (
    <Badge
      color={status === "verified" ? "success" : status === "inferred" ? "info" : "warning"}
      variant="filled"
      size="xs"
    >
      {KNOWLEDGE_STATUS_LABELS[status]}
    </Badge>
  );

  const renderDialogs = () => (
    <>
      <KnowledgeEntityDialog
        open={formState.open}
        editing={formState.editing}
        schema={schema}
        initialDomainGroup={domainFilter === "all" ? undefined : domainFilter}
        canWrite={canWrite}
        busy={saveMutation.isPending}
        onClose={() => setFormState({ open: false, editing: null })}
        onSubmit={(payload) => saveMutation.mutate(payload)}
      />

      <KnowledgeDetailDialog
        entityKey={detailKey}
        schema={schema}
        canPropose={canPropose}
        canWrite={canWrite}
        busy={busy}
        onClose={handleCloseDetail}
        onOpenEntityKey={(key) => setDetailKey(key)}
        onTogglePin={(entity) =>
          togglePinMutation.mutate({ entityKey: entity.entityKey, pinned: !entity.pinned })
        }
        onApprove={(key) => approveMutation.mutate(key)}
        onEdit={(entity) => {
          handleCloseDetail();
          setFormState({ open: true, editing: entity });
        }}
        onSupersede={(entity) => {
          handleCloseDetail();
          setSupersedeSource(entity);
        }}
        onRollback={(key, revNo) => rollbackMutation.mutate({ entityKey: key, revisionNo: revNo })}
        onRequestDelete={(entity) => setDeleteTarget(entity)}
      />

      <KnowledgeSupersedeDialog
        open={Boolean(supersedeSource)}
        source={supersedeSource}
        schema={schema}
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
            <Button
              type="button"
              variant="filled"
              color="brand"
              size="s"
              className="!w-9 !h-9 !p-0 rounded-full shrink-0"
              aria-label="새 지식 항목 추가"
              onClick={() => setFormState({ open: true, editing: null })}
            >
              <Icon name="plus" size={17} />
            </Button>
          ) : null}
        </header>

        <div className="flex-1 overflow-y-auto pt-[calc(62px+env(safe-area-inset-top,0px))] pb-[calc(96px+env(safe-area-inset-bottom,0px))]">
          <div className="px-4 pt-2 pb-3 flex flex-col gap-3">
            <div className="overflow-x-auto">
              <Tabs
                value={tab}
                onValueChange={(value) => handleTabChange(value as KnowledgeTab)}
                variant="plain"
                size="s"
                aria-label="지식베이스 탭"
              >
                <TabsList className="gap-3 border-b border-surface flex-nowrap">
                  {mainTabs.map((item) => {
                    const active = tab === item.id;
                    return (
                      <TabsTab
                        key={item.id}
                        value={item.id}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={14} />
                        <span>{item.label}</span>
                        {typeof item.count === "number" ? (
                          <Badge color={item.badgeColor ?? "neutral"} variant="filled" size="xs">
                            {item.count}
                          </Badge>
                        ) : null}
                      </TabsTab>
                    );
                  })}
                </TabsList>
              </Tabs>
            </div>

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
                <Combobox
                  key={`kb-type-mobile-${entityTypes.length > 0 ? "ready" : "loading"}-${typeComboboxResetSeq}`}
                  variant="filled"
                  size="m"
                  label="유형 필터"
                  placeholder="전체 유형"
                  value={domainFilter === "all" ? null : domainFilter}
                  options={domainTypeOptions}
                  onValueChange={handleDomainFilterChange}
                />
                <div className="cowork-pill-filter-rail pb-0.5">
                  {validityFilterChips.map((chip) => {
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
                  <Button
                    type="button"
                    variant="plain"
                    color={pinnedOnly ? "brand" : "neutral"}
                    size="s"
                    className={`rounded-full whitespace-nowrap shrink-0 ${
                      pinnedOnly ? "bg-brand-quiet text-normal" : "bg-surface-lowered text-quiet"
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
                  const typeMeta = resolveEntityTypeMeta(schema, item.domainGroup);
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
                          <Icon name={resolveSafeIconName(typeMeta?.icon)} size={16} />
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
                            <KnowledgeProvenanceMeta
                              actor={item.updatedBy ?? item.createdBy}
                              sourceChannel={item.sourceChannel}
                              avatarSize={16}
                            />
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
          ) : tab === "proposals" ? (
            <div className="px-4 pb-6">
              <KnowledgeProposalsPanel
                schema={schema}
                canWrite={canWrite}
                onOpenEntityKey={(key) => setDetailKey(key)}
              />
            </div>
          ) : tab === "checks" ? (
            <div className="px-4 pb-6">
              <KnowledgeChecksPanel
                report={reviewReport}
                loading={reviewQuery.isLoading}
                schema={schema}
                canEdit={canPropose}
                onOpenEntityKey={(key) => setDetailKey(key)}
                onEditEntityKey={(key) => void openEditByKey(key)}
              />
            </div>
          ) : (
            <div className="px-4 pb-6">
              <KnowledgeSchemaPanel
                schema={schema}
                loading={schemaQuery.isLoading}
                canWrite={canWrite}
              />
            </div>
          )}
        </div>

        {renderDialogs()}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-surface">
      <div className="max-w-[1120px] mx-auto px-6 lg:px-10 pt-9 pb-16">
        <header className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-[22px] leading-[28px] font-semibold tracking-[-0.025em] text-normal m-0">
              지식베이스
            </h1>
            <p className="text-[13.5px] text-quiet m-0 mt-1.5">
              서버, 서비스, 제품, 정책, 용어와 변경 제안·점검 규칙을 한곳에서 관리합니다.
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
                {canWrite ? "새 항목 추가" : "변경 제안"}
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

        <div className="border-b border-surface mb-5">
          <Tabs
            value={tab}
            onValueChange={(value) => handleTabChange(value as KnowledgeTab)}
            variant="plain"
            size="s"
            aria-label="지식베이스 보기"
          >
            <TabsList className="gap-2">
              {mainTabs.map((item) => {
                const active = tab === item.id;
                return (
                  <TabsTab
                    key={item.id}
                    value={item.id}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={15} />
                    <span>{item.label}</span>
                    {typeof item.count === "number" ? (
                      <Badge color={item.badgeColor ?? "neutral"} variant="filled" size="xs">
                        {item.count}
                      </Badge>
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
              {/* 1줄: 검색 + 유형 콤보박스 + 기준 날짜 */}
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
                <div className="flex-1 min-w-[200px] max-w-[340px]">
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

                <div className="w-[180px] shrink-0">
                  <Combobox
                    key={`kb-type-desktop-${entityTypes.length > 0 ? "ready" : "loading"}-${typeComboboxResetSeq}`}
                    variant="filled"
                    size="s"
                    label="유형 필터"
                    placeholder="전체 유형"
                    value={domainFilter === "all" ? null : domainFilter}
                    options={domainTypeOptions}
                    onValueChange={handleDomainFilterChange}
                  />
                </div>

                <div className="ml-auto shrink-0 flex flex-nowrap items-center gap-2">
                  <div className="w-[144px] lg:w-[156px]">
                    <DatePicker
                      variant="filled"
                      size="s"
                      label="기준 시점"
                      placeholder="기준 시점"
                      value={asOfDate || null}
                      onValueChange={(value) => setAsOfDate(value)}
                    />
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

              {/* 2줄: 유효 상태 칩 + 핵심 필터 */}
              <div className="cowork-pill-filter-rail">
                {validityFilterChips.map((chip) => {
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
                    : "서버, 서비스, 제품, 정책 같은 핵심 기준을 추가하면 팀과 에이전트가 함께 참고할 수 있어요."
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
                <Table
                  className="cowork-table"
                  size="m"
                  layout="fixed"
                  resizable
                  aria-label="지식베이스 항목 목록"
                >
                  <thead>
                    <tr>
                      <th>항목</th>
                      <th className="w-[82px]">유형</th>
                      <th className="w-[84px]">상태</th>
                      <th className="w-[176px] hidden lg:table-cell">작성 · 경로</th>
                      <th className="w-[116px] hidden xl:table-cell">유효 기간</th>
                      <th className="w-[74px] hidden md:table-cell">수정</th>
                      <th className="w-[132px] text-right">작업</th>
                    </tr>
                  </thead>
                    <tbody>
                      {items.map((item) => {
                        const typeMeta = resolveEntityTypeMeta(schema, item.domainGroup);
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
                                  <Icon name={resolveSafeIconName(typeMeta?.icon)} size={15} />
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
                                {typeMeta?.label ?? item.domainGroup}
                              </span>
                            </td>
                            <td className="whitespace-nowrap">{renderStatusBadge(item.status)}</td>
                            <td className="hidden lg:table-cell min-w-0">
                              <KnowledgeProvenanceMeta
                                actor={item.updatedBy ?? item.createdBy}
                                sourceChannel={item.sourceChannel}
                                avatarSize={18}
                                nowrap
                              />
                            </td>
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
                            <td className="whitespace-nowrap hidden md:table-cell">
                              <span
                                className="text-[12px] text-quiet tabular-nums"
                                title={formatFullDateTime(item.updatedAt)}
                              >
                                {formatRelativeDate(item.updatedAt)}
                              </span>
                            </td>
                            <td className="w-[132px] text-right whitespace-nowrap">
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
                                    size="s"
                                    className="text-quiet hover:text-normal"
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
                                {canPropose ? (
                                  <Button
                                    type="button"
                                    variant="plain"
                                    size="s"
                                    className="text-quiet hover:text-normal"
                                    aria-label={`${item.title} 수정`}
                                    title={canWrite ? "수정" : "변경 제안"}
                                    onClick={() => void openEditByKey(item.entityKey)}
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
                  onPageSizeChange={setPageSize}
                />
              </>
            )}
          </>
        ) : tab === "proposals" ? (
          <KnowledgeProposalsPanel
            schema={schema}
            canWrite={canWrite}
            onOpenEntityKey={(key) => setDetailKey(key)}
          />
        ) : tab === "checks" ? (
          <KnowledgeChecksPanel
            report={reviewReport}
            loading={reviewQuery.isLoading}
            schema={schema}
            canEdit={canPropose}
            onOpenEntityKey={(key) => setDetailKey(key)}
            onEditEntityKey={(key) => void openEditByKey(key)}
          />
        ) : (
          <KnowledgeSchemaPanel
            schema={schema}
            loading={schemaQuery.isLoading}
            canWrite={canWrite}
          />
        )}
      </div>

      {renderDialogs()}
    </div>
  );
}

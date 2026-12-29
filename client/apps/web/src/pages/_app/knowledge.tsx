import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner, useToast } from "@haekii-studio/ui-react";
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

type KnowledgeTab = "items" | "history";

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

  const debouncedSearch = useDebouncedValue(search, 250);

  useEffect(() => {
    setTopbarMeta({
      crumbs: [{ label: branding.name || "Cowork", to: "/" }, { label: "지식베이스" }],
    });
    return () => setTopbarMeta(null);
  }, [branding.name, setTopbarMeta]);

  const filterParams = useMemo(() => buildFilterQueryParams(itemFilter), [itemFilter]);
  const listParams = useMemo(
    () => ({
      q: debouncedSearch.trim() || undefined,
      domainGroup: domainFilter === "all" ? undefined : domainFilter,
      pinned: pinnedOnly ? true : undefined,
      asOf: asOfDate || undefined,
      validity: filterParams.validity,
      status: filterParams.status,
      size: 60,
    }),
    [asOfDate, debouncedSearch, domainFilter, filterParams, pinnedOnly],
  );

  const statsQuery = useQuery({
    queryKey: knowledgeQueryKeys.stats(asOfDate || undefined),
    queryFn: () => coworkApi.ontology.stats(asOfDate || undefined),
    staleTime: 15_000,
  });

  const listQuery = useQuery({
    queryKey: knowledgeQueryKeys.list(listParams),
    queryFn: () => coworkApi.ontology.list(listParams),
    placeholderData: keepPreviousData,
    enabled: tab === "items",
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

  const items = listQuery.data?.items ?? [];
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
      color={status === "verified" ? "success" : status === "inferred" ? "brand" : "warning"}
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
            <div className="flex items-center gap-5 border-b border-surface" role="tablist" aria-label="지식베이스 탭">
              {(
                [
                  { id: "items", label: "항목", icon: "database" },
                  { id: "history", label: "변경 이력", icon: "clock" },
                ] as const
              ).map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`pb-2 text-[13.5px] font-medium border-b-2 -mb-px inline-flex items-center gap-1.5 cursor-pointer ${
                      active ? "text-normal border-brand" : "text-quiet border-transparent"
                    }`}
                    onClick={() => setTab(item.id)}
                  >
                    <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={15} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {tab === "items" ? (
              <>
                <div className="relative">
                  <Icon
                    name="search"
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-quiet pointer-events-none"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="제목, 식별자 검색"
                    className="cowork-input pl-9"
                  />
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {filterChips.map((chip) => {
                    const active = itemFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        className={`h-8 px-3 rounded-full text-[12.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? "bg-brand text-brand-on-loud"
                            : "bg-surface-lowered text-quiet"
                        }`}
                        onClick={() => setItemFilter(chip.id)}
                      >
                        {chip.label}
                        {typeof chip.count === "number" ? ` ${chip.count}` : ""}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>

          {tab === "items" ? (
            listQuery.isLoading ? (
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
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface">
      <div className="max-w-[1040px] mx-auto px-10 pt-9 pb-16">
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
              <button
                type="button"
                className="text-[12px] text-quiet hover:text-normal cursor-pointer"
                onClick={() => setShowPinnedIndex(false)}
              >
                접기
              </button>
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
              <button
                type="button"
                className="text-[12px] text-quiet hover:text-normal cursor-pointer"
                onClick={() => setShowReviewBanner((prev) => !prev)}
              >
                {showReviewBanner ? "숨기기" : "후보 보기"}
              </button>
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
                          <button
                            key={k}
                            type="button"
                            className="px-2 py-0.5 rounded-[5px] bg-surface text-normal cowork-mono text-[11.5px] cursor-pointer"
                            onClick={() => setDetailKey(k)}
                          >
                            {k}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* 메인 탭 */}
        <div className="flex items-end justify-between gap-4 border-b border-surface mb-4">
          <div className="flex items-center gap-6" role="tablist" aria-label="지식베이스 보기">
            {(
              [
                { id: "items", label: "항목", icon: "database", count: stats?.byValidity?.active },
                { id: "history", label: "변경 이력", icon: "clock" },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`pb-2.5 text-[13.5px] font-medium border-b-2 -mb-px inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? "text-normal border-brand"
                      : "text-quiet border-transparent hover:text-normal"
                  }`}
                  onClick={() => setTab(item.id)}
                >
                  <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={15} />
                  <span>{item.label}</span>
                  {"count" in item && typeof item.count === "number" ? (
                    <span className="text-[12px] text-quiet tabular-nums">{item.count}</span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {tab === "items" ? (
            <div className="relative w-[240px] mb-2">
              <Icon
                name="search"
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-quiet pointer-events-none"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="제목, 식별자 검색"
                className="w-full h-9 pl-9 pr-3 rounded-[8px] bg-surface-raised border border-surface text-[13px] text-normal placeholder:text-quiet/70 focus:bg-surface focus:border-brand focus:outline-none"
              />
            </div>
          ) : null}
        </div>

        {tab === "items" ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {filterChips.map((chip) => {
                  const active = itemFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      className={`h-8 px-3 rounded-full text-[12.5px] font-medium transition-colors cursor-pointer ${
                        active
                          ? "bg-brand text-brand-on-loud"
                          : "bg-surface-lowered text-quiet hover:bg-surface-hover hover:text-normal"
                      }`}
                      onClick={() => setItemFilter(chip.id)}
                    >
                      <span>{chip.label}</span>
                      {typeof chip.count === "number" ? (
                        <span className="ml-1 tabular-nums opacity-80">{chip.count}</span>
                      ) : null}
                    </button>
                  );
                })}

                <button
                  type="button"
                  className={`h-8 px-3 rounded-full text-[12.5px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    pinnedOnly
                      ? "bg-brand-quiet text-normal"
                      : "bg-surface-lowered text-quiet hover:bg-surface-hover hover:text-normal"
                  }`}
                  onClick={() => setPinnedOnly((prev) => !prev)}
                >
                  <Icon name="star" variant={pinnedOnly ? "duotone" : "linear"} size={13} />
                  <span>핵심만</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="유형 필터"
                  value={domainFilter}
                  onChange={(e) => setDomainFilter(e.target.value as OntologyDomainGroup | "all")}
                  className="h-8 px-2.5 rounded-field bg-surface-raised border border-surface text-[12.5px] text-normal"
                >
                  <option value="all">전체 유형</option>
                  {KNOWLEDGE_DOMAIN_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  aria-label="기준 날짜"
                  title="특정 시점 기준 상태 조회"
                  value={asOfDate}
                  onChange={(e) => setAsOfDate(e.target.value)}
                  className="h-8 px-2.5 rounded-field bg-surface-raised border border-surface text-[12.5px] text-normal"
                />
                {hasSearchFilter ? (
                  <Button variant="plain" size="xs" onClick={handleResetFilters}>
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
              <table className="cowork-table" aria-label="지식베이스 항목 목록">
                <thead>
                  <tr>
                    <th className="w-[38%]">항목</th>
                    <th className="w-[10%]">유형</th>
                    <th className="w-[12%]">상태</th>
                    <th className="w-[18%]">유효 기간</th>
                    <th className="w-[10%]">수정</th>
                    <th className="w-[12%] text-right">작업</th>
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
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[13.5px] font-medium text-normal truncate">
                                  {item.title}
                                </span>
                                {item.pinned ? (
                                  <Badge color="brand" variant="filled" size="xs">
                                    핵심
                                  </Badge>
                                ) : null}
                              </div>
                              <div className="text-[12px] text-quiet truncate">
                                {item.summary ? `${item.summary} · ` : ""}
                                <span className="cowork-mono">{item.entityKey}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="text-[12.5px] text-quiet">
                            {domain?.label ?? item.domainGroup}
                          </span>
                        </td>
                        <td>{renderStatusBadge(item.status)}</td>
                        <td>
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
                        <td>
                          <span
                            className="text-[12px] text-quiet tabular-nums"
                            title={formatFullDateTime(item.updatedAt)}
                          >
                            {formatRelativeDate(item.updatedAt)}
                          </span>
                        </td>
                        <td className="text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {canWrite && item.status !== "verified" ? (
                              <Button
                                type="button"
                                variant="filled"
                                color="success"
                                size="xs"
                                disabled={busy}
                                onClick={() => approveMutation.mutate(item.entityKey)}
                              >
                                승인
                              </Button>
                            ) : null}
                            {canWrite ? (
                              <button
                                type="button"
                                className="w-7 h-7 rounded-[6px] hover:bg-surface-hover inline-flex items-center justify-center text-quiet hover:text-normal cursor-pointer"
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
                              </button>
                            ) : null}
                            {canPropose || canWrite ? (
                              <button
                                type="button"
                                className="w-7 h-7 rounded-[6px] hover:bg-surface-hover inline-flex items-center justify-center text-quiet hover:text-normal cursor-pointer"
                                aria-label={`${item.title} 수정`}
                                title="수정"
                                onClick={() => void openEditFromRow(item)}
                              >
                                <Icon name="edit" size={14} />
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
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
          <table className="cowork-table" aria-label="지식베이스 변경 이력">
            <thead>
              <tr>
                <th className="w-[26%]">항목</th>
                <th className="w-[10%]">버전</th>
                <th className="w-[12%]">작업</th>
                <th className="w-[12%]">상태</th>
                <th className="w-[22%]">변경 내용</th>
                <th className="w-[10%]">시각</th>
                <th className="w-[8%] text-right">롤백</th>
              </tr>
            </thead>
            <tbody>
              {historyRows.map((rev) => {
                const isLatest = rev.revisionNo === rev.currentRevisionNo;
                return (
                  <tr key={rev.id}>
                    <td>
                      <button
                        type="button"
                        className="text-left min-w-0 cursor-pointer hover:underline"
                        onClick={() => setDetailKey(rev.entityKey)}
                      >
                        <div className="text-[13.5px] font-medium text-normal truncate">
                          {rev.entityTitle}
                        </div>
                        <div className="text-[11.5px] text-quiet cowork-mono truncate">
                          {rev.entityKey}
                        </div>
                      </button>
                    </td>
                    <td>
                      <span className="cowork-mono text-[12.5px] text-normal tabular-nums">
                        #{rev.revisionNo}
                      </span>
                    </td>
                    <td>
                      <Badge color="neutral" variant="filled" size="xs">
                        {KNOWLEDGE_CHANGE_TYPE_LABELS[rev.changeType] ?? rev.changeType}
                      </Badge>
                    </td>
                    <td>{renderStatusBadge(rev.statusSnapshot)}</td>
                    <td>
                      <div className="text-[12.5px] text-normal truncate">
                        {rev.diffSummary ?? "-"}
                      </div>
                      {rev.reason ? (
                        <div className="text-[11.5px] text-quiet truncate">{rev.reason}</div>
                      ) : null}
                    </td>
                    <td>
                      <span
                        className="text-[12px] text-quiet tabular-nums"
                        title={formatFullDateTime(rev.createdAt)}
                      >
                        {formatRelativeDate(rev.createdAt)}
                      </span>
                    </td>
                    <td className="text-right">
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
          </table>
        )}
      </div>

      {renderDialogs()}
    </div>
  );
}

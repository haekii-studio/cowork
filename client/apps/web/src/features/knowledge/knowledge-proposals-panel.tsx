import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  Spinner,
  Textarea,
  useToast,
} from "@haekii-studio/ui-react";
import { fellowApi } from "@/shared/api/fellow-api";
import type {
  KnowledgeProposalStatus,
  KnowledgeProposalView,
  KnowledgeSchemaView,
} from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { FellowEmptyState } from "@/shared/ui/fellow-empty-state";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { KnowledgeActorInline, KnowledgeProvenanceMeta } from "./knowledge-provenance";
import {
  getKnowledgeErrorMessage,
  KNOWLEDGE_ATTRIBUTE_LABELS,
  KNOWLEDGE_PROPOSAL_KIND_LABELS,
  KNOWLEDGE_PROPOSAL_STATUS_LABELS,
  knowledgeQueryKeys,
  resolveEntityTypeLabel,
} from "./knowledge-queries";

interface KnowledgeProposalsPanelProps {
  schema?: KnowledgeSchemaView;
  canWrite: boolean;
  onOpenEntityKey: (entityKey: string) => void;
}

const STATUS_FILTERS: ReadonlyArray<{ id: KnowledgeProposalStatus | "all"; label: string }> = [
  { id: "pending", label: "대기 중" },
  { id: "approved", label: "승인됨" },
  { id: "rejected", label: "반려됨" },
  { id: "all", label: "전체" },
];

export function KnowledgeProposalsPanel({
  schema,
  canWrite,
  onOpenEntityKey,
}: KnowledgeProposalsPanelProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [statusFilter, setStatusFilter] = useState<KnowledgeProposalStatus | "all">("pending");
  const [supersedeTarget, setSupersedeTarget] = useState<KnowledgeProposalView | null>(null);
  const [supersedeNote, setSupersedeNote] = useState("");

  const [rejectTarget, setRejectTarget] = useState<KnowledgeProposalView | null>(null);
  const [rejectNote, setRejectNote] = useState("");

  const proposalsQuery = useQuery({
    queryKey: knowledgeQueryKeys.proposals(statusFilter),
    queryFn: () =>
      fellowApi.ontology.listProposals(
        statusFilter === "all" ? undefined : { status: statusFilter },
      ),
  });

  const invalidateKnowledge = () =>
    queryClient.invalidateQueries({ queryKey: knowledgeQueryKeys.root });

  const approveMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      mode: "apply" | "supersede";
      reviewNote?: string;
    }) =>
      fellowApi.ontology.approveProposal(payload.id, {
        mode: payload.mode,
        reviewNote: payload.reviewNote,
      }),
    onSuccess: async (_res, vars) => {
      await invalidateKnowledge();
      setSupersedeTarget(null);
      setSupersedeNote("");
      toast.show({
        title:
          vars.mode === "supersede"
            ? "제안을 무중단 교체(-1ms)로 반영했어요"
            : "제안을 승인하고 반영했어요",
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "제안을 승인하지 못했어요"),
        color: "danger",
      });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reviewNote }: { id: string; reviewNote?: string }) =>
      fellowApi.ontology.rejectProposal(id, { reviewNote }),
    onSuccess: async () => {
      await invalidateKnowledge();
      setRejectTarget(null);
      setRejectNote("");
      toast.show({ title: "제안을 반려했어요", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "제안을 반려하지 못했어요"),
        color: "danger",
      });
    },
  });

  const proposals = proposalsQuery.data ?? [];
  const busy = approveMutation.isPending || rejectMutation.isPending;

  const openSupersedeDialog = (proposal: KnowledgeProposalView) => {
    setSupersedeTarget(proposal);
    setSupersedeNote("");
  };

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="fellow-pill-filter-rail">
          {STATUS_FILTERS.map((filter) => {
            const active = statusFilter === filter.id;
            return (
              <Button
                key={filter.id}
                type="button"
                variant={active ? "filled" : "plain"}
                color={active ? "brand" : "neutral"}
                size="s"
                className={`rounded-full whitespace-nowrap shrink-0 ${
                  active ? "" : "bg-surface-lowered text-quiet hover:text-normal"
                }`}
                onClick={() => setStatusFilter(filter.id)}
              >
                {filter.label}
              </Button>
            );
          })}
        </div>
        <span className="text-[12px] text-quiet shrink-0">
          원본 항목을 덮어쓰지 않고 안전하게 검토하는 제안 대기열입니다.
        </span>
      </div>

      {proposalsQuery.isLoading ? (
        <div className="py-16 flex justify-center">
          <Spinner size="s" label="변경 제안 불러오는 중" />
        </div>
      ) : proposals.length === 0 ? (
        <FellowEmptyState
          stage
          kind={statusFilter === "pending" ? "all-done" : "empty"}
          title={
            statusFilter === "pending"
              ? "대기 중인 변경 제안이 없어요"
              : "표시할 변경 제안이 없어요"
          }
          description="외부 MCP, 채팅 비서, 멤버가 보낸 초안은 원본을 건드리지 않고 이곳에 모입니다."
        />
      ) : (
        <div className="flex flex-col gap-3 min-w-0">
          {proposals.map((proposal) => {
            const diffRows = buildDiffRows(proposal.beforeSnapshot, proposal.afterPatch);
            const isPending = proposal.status === "pending";
            return (
              <Card
                key={proposal.id}
                variant="outlined"
                size="m"
                className="min-w-0"
                header={
                  <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <Badge
                          color={
                            proposal.status === "pending"
                              ? "warning"
                              : proposal.status === "approved"
                                ? "success"
                                : "neutral"
                          }
                          variant="filled"
                          size="xs"
                        >
                          {KNOWLEDGE_PROPOSAL_STATUS_LABELS[proposal.status]}
                        </Badge>
                        <Badge color="brand" variant="outlined" size="xs">
                          {KNOWLEDGE_PROPOSAL_KIND_LABELS[proposal.kind] ?? proposal.kind}
                        </Badge>
                        <Badge color="neutral" variant="filled" size="xs">
                          {resolveEntityTypeLabel(schema, proposal.domainGroup)}
                        </Badge>
                        <Button
                          type="button"
                          variant="plain"
                          size="xs"
                          className="!px-0 !h-auto fellow-mono text-[13px] font-semibold text-normal hover:underline truncate"
                          onClick={() => onOpenEntityKey(proposal.entityKey)}
                        >
                          {proposal.entityKey}
                        </Button>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-quiet">
                        <KnowledgeProvenanceMeta
                          actor={proposal.proposedBy}
                          sourceChannel={proposal.sourceChannel}
                          avatarSize={18}
                        />
                        <span title={formatFullDateTime(proposal.createdAt)} className="tabular-nums">
                          {formatRelativeDate(proposal.createdAt)}
                        </span>
                      </div>
                    </div>

                    {isPending && canWrite ? (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          variant="filled"
                          color="success"
                          size="xs"
                          disabled={busy}
                          onClick={() =>
                            approveMutation.mutate({ id: proposal.id, mode: "apply" })
                          }
                        >
                          승인하여 반영
                        </Button>
                        {proposal.beforeSnapshot ? (
                          <Button
                            type="button"
                            variant="outlined"
                            color="brand"
                            size="xs"
                            disabled={busy}
                            onClick={() => openSupersedeDialog(proposal)}
                          >
                            무중단 교체(-1ms)
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="plain"
                          color="danger"
                          size="xs"
                          disabled={busy}
                          onClick={() => {
                            setRejectTarget(proposal);
                            setRejectNote("");
                          }}
                        >
                          반려
                        </Button>
                      </div>
                    ) : null}
                  </div>
                }
              >
                <div className="flex flex-col gap-3 min-w-0">
                  {proposal.reason ? (
                    <p className="m-0 text-[13px] text-normal break-words">
                      <span className="text-quiet mr-1.5">제안 사유:</span>
                      {proposal.reason}
                    </p>
                  ) : null}

                  <div className="rounded-field border border-surface overflow-hidden">
                    <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--hkui-sys-color-surface-border)] bg-surface-lowered text-[11.5px] font-medium text-quiet">
                      <div className="px-3 py-1.5">변경 전 (현재 원본)</div>
                      <div className="px-3 py-1.5">변경 후 (제안 내용)</div>
                    </div>
                    <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]">
                      {diffRows.map((row) => (
                        <div
                          key={row.key}
                          className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--hkui-sys-color-surface-border)] text-[12.5px] min-w-0"
                        >
                          <div className="px-3 py-2 min-w-0 bg-surface">
                            <div className="text-[11px] text-quiet mb-0.5">{row.label}</div>
                            <pre className="m-0 fellow-mono text-[12px] text-quiet whitespace-pre-wrap break-words">
                              {row.beforeText}
                            </pre>
                          </div>
                          <div className="px-3 py-2 min-w-0 bg-surface">
                            <div className="flex items-center gap-1.5 mb-0.5">
                              <span className="text-[11px] text-quiet">{row.label}</span>
                              {row.changed ? (
                                <Badge color="warning" variant="filled" size="xs">
                                  변경
                                </Badge>
                              ) : null}
                            </div>
                            <pre className="m-0 fellow-mono text-[12px] text-normal whitespace-pre-wrap break-words">
                              {row.afterText}
                            </pre>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {proposal.status !== "pending" ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-surface text-[12px] text-quiet">
                      <span>검토자:</span>
                      <KnowledgeActorInline actor={proposal.reviewedBy} avatarSize={16} />
                      {proposal.reviewedAt ? (
                        <span title={formatFullDateTime(proposal.reviewedAt)} className="tabular-nums">
                          {formatRelativeDate(proposal.reviewedAt)}
                        </span>
                      ) : null}
                      {proposal.reviewNote ? (
                        <span className="text-normal">· 메모: {proposal.reviewNote}</span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* 무중단 교체 승인 다이얼로그 */}
      <ResponsiveFormDialog
        id="knowledge-proposal-supersede-dialog"
        open={Boolean(supersedeTarget)}
        label="무중단 교체(-1ms)로 승인"
        size="m"
        onClose={() => setSupersedeTarget(null)}
      >
        <div className="p-6 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="m-0 text-[16px] font-semibold text-normal">
                무중단 교체(-1ms)로 승인
              </h3>
              <p className="m-0 mt-1 text-[12.5px] text-quiet">
                기존 <span className="fellow-mono">{supersedeTarget?.entityKey}</span>의 유효 기간을
                마감하고 새 식별자 항목으로 이어서 등록합니다.
              </p>
            </div>
            <Button
              type="button"
              variant="plain"
              size="s"
              aria-label="닫기"
              onClick={() => setSupersedeTarget(null)}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

          <Callout color="brand" size="s">
            <p className="m-0 text-[12.5px]">
              기존 기록과 관계 이력은 과거 시점 조회에 그대로 보존되며, 서버가 기존 항목의
              유효 기간을 직전 시점(-1ms)으로 자동 마감하고 새 버전을 생성합니다.
            </p>
          </Callout>

          <Field label="검토 메모 (선택)">
            <Textarea
              variant="filled"
              rows={2}
              placeholder="교체 승인 메모"
              value={supersedeNote}
              onChange={(e) => setSupersedeNote(e.target.value)}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outlined"
              size="s"
              disabled={busy}
              onClick={() => setSupersedeTarget(null)}
            >
              취소
            </Button>
            <Button
              type="button"
              variant="filled"
              color="brand"
              size="s"
              disabled={busy}
              onClick={() => {
                if (!supersedeTarget) return;
                approveMutation.mutate({
                  id: supersedeTarget.id,
                  mode: "supersede",
                  reviewNote: supersedeNote.trim() || undefined,
                });
              }}
            >
              {busy ? "처리 중..." : "무중단 교체 승인"}
            </Button>
          </div>
        </div>
      </ResponsiveFormDialog>

      {/* 반려 메모 다이얼로그 */}
      <ResponsiveFormDialog
        id="knowledge-proposal-reject-dialog"
        open={Boolean(rejectTarget)}
        label="변경 제안 반려"
        size="s"
        onClose={() => setRejectTarget(null)}
      >
        <div className="p-6 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="m-0 text-[16px] font-semibold text-normal">변경 제안 반려</h3>
              <p className="m-0 mt-1 text-[12.5px] text-quiet fellow-mono truncate">
                {rejectTarget?.entityKey}
              </p>
            </div>
            <Button
              type="button"
              variant="plain"
              size="s"
              aria-label="닫기"
              onClick={() => setRejectTarget(null)}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

          <Field label="반려 사유 (선택)">
            <Textarea
              variant="filled"
              rows={3}
              placeholder="수정이 필요한 부분이나 반려 이유"
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outlined"
              size="s"
              disabled={busy}
              onClick={() => setRejectTarget(null)}
            >
              취소
            </Button>
            <Button
              type="button"
              variant="filled"
              color="danger"
              size="s"
              disabled={busy}
              onClick={() => {
                if (!rejectTarget) return;
                rejectMutation.mutate({
                  id: rejectTarget.id,
                  reviewNote: rejectNote.trim() || undefined,
                });
              }}
            >
              {busy ? "반려 중..." : "반려"}
            </Button>
          </div>
        </div>
      </ResponsiveFormDialog>
    </div>
  );
}

function formatDiffValue(val: unknown): string {
  if (val === undefined) return "(없음)";
  if (val === null || val === "") return "(비어 있음)";
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  return JSON.stringify(val, null, 2);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function buildDiffRows(
  beforeSnapshot: Record<string, unknown> | null,
  afterPatch: Record<string, unknown>,
): Array<{
  key: string;
  label: string;
  beforeText: string;
  afterText: string;
  changed: boolean;
}> {
  const before = beforeSnapshot ?? {};
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(afterPatch)]));
  if (keys.length === 0) {
    return [
      {
        key: "empty",
        label: "내용",
        beforeText: "(없음)",
        afterText: "(변경 사항 없음)",
        changed: false,
      },
    ];
  }

  const rows: Array<{
    key: string;
    label: string;
    beforeText: string;
    afterText: string;
    changed: boolean;
  }> = [];

  for (const key of keys) {
    const beforeVal = before[key];
    const hasAfter = key in afterPatch;
    const rawAfterVal = hasAfter ? afterPatch[key] : beforeVal;

    // `attributes`가 부분 패치 객체인 경우 원본과 병합해 변경되지 않은 속성이 삭제된 것처럼 보이지 않도록 처리
    if (key === "attributes" && isPlainObject(beforeVal) && isPlainObject(rawAfterVal)) {
      const mergedAfter = { ...beforeVal, ...rawAfterVal };
      const attrKeys = Array.from(
        new Set([...Object.keys(beforeVal), ...Object.keys(mergedAfter)]),
      );
      if (attrKeys.length === 0) {
        rows.push({
          key,
          label: KNOWLEDGE_ATTRIBUTE_LABELS[key] ?? key,
          beforeText: "(비어 있음)",
          afterText: "(비어 있음)",
          changed: false,
        });
        continue;
      }
      for (const attrKey of attrKeys) {
        const beforeText = formatDiffValue(beforeVal[attrKey]);
        const afterText = formatDiffValue(mergedAfter[attrKey]);
        rows.push({
          key: `attributes.${attrKey}`,
          label: `속성 · ${KNOWLEDGE_ATTRIBUTE_LABELS[attrKey] ?? attrKey}`,
          beforeText,
          afterText,
          changed: attrKey in rawAfterVal && beforeText !== afterText,
        });
      }
      continue;
    }

    const beforeText = formatDiffValue(beforeVal);
    const afterText = formatDiffValue(rawAfterVal);
    rows.push({
      key,
      label: KNOWLEDGE_ATTRIBUTE_LABELS[key] ?? key,
      beforeText,
      afterText,
      changed: hasAfter && beforeText !== afterText,
    });
  }

  return rows;
}

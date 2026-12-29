import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner, Tabs, TabsList, TabsTab } from "@haekii-studio/ui-react";
import { coworkApi } from "@/shared/api/cowork-api";
import type { OntologyEntityDetail } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import {
  formatValidityRange,
  KNOWLEDGE_ATTRIBUTE_LABELS,
  KNOWLEDGE_CHANGE_TYPE_LABELS,
  KNOWLEDGE_DOMAIN_MAP,
  KNOWLEDGE_STATUS_LABELS,
  knowledgeQueryKeys,
} from "./knowledge-queries";

interface KnowledgeDetailDialogProps {
  entityKey: string | null;
  canPropose: boolean;
  canWrite: boolean;
  busy: boolean;
  onClose: () => void;
  onOpenEntityKey: (entityKey: string) => void;
  onTogglePin: (entity: OntologyEntityDetail) => void;
  onApprove: (entityKey: string) => void;
  onEdit: (entity: OntologyEntityDetail) => void;
  onSupersede: (entity: OntologyEntityDetail) => void;
  onRollback: (entityKey: string, revisionNo: number) => void;
  onRequestDelete: (entity: OntologyEntityDetail) => void;
}

export function KnowledgeDetailDialog({
  entityKey,
  canPropose,
  canWrite,
  busy,
  onClose,
  onOpenEntityKey,
  onTogglePin,
  onApprove,
  onEdit,
  onSupersede,
  onRollback,
  onRequestDelete,
}: KnowledgeDetailDialogProps) {
  const [section, setSection] = useState<"detail" | "history">("detail");

  const detailQuery = useQuery({
    queryKey: knowledgeQueryKeys.detail(entityKey ?? ""),
    queryFn: () => coworkApi.ontology.get(entityKey!),
    enabled: Boolean(entityKey),
  });

  const revisionsQuery = useQuery({
    queryKey: knowledgeQueryKeys.revisions(entityKey ?? ""),
    queryFn: () => coworkApi.ontology.revisions(entityKey!),
    enabled: Boolean(entityKey) && section === "history",
  });

  const entity = detailQuery.data ?? null;
  const domainLabel = entity ? (KNOWLEDGE_DOMAIN_MAP.get(entity.domainGroup)?.label ?? entity.domainGroup) : "";
  const validityLabel = entity ? formatValidityRange(entity.validFrom, entity.validTo) : null;

  return (
    <ResponsiveFormDialog
      id="knowledge-detail-dialog"
      open={Boolean(entityKey)}
      label={entity?.title ?? "지식 항목 상세"}
      size="l"
      placement="top"
      className="cowork-flush-dialog"
      onClose={onClose}
    >
      <div className="flex flex-col h-full min-h-0 max-h-[88dvh]">
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-surface shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal truncate">
                {entity?.title ?? entityKey ?? ""}
              </h2>
              {entity ? (
                <>
                  <Badge color="neutral" variant="filled" size="xs">
                    {domainLabel}
                  </Badge>
                  <Badge
                    color={
                      entity.status === "verified"
                        ? "success"
                        : entity.status === "inferred"
                          ? "brand"
                          : "warning"
                    }
                    variant="filled"
                    size="xs"
                  >
                    {KNOWLEDGE_STATUS_LABELS[entity.status]}
                  </Badge>
                  {entity.pinned ? (
                    <Badge color="brand" variant="filled" size="xs">
                      핵심
                    </Badge>
                  ) : null}
                </>
              ) : null}
            </div>
            {entity ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-quiet">
                <span className="cowork-mono">{entity.entityKey}</span>
                <span>버전 #{entity.currentRevisionNo}</span>
                <span>{validityLabel ? `유효 기간: ${validityLabel}` : "상시 유효"}</span>
              </div>
            ) : null}
          </div>
          <Button
            type="button"
            variant="plain"
            size="s"
            aria-label="닫기"
            className="w-8 h-8 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </Button>
        </div>

        <div className="px-6 border-b border-surface shrink-0">
          <Tabs
            value={section}
            onValueChange={(value) => setSection(value as "detail" | "history")}
            variant="plain"
            size="s"
            aria-label="지식 항목 상세 탭"
          >
            <TabsList className="gap-2">
              {(
                [
                  { id: "detail", label: "내용 · 관계", icon: "document" },
                  { id: "history", label: "변경 이력", icon: "clock" },
                ] as const
              ).map((item) => {
                const active = section === item.id;
                return (
                  <TabsTab
                    key={item.id}
                    value={item.id}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={14} />
                    <span>{item.label}</span>
                  </TabsTab>
                );
              })}
            </TabsList>
          </Tabs>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
          {detailQuery.isLoading ? (
            <div className="py-16 flex justify-center">
              <Spinner size="s" label="항목 정보를 불러오는 중" />
            </div>
          ) : !entity ? (
            <p className="m-0 py-8 text-center text-[13.5px] text-quiet">
              항목을 찾을 수 없어요.
            </p>
          ) : section === "detail" ? (
            <div className="flex flex-col gap-6">
              {entity.summary ? (
                <p className="m-0 text-[14px] leading-[1.6] text-normal break-keep">
                  {entity.summary}
                </p>
              ) : null}

              <section className="flex flex-col gap-2">
                <h3 className="m-0 text-[13px] font-semibold text-normal">상세 속성</h3>
                <dl className="m-0 divide-y divide-[var(--hkui-sys-color-surface-border)] border-t border-b border-surface">
                  {Object.entries(entity.attributes).map(([key, value]) => (
                    <div
                      key={key}
                      className="py-2.5 flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-4"
                    >
                      <dt className="w-[140px] shrink-0 text-[12.5px] text-quiet">
                        {KNOWLEDGE_ATTRIBUTE_LABELS[key] ?? key}
                      </dt>
                      <dd className="m-0 flex-1 min-w-0 text-[13.5px] text-normal break-words">
                        {renderAttributeValue(value, onOpenEntityKey)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-2">
                  <h3 className="m-0 text-[13px] font-semibold text-normal">
                    연결된 대상 ({entity.outgoingRelations.length})
                  </h3>
                  {entity.outgoingRelations.length === 0 ? (
                    <p className="m-0 text-[12.5px] text-quiet">연결된 대상이 없어요.</p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {entity.outgoingRelations.map((rel) => (
                        <button
                          key={`${rel.toEntityKey}:${rel.sourceField}`}
                          type="button"
                          className="w-full px-3 py-2 rounded-field bg-surface-lowered hover:bg-surface-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                          onClick={() => onOpenEntityKey(rel.toEntityKey)}
                        >
                          <span className="cowork-mono text-[12.5px] text-normal truncate">
                            {rel.toEntityKey}
                          </span>
                          <span className="text-[11px] text-quiet shrink-0">{rel.relationType}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <h3 className="m-0 text-[13px] font-semibold text-normal">
                    이 항목을 참조 중 ({entity.incomingRelations.length})
                  </h3>
                  {entity.incomingRelations.length === 0 ? (
                    <p className="m-0 text-[12.5px] text-quiet">참조하는 항목이 없어요.</p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {entity.incomingRelations.map((rel) => (
                        <button
                          key={`${rel.fromEntityKey}:${rel.sourceField}`}
                          type="button"
                          className="w-full px-3 py-2 rounded-field bg-surface-lowered hover:bg-surface-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                          onClick={() => onOpenEntityKey(rel.fromEntityKey)}
                        >
                          <span className="cowork-mono text-[12.5px] text-normal truncate">
                            {rel.fromEntityKey}
                          </span>
                          <span className="text-[11px] text-quiet shrink-0">{rel.relationType}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
          ) : revisionsQuery.isLoading ? (
            <div className="py-12 flex justify-center">
              <Spinner size="s" label="변경 이력을 불러오는 중" />
            </div>
          ) : (revisionsQuery.data?.length ?? 0) === 0 ? (
            <p className="m-0 py-8 text-center text-[13.5px] text-quiet">기록된 변경 이력이 없어요.</p>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--hkui-sys-color-surface-border)]">
              {(revisionsQuery.data ?? []).map((rev) => {
                const isLatest = rev.revisionNo === entity.currentRevisionNo;
                return (
                  <div key={rev.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="cowork-mono text-[12px] font-semibold text-normal">
                          #{rev.revisionNo}
                        </span>
                        <Badge color="neutral" variant="filled" size="xs">
                          {KNOWLEDGE_CHANGE_TYPE_LABELS[rev.changeType] ?? rev.changeType}
                        </Badge>
                        <Badge
                          color={rev.statusSnapshot === "verified" ? "success" : "warning"}
                          variant="filled"
                          size="xs"
                        >
                          {KNOWLEDGE_STATUS_LABELS[rev.statusSnapshot]}
                        </Badge>
                        <span
                          className="text-[11.5px] text-quiet"
                          title={formatFullDateTime(rev.createdAt)}
                        >
                          {formatRelativeDate(rev.createdAt)}
                        </span>
                      </div>
                      {rev.diffSummary ? (
                        <p className="m-0 mt-1 text-[13px] text-normal">{rev.diffSummary}</p>
                      ) : null}
                      {rev.reason ? (
                        <p className="m-0 mt-0.5 text-[12px] text-quiet">사유: {rev.reason}</p>
                      ) : null}
                    </div>
                    {canWrite && !isLatest ? (
                      <Button
                        type="button"
                        variant="outlined"
                        size="xs"
                        disabled={busy}
                        onClick={() => onRollback(entity.entityKey, rev.revisionNo)}
                      >
                        롤백
                      </Button>
                    ) : isLatest ? (
                      <span className="text-[11.5px] text-quiet shrink-0">현재 버전</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {entity ? (
          <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3.5 border-t border-surface bg-surface shrink-0">
            <div className="flex items-center gap-1.5">
              {canWrite ? (
                <>
                  <Button
                    type="button"
                    variant="plain"
                    size="s"
                    disabled={busy}
                    start={
                      <Icon
                        name="star"
                        variant={entity.pinned ? "duotone" : "linear"}
                        size={14}
                      />
                    }
                    onClick={() => onTogglePin(entity)}
                  >
                    {entity.pinned ? "핵심 해제" : "핵심 지정"}
                  </Button>
                  <Button
                    type="button"
                    variant="plain"
                    size="s"
                    disabled={busy}
                    start={<Icon name="calendar" size={14} />}
                    onClick={() => onSupersede(entity)}
                  >
                    교체
                  </Button>
                  <Button
                    type="button"
                    variant="plain"
                    size="s"
                    disabled={busy}
                    className="text-danger"
                    start={<Icon name="trash" size={14} />}
                    onClick={() => onRequestDelete(entity)}
                  >
                    삭제
                  </Button>
                </>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              {canWrite && entity.status !== "verified" ? (
                <Button
                  type="button"
                  variant="filled"
                  color="success"
                  size="s"
                  disabled={busy}
                  onClick={() => onApprove(entity.entityKey)}
                >
                  승인
                </Button>
              ) : null}
              {canPropose || canWrite ? (
                <Button
                  type="button"
                  variant="filled"
                  color="brand"
                  size="s"
                  disabled={busy}
                  onClick={() => onEdit(entity)}
                >
                  {canWrite ? "수정" : "수정 제안"}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </ResponsiveFormDialog>
  );
}

const KEY_RE = /^(?:infra|secret|product|policy|role|glossary|hr)\.[a-z0-9.-]+$/;

function renderAttributeValue(value: unknown, onOpenEntityKey: (key: string) => void) {
  if (value === null || value === undefined || value === "") {
    return <span className="text-quiet">-</span>;
  }
  if (typeof value === "boolean") {
    return <span>{value ? "예" : "아니오"}</span>;
  }
  if (typeof value === "string") {
    if (KEY_RE.test(value)) {
      return (
        <Button
          type="button"
          variant="plain"
          size="xs"
          className="bg-surface-lowered cowork-mono text-normal"
          onClick={() => onOpenEntityKey(value)}
        >
          {value}
        </Button>
      );
    }
    return <span className="whitespace-pre-wrap">{value}</span>;
  }
  if (typeof value === "number") {
    return <span className="cowork-mono tabular-nums">{value}</span>;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-quiet">(비어 있음)</span>;
    if (value.every((v) => typeof v === "string" || typeof v === "number")) {
      return (
        <div className="flex flex-wrap gap-1.5">
          {value.map((item, idx) => {
            const text = String(item);
            if (KEY_RE.test(text)) {
              return (
                <Button
                  key={`${text}-${idx}`}
                  type="button"
                  variant="plain"
                  size="xs"
                  className="bg-surface-lowered cowork-mono text-normal"
                  onClick={() => onOpenEntityKey(text)}
                >
                  {text}
                </Button>
              );
            }
            return (
              <Badge key={`${text}-${idx}`} color="neutral" variant="filled" size="xs">
                {text}
              </Badge>
            );
          })}
        </div>
      );
    }
  }
  return (
    <pre className="m-0 p-2.5 rounded-field bg-surface-lowered text-[12px] cowork-mono overflow-x-auto">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

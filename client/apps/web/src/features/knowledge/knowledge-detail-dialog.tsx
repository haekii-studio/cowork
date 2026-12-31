import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Spinner,
  Table,
  Tabs,
  TabsList,
  TabsTab,
} from "@haekii-studio/ui-react";
import { coworkApi } from "@/shared/api/cowork-api";
import type { KnowledgeSchemaView, OntologyEntityDetail } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import {
  KnowledgeActorInline,
  KnowledgeChannelBadge,
  KnowledgeProvenanceMeta,
} from "./knowledge-provenance";
import {
  buildEntityKeyRegex,
  formatValidityRange,
  KNOWLEDGE_ASSET_TYPE_LABELS,
  KNOWLEDGE_ATTRIBUTE_LABELS,
  KNOWLEDGE_CHANGE_TYPE_LABELS,
  KNOWLEDGE_STATUS_LABELS,
  knowledgeQueryKeys,
  resolveEntityTypeLabel,
  resolveRelationLabel,
} from "./knowledge-queries";

type DetailSection = "info" | "impact" | "history";

interface KnowledgeDetailDialogProps {
  entityKey: string | null;
  schema?: KnowledgeSchemaView;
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
  schema,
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
  const [section, setSection] = useState<DetailSection>("info");

  const detailQuery = useQuery({
    queryKey: knowledgeQueryKeys.detail(entityKey ?? ""),
    queryFn: () => coworkApi.ontology.get(entityKey!),
    enabled: Boolean(entityKey),
  });

  const impactQuery = useQuery({
    queryKey: knowledgeQueryKeys.impact(entityKey ?? ""),
    queryFn: () => coworkApi.ontology.impact(entityKey!),
    enabled: Boolean(entityKey) && section === "impact",
  });

  const revisionsQuery = useQuery({
    queryKey: knowledgeQueryKeys.revisions(entityKey ?? ""),
    queryFn: () => coworkApi.ontology.revisions(entityKey!),
    enabled: Boolean(entityKey) && section === "history",
  });

  const entityKeyRegex = useMemo(() => buildEntityKeyRegex(schema), [schema]);

  const entity = detailQuery.data ?? null;
  const domainLabel = entity ? resolveEntityTypeLabel(schema, entity.domainGroup) : "";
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
                  <KnowledgeChannelBadge channel={entity.sourceChannel} />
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
            size="m"
            aria-label="닫기"
            className="rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </Button>
        </div>

        <div className="px-6 border-b border-surface shrink-0">
          <Tabs
            value={section}
            onValueChange={(value) => setSection(value as DetailSection)}
            variant="plain"
            size="s"
            aria-label="지식 항목 상세 탭"
          >
            <TabsList className="gap-2">
              {(
                [
                  { id: "info", label: "정보", icon: "document" },
                  { id: "impact", label: "영향도", icon: "layers" },
                  { id: "history", label: "이력", icon: "clock" },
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
          ) : section === "info" ? (
            <div className="flex flex-col gap-6 min-w-0">
              {entity.summary ? (
                <p className="m-0 text-[14px] leading-[1.6] text-normal break-keep">
                  {entity.summary}
                </p>
              ) : null}

              {/* 작성자 · 최종 수정자 · 입력 경로 */}
              <section className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-field bg-surface-lowered">
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="text-[11.5px] text-quiet">작성자</span>
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <KnowledgeActorInline actor={entity.createdBy} avatarSize={20} />
                    <span
                      className="text-[11.5px] text-quiet shrink-0 tabular-nums"
                      title={formatFullDateTime(entity.createdAt)}
                    >
                      {formatRelativeDate(entity.createdAt)}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="text-[11.5px] text-quiet">최종 수정자 · 경로</span>
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <KnowledgeProvenanceMeta
                      actor={entity.updatedBy ?? entity.createdBy}
                      sourceChannel={entity.sourceChannel}
                      avatarSize={20}
                    />
                    <span
                      className="text-[11.5px] text-quiet shrink-0 tabular-nums"
                      title={formatFullDateTime(entity.updatedAt)}
                    >
                      {formatRelativeDate(entity.updatedAt)}
                    </span>
                  </div>
                </div>
              </section>

              <section className="flex flex-col gap-2 min-w-0">
                <h3 className="m-0 text-[13px] font-semibold text-normal">상세 속성</h3>
                <dl className="m-0 divide-y divide-[var(--hkui-sys-color-surface-border)] border-t border-b border-surface">
                  {Object.entries(entity.attributes).map(([key, value]) => (
                    <div
                      key={key}
                      className="py-2.5 flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-4 min-w-0"
                    >
                      <dt className="w-[140px] shrink-0 text-[12.5px] text-quiet">
                        {KNOWLEDGE_ATTRIBUTE_LABELS[key] ?? key}
                      </dt>
                      <dd className="m-0 flex-1 min-w-0 text-[13.5px] text-normal break-words">
                        {renderAttributeValue(value, entityKeyRegex, schema, onOpenEntityKey)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
                <div className="flex flex-col gap-2 min-w-0">
                  <h3 className="m-0 text-[13px] font-semibold text-normal">
                    연결된 대상 ({entity.outgoingRelations.length})
                  </h3>
                  {entity.outgoingRelations.length === 0 ? (
                    <p className="m-0 text-[12.5px] text-quiet">연결된 대상이 없어요.</p>
                  ) : (
                    <div className="flex flex-col gap-1.5 min-w-0">
                      {entity.outgoingRelations.map((rel) => {
                        const relLabel = resolveRelationLabel(
                          schema,
                          rel.relationType,
                          rel.relationLabel,
                        );
                        return (
                          <Button
                            key={`${rel.toEntityKey}:${rel.relationType}:${rel.sourceField}`}
                            type="button"
                            variant="plain"
                            size="s"
                            className="w-full justify-between px-3 py-2 h-auto rounded-field bg-surface-lowered hover:bg-surface-hover text-left min-w-0"
                            onClick={() => onOpenEntityKey(rel.toEntityKey)}
                          >
                            <span className="cowork-mono text-[12.5px] text-normal truncate min-w-0">
                              {rel.toEntityKey}
                            </span>
                            <Badge color="brand" variant="filled" size="xs" className="shrink-0">
                              {relLabel}
                            </Badge>
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2 min-w-0">
                  <h3 className="m-0 text-[13px] font-semibold text-normal">
                    이 항목을 참조 중 ({entity.incomingRelations.length})
                  </h3>
                  {entity.incomingRelations.length === 0 ? (
                    <p className="m-0 text-[12.5px] text-quiet">참조하는 항목이 없어요.</p>
                  ) : (
                    <div className="flex flex-col gap-1.5 min-w-0">
                      {entity.incomingRelations.map((rel) => {
                        const relLabel = resolveRelationLabel(
                          schema,
                          rel.relationType,
                          rel.relationLabel,
                        );
                        return (
                          <Button
                            key={`${rel.fromEntityKey}:${rel.relationType}:${rel.sourceField}`}
                            type="button"
                            variant="plain"
                            size="s"
                            className="w-full justify-between px-3 py-2 h-auto rounded-field bg-surface-lowered hover:bg-surface-hover text-left min-w-0"
                            onClick={() => onOpenEntityKey(rel.fromEntityKey)}
                          >
                            <span className="cowork-mono text-[12.5px] text-normal truncate min-w-0">
                              {rel.fromEntityKey}
                            </span>
                            <Badge color="neutral" variant="outlined" size="xs" className="shrink-0">
                              {relLabel}
                            </Badge>
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            </div>
          ) : section === "impact" ? (
            impactQuery.isLoading ? (
              <div className="py-12 flex justify-center">
                <Spinner size="s" label="영향도 분석 중" />
              </div>
            ) : !impactQuery.data ? (
              <CoworkEmptyState
                size="s"
                kind="error"
                title="영향도를 불러오지 못했어요"
                description="잠시 후 다시 시도해 주세요."
              />
            ) : (
              <div className="flex flex-col gap-5 min-w-0">
                <Callout color="brand" size="s">
                  <p className="m-0 text-[13px]">
                    직접 영향 (D1) <strong>{impactQuery.data.directEntities.length}</strong>건 ·
                    간접 영향 (D2) <strong>{impactQuery.data.transitiveEntities.length}</strong>건 ·
                    레이어 2 플러그인 역참조 <strong>{impactQuery.data.impactedAssets.length}</strong>건
                  </p>
                </Callout>

                <section className="flex flex-col gap-2 min-w-0">
                  <h3 className="m-0 text-[13px] font-semibold text-normal">
                    영향받는 레이어 1 지식 항목
                  </h3>
                  {impactQuery.data.directEntities.length === 0 &&
                  impactQuery.data.transitiveEntities.length === 0 ? (
                    <p className="m-0 text-[12.5px] text-quiet">
                      연쇄 영향을 받는 다른 지식 항목이 없어요.
                    </p>
                  ) : (
                    <Table
                      size="s"
                      data-layout="fixed"
                      aria-label="영향받는 지식 항목 목록"
                    >
                      <thead>
                        <tr>
                          <th className="w-[56px]">깊이</th>
                          <th>항목</th>
                          <th className="w-[120px]">관계 이유</th>
                          <th className="w-[30%] hidden sm:table-cell">경로</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          ...impactQuery.data.directEntities,
                          ...impactQuery.data.transitiveEntities,
                        ].map((node) => {
                          const relLabel = resolveRelationLabel(
                            schema,
                            node.viaRelationType,
                            node.relationLabel,
                          );
                          return (
                            <tr key={`${node.entityKey}:${node.depth}`}>
                              <td className="whitespace-nowrap">
                                <Badge
                                  color={node.depth === 1 ? "warning" : "neutral"}
                                  variant="filled"
                                  size="xs"
                                >
                                  D{node.depth}
                                </Badge>
                              </td>
                              <td className="min-w-0">
                                <Button
                                  type="button"
                                  variant="plain"
                                  size="xs"
                                  className="max-w-full justify-start !px-0 !h-auto text-left hover:underline min-w-0"
                                  onClick={() => onOpenEntityKey(node.entityKey)}
                                >
                                  <span className="truncate cowork-mono text-[12.5px] text-normal">
                                    {node.title} ({node.entityKey})
                                  </span>
                                </Button>
                              </td>
                              <td className="whitespace-nowrap">
                                <Badge color="brand" variant="outlined" size="xs">
                                  {relLabel}
                                </Badge>
                              </td>
                              <td className="hidden sm:table-cell min-w-0">
                                <span
                                  className="cowork-mono text-[11.5px] text-quiet truncate block"
                                  title={node.path.join(" → ")}
                                >
                                  {node.path.join(" → ")}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </Table>
                  )}
                </section>

                <section className="flex flex-col gap-2 min-w-0">
                  <h3 className="m-0 text-[13px] font-semibold text-normal">
                    영향받는 레이어 2 플러그인 역참조
                  </h3>
                  {impactQuery.data.impactedAssets.length === 0 ? (
                    <p className="m-0 text-[12.5px] text-quiet">
                      이 항목을 참조하는 레이어 2 플러그인이 없어요.
                    </p>
                  ) : (
                    <Table
                      size="s"
                      data-layout="fixed"
                      aria-label="영향받는 레이어 2 플러그인 목록"
                    >
                      <thead>
                        <tr>
                          <th className="w-[82px]">구분</th>
                          <th>플러그인</th>
                          <th className="w-[34%] hidden sm:table-cell">참조 경로</th>
                        </tr>
                      </thead>
                      <tbody>
                        {impactQuery.data.impactedAssets.map((asset) => (
                          <tr key={`${asset.canonicalKey}-${asset.viaEntityKey}`}>
                            <td className="whitespace-nowrap">
                              <Badge color="neutral" variant="filled" size="xs">
                                {KNOWLEDGE_ASSET_TYPE_LABELS[asset.assetType] ?? asset.assetType}
                              </Badge>
                            </td>
                            <td className="min-w-0">
                              <div className="text-[12.5px] font-medium text-normal truncate">
                                {asset.title}
                              </div>
                              <div className="cowork-mono text-[11px] text-quiet truncate">
                                {asset.canonicalKey}
                              </div>
                            </td>
                            <td className="hidden sm:table-cell min-w-0">
                              <span
                                className="cowork-mono text-[11.5px] text-quiet truncate block"
                                title={`${asset.viaEntityKey} (${asset.refField})`}
                              >
                                {asset.viaEntityKey} ({asset.refField})
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </section>
              </div>
            )
          ) : revisionsQuery.isLoading ? (
            <div className="py-12 flex justify-center">
              <Spinner size="s" label="변경 이력을 불러오는 중" />
            </div>
          ) : (revisionsQuery.data?.length ?? 0) === 0 ? (
            <p className="m-0 py-8 text-center text-[13.5px] text-quiet">
              기록된 변경 이력이 없어요.
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--hkui-sys-color-surface-border)]">
              {(revisionsQuery.data ?? []).map((rev) => {
                const isLatest = rev.revisionNo === entity.currentRevisionNo;
                return (
                  <div key={rev.id} className="py-3 flex items-start justify-between gap-3 min-w-0">
                    <div className="min-w-0 flex-1 flex flex-col gap-1.5">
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
                          className="text-[11.5px] text-quiet tabular-nums"
                          title={formatFullDateTime(rev.createdAt)}
                        >
                          {formatRelativeDate(rev.createdAt)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <KnowledgeProvenanceMeta
                          actor={rev.actor}
                          sourceChannel={rev.sourceChannel}
                          avatarSize={18}
                        />
                        {rev.approver ? (
                          <span className="inline-flex items-center gap-1.5 text-[11.5px] text-quiet">
                            <span>승인:</span>
                            <KnowledgeActorInline actor={rev.approver} avatarSize={16} />
                          </span>
                        ) : null}
                      </div>
                      {rev.diffSummary ? (
                        <p className="m-0 text-[13px] text-normal break-words">{rev.diffSummary}</p>
                      ) : null}
                      {rev.reason ? (
                        <p className="m-0 text-[12px] text-quiet break-words">사유: {rev.reason}</p>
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
                    무중단 교체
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
                  {canWrite ? "수정" : "변경 제안"}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </ResponsiveFormDialog>
  );
}

function renderAttributeValue(
  value: unknown,
  entityKeyRegex: RegExp,
  schema: KnowledgeSchemaView | undefined,
  onOpenEntityKey: (key: string) => void,
) {
  if (value === null || value === undefined || value === "") {
    return <span className="text-quiet">-</span>;
  }
  if (typeof value === "boolean") {
    return <span>{value ? "예" : "아니오"}</span>;
  }
  if (typeof value === "string") {
    if (entityKeyRegex.test(value)) {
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
            if (entityKeyRegex.test(text)) {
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
    // 명시적 의미 관계 배열 렌더링
    if (
      value.every(
        (v) =>
          Boolean(v) &&
          typeof v === "object" &&
          "relationType" in (v as Record<string, unknown>) &&
          "toEntityKey" in (v as Record<string, unknown>),
      )
    ) {
      return (
        <div className="flex flex-wrap gap-1.5">
          {value.map((item, idx) => {
            const entry = item as { relationType: string; toEntityKey: string };
            return (
              <Button
                key={`${entry.relationType}:${entry.toEntityKey}:${idx}`}
                type="button"
                variant="plain"
                size="xs"
                className="bg-surface-lowered cowork-mono text-normal gap-1.5"
                onClick={() => onOpenEntityKey(entry.toEntityKey)}
              >
                <span className="font-sans text-quiet">
                  {resolveRelationLabel(schema, entry.relationType)}
                </span>
                <span>{entry.toEntityKey}</span>
              </Button>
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

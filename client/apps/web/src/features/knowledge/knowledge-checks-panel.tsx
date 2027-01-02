import { useMemo, useState } from "react";
import { Badge, Button, Card, Spinner } from "@haekii-studio/ui-react";
import type {
  KnowledgeReviewCandidate,
  KnowledgeReviewReport,
  KnowledgeSchemaView,
  KnowledgeViolationKind,
} from "@/shared/api/types";
import { FellowEmptyState } from "@/shared/ui/fellow-empty-state";
import { Icon } from "@/shared/ui/icon";
import { KNOWLEDGE_VIOLATION_LABELS } from "./knowledge-queries";

type CheckFilter = "all" | "violations" | "conflicts" | "expiring" | "duplicates";

interface KnowledgeChecksPanelProps {
  report?: KnowledgeReviewReport;
  loading: boolean;
  schema?: KnowledgeSchemaView;
  canEdit: boolean;
  onOpenEntityKey: (entityKey: string) => void;
  onEditEntityKey: (entityKey: string) => void;
}

export function KnowledgeChecksPanel({
  report,
  loading,
  canEdit,
  onOpenEntityKey,
  onEditEntityKey,
}: KnowledgeChecksPanelProps) {
  const [filter, setFilter] = useState<CheckFilter>("all");

  const violations = useMemo(() => report?.constraintViolations ?? [], [report]);
  const conflicts = useMemo(() => report?.conflicts ?? [], [report]);
  const expiringSoon = useMemo(() => report?.expiringSoon ?? [], [report]);
  const duplicates = useMemo(() => report?.duplicates ?? [], [report]);

  if (loading) {
    return (
      <div className="py-16 flex justify-center">
        <Spinner size="s" label="점검 결과 불러오는 중" />
      </div>
    );
  }

  const totalCount =
    violations.length + conflicts.length + expiringSoon.length + duplicates.length;

  if (totalCount === 0) {
    return (
      <FellowEmptyState
        stage
        kind="all-done"
        title="발견된 점검 이슈가 없어요"
        description="필수 관계·필드 누락, 미연결 보안 키, 중복, 상충, 만료 임박 항목이 모두 깔끔해요."
      />
    );
  }

  const filterChips: ReadonlyArray<{ id: CheckFilter; label: string; count: number }> = [
    { id: "all", label: "전체", count: totalCount },
    { id: "violations", label: "규칙 위반", count: violations.length },
    { id: "conflicts", label: "상충", count: conflicts.length },
    { id: "expiring", label: "만료 임박", count: expiringSoon.length },
    { id: "duplicates", label: "중복 의심", count: duplicates.length },
  ];

  const showViolations = (filter === "all" || filter === "violations") && violations.length > 0;
  const showConflicts = (filter === "all" || filter === "conflicts") && conflicts.length > 0;
  const showExpiring = (filter === "all" || filter === "expiring") && expiringSoon.length > 0;
  const showDuplicates = (filter === "all" || filter === "duplicates") && duplicates.length > 0;

  return (
    <div className="flex flex-col gap-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="fellow-pill-filter-rail">
          {filterChips.map((chip) => {
            const active = filter === chip.id;
            return (
              <Button
                key={chip.id}
                type="button"
                variant={active ? "filled" : "plain"}
                color={active ? "brand" : "neutral"}
                size="s"
                className={`rounded-full whitespace-nowrap shrink-0 ${
                  active ? "" : "bg-surface-lowered text-quiet hover:text-normal"
                }`}
                onClick={() => setFilter(chip.id)}
              >
                <span>{chip.label}</span>
                <span className="ml-1 tabular-nums opacity-80">{chip.count}</span>
              </Button>
            );
          })}
        </div>
        {report?.expiringWithinDays ? (
          <span className="text-[12px] text-quiet shrink-0">
            기준일 {report.asOf.slice(0, 10)} · 만료 {report.expiringWithinDays}일 이내 포함
          </span>
        ) : null}
      </div>

      {showViolations ? (
        <CandidateSection
          title={`규칙 위반 (${violations.length})`}
          icon="shield"
          iconClassName="text-danger"
          items={violations}
          canEdit={canEdit}
          onOpenEntityKey={onOpenEntityKey}
          onEditEntityKey={onEditEntityKey}
        />
      ) : null}

      {showConflicts ? (
        <CandidateSection
          title={`상충 항목 (${conflicts.length})`}
          icon="warning"
          items={conflicts}
          canEdit={canEdit}
          onOpenEntityKey={onOpenEntityKey}
          onEditEntityKey={onEditEntityKey}
        />
      ) : null}

      {showExpiring ? (
        <CandidateSection
          title={`만료 임박 (${expiringSoon.length})`}
          icon="clock"
          items={expiringSoon}
          canEdit={canEdit}
          onOpenEntityKey={onOpenEntityKey}
          onEditEntityKey={onEditEntityKey}
        />
      ) : null}

      {showDuplicates ? (
        <CandidateSection
          title={`중복 의심 (${duplicates.length})`}
          icon="copy"
          items={duplicates}
          canEdit={canEdit}
          onOpenEntityKey={onOpenEntityKey}
          onEditEntityKey={onEditEntityKey}
        />
      ) : null}
    </div>
  );
}

function resolveCandidateLabel(kind: KnowledgeReviewCandidate["kind"]): string {
  if (kind in KNOWLEDGE_VIOLATION_LABELS) {
    return KNOWLEDGE_VIOLATION_LABELS[kind as KnowledgeViolationKind];
  }
  switch (kind) {
    case "conflict":
      return "상충";
    case "expiring_soon":
      return "만료 임박";
    case "duplicate":
    default:
      return "중복 의심";
  }
}

function resolveCandidateColor(cand: KnowledgeReviewCandidate): "danger" | "warning" | "info" {
  if (
    cand.kind === "missing_required_relation" ||
    cand.kind === "missing_required_field" ||
    cand.kind === "orphan_secret"
  ) {
    return cand.severity === "warning" ? "danger" : "warning";
  }
  return cand.severity === "warning" ? "warning" : "info";
}

function CandidateSection({
  title,
  icon,
  iconClassName = "text-quiet",
  items,
  canEdit,
  onOpenEntityKey,
  onEditEntityKey,
}: {
  title: string;
  icon: "shield" | "warning" | "clock" | "copy";
  iconClassName?: string;
  items: KnowledgeReviewCandidate[];
  canEdit: boolean;
  onOpenEntityKey: (key: string) => void;
  onEditEntityKey: (key: string) => void;
}) {
  return (
    <section className="flex flex-col gap-2.5 min-w-0">
      <div className="flex items-center gap-2">
        <Icon name={icon} variant="duotone" size={15} className={`${iconClassName} shrink-0`} />
        <h2 className="m-0 text-[14px] font-semibold text-normal">{title}</h2>
      </div>
      <div className="flex flex-col gap-2 min-w-0">
        {items.map((cand, idx) => (
          <Card
            key={`${cand.kind}:${cand.entityKeys.join(",")}:${idx}`}
            variant="outlined"
            size="s"
            className="min-w-0"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
              <div className="min-w-0 flex-1 flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge color={resolveCandidateColor(cand)} variant="filled" size="xs">
                    {resolveCandidateLabel(cand.kind)}
                  </Badge>
                  <span className="text-[13px] font-medium text-normal truncate">{cand.title}</span>
                  {cand.validTo ? (
                    <span className="text-[11.5px] text-quiet tabular-nums">
                      만료: {cand.validTo.slice(0, 10)}
                    </span>
                  ) : null}
                </div>
                <p className="m-0 text-[12.5px] text-quiet break-words">{cand.summary}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {cand.entityKeys.map((key) => (
                  <Button
                    key={key}
                    type="button"
                    variant="outlined"
                    size="xs"
                    className="fellow-mono"
                    onClick={() => onOpenEntityKey(key)}
                  >
                    {key}
                  </Button>
                ))}
                {canEdit && cand.entityKeys[0] ? (
                  <Button
                    type="button"
                    variant="filled"
                    color="brand"
                    size="xs"
                    onClick={() => {
                      const firstKey = cand.entityKeys[0];
                      if (firstKey) onEditEntityKey(firstKey);
                    }}
                  >
                    조치하기
                  </Button>
                ) : null}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}

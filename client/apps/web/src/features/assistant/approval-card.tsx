import { Badge, Button } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import type { AssistantApprovalView } from "@/shared/api/types";

interface ApprovalCardProps {
  approval: AssistantApprovalView;
  busy?: boolean;
  onDecide: (approvalId: string, decision: "approve" | "reject") => void;
}

const STATUS_META: Record<
  AssistantApprovalView["status"],
  { label: string; color: "warning" | "success" | "neutral" | "danger" }
> = {
  pending: { label: "검토 대기", color: "warning" },
  executed: { label: "실행 완료", color: "success" },
  rejected: { label: "거절됨", color: "neutral" },
  failed: { label: "실행 실패", color: "danger" },
};

function formatArgValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

export function ApprovalCard({ approval, busy = false, onDecide }: ApprovalCardProps) {
  const meta = STATUS_META[approval.status];
  const entries = Object.entries(approval.toolArgs ?? {});

  return (
    <div className="cowork-approval-card" data-status={approval.status}>
      <div className="cowork-approval-head">
        <div className="cowork-approval-title-group">
          <Icon name="shield" variant="duotone" size={15} />
          <strong className="cowork-approval-title">{approval.title}</strong>
          <span className="cowork-mono cowork-muted">{approval.toolName}</span>
        </div>
        <Badge color={meta.color} variant="filled" size="xs" shape="pill">
          {meta.label}
        </Badge>
      </div>

      {approval.summary ? <p className="cowork-approval-summary">{approval.summary}</p> : null}

      {entries.length > 0 ? (
        <dl className="cowork-approval-kv">
          {entries.slice(0, 6).map(([key, val]) => (
            <div key={key} className="cowork-approval-kv-item">
              <dt>{key}</dt>
              <dd>{formatArgValue(val)}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <div className="cowork-approval-foot">
        {approval.status === "pending" ? (
          <>
            <div className="cowork-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
              <Button
                variant="accent"
                color="brand"
                size="xs"
                disabled={busy}
                start={<Icon name="check" size={13} />}
                onClick={() => onDecide(approval.id, "approve")}
              >
                승인 및 실행
              </Button>
              <Button
                variant="outlined"
                color="neutral"
                size="xs"
                disabled={busy}
                onClick={() => onDecide(approval.id, "reject")}
              >
                거절
              </Button>
            </div>
            <details className="cowork-approval-raw">
              <summary>원본 JSON</summary>
              <pre className="cowork-code">{JSON.stringify(approval.toolArgs, null, 2)}</pre>
            </details>
          </>
        ) : (
          <span className="cowork-muted">
            {approval.resultSummary ??
              (approval.status === "rejected" ? "사용자가 실행을 거절했습니다." : "처리됨")}
          </span>
        )}
      </div>
    </div>
  );
}

import { Badge, Button, Card } from "@haekii-studio/ui-react";
import { Icon } from "@haekii-studio/ui-react/icons";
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
  pending: { label: "승인 대기", color: "warning" },
  executed: { label: "실행 완료", color: "success" },
  rejected: { label: "거절됨", color: "neutral" },
  failed: { label: "실행 실패", color: "danger" },
};

export function ApprovalCard({ approval, busy = false, onDecide }: ApprovalCardProps) {
  const meta = STATUS_META[approval.status];

  return (
    <Card
      variant="outlined"
      size="s"
      header={
        <div className="den-row-between">
          <div className="den-row">
            <Icon name="shield" variant="duotone" size={16} />
            <strong>{approval.title}</strong>
          </div>
          <Badge color={meta.color} variant="filled-outlined" size="xs">
            {meta.label}
          </Badge>
        </div>
      }
      footer={
        approval.status === "pending" ? (
          <div className="den-row-between">
            <span className="den-muted den-mono">{approval.toolName}</span>
            <div className="den-row">
              <Button
                variant="outlined"
                color="neutral"
                size="xs"
                disabled={busy}
                onClick={() => onDecide(approval.id, "reject")}
              >
                거절
              </Button>
              <Button
                variant="accent"
                color="brand"
                size="xs"
                disabled={busy}
                start={<Icon name="check" size={14} />}
                onClick={() => onDecide(approval.id, "approve")}
              >
                승인 및 실행
              </Button>
            </div>
          </div>
        ) : approval.resultSummary ? (
          <span className="den-muted">{approval.resultSummary}</span>
        ) : undefined
      }
    >
      <div className="den-stack-xs">
        <p className="den-feed-body">{approval.summary}</p>
        <details className="den-tool-pill">
          <summary>
            <span>호출 파라미터 상세</span>
            <span className="den-mono den-muted">{approval.toolName}</span>
          </summary>
          <pre className="den-code" style={{ marginTop: "8px" }}>
            {JSON.stringify(approval.toolArgs, null, 2)}
          </pre>
        </details>
      </div>
    </Card>
  );
}

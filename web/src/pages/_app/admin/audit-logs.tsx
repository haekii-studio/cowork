import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Select,
  Spinner,
  Table,
  TextField,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type { McpAuditStatus, McpGuardMode } from "@/shared/api/types";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";

export const Route = createFileRoute("/_app/admin/audit-logs")({
  component: AdminAuditLogsPage,
});

const AUDIT_STATUS_LABELS: Record<McpAuditStatus, string> = {
  ok: "정상",
  denied: "차단됨",
  error: "오류",
};

const GUARD_MODE_LABELS: Record<McpGuardMode, string> = {
  project_query: "프로젝트 쿼리",
  marker_verified: "마커 검증",
  initialize_open: "초기화",
  rejected: "거부됨",
};

function statusColor(status: McpAuditStatus): "success" | "danger" | "warning" {
  if (status === "ok") return "success";
  if (status === "denied") return "danger";
  return "warning";
}

function guardColor(mode: McpGuardMode): "success" | "brand" | "danger" | "neutral" {
  if (mode === "project_query") return "brand";
  if (mode === "marker_verified") return "success";
  if (mode === "rejected") return "danger";
  return "neutral";
}

function AdminAuditLogsPage() {
  const [projectFilter, setProjectFilter] = useState("");
  const [limit, setLimit] = useState("50");

  const params = {
    limit: Number.parseInt(limit, 10) || 50,
    project: projectFilter.trim() || undefined,
  };

  const logsQuery = useQuery({
    queryKey: denQueryKeys.mcpAuditLogs(params),
    queryFn: () => denApi.mcp.listAuditLogs(params),
  });

  const logs = logsQuery.data ?? [];

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/governance" },
        { label: "MCP 연동 로그" },
      ]}
      description="외부 개발 도구(Claude Code · Codex · Cursor)의 MCP 호출과 보안 차단 기록을 확인합니다."
      actions={
        <Button
          variant="outlined"
          size="s"
          start={<Icon name="refresh" size={14} />}
          loading={logsQuery.isFetching}
          onClick={() => void logsQuery.refetch()}
        >
          새로고침
        </Button>
      }
      tools={
        <>
          <TextField
            size="s"
            aria-label="프로젝트 필터"
            placeholder="프로젝트 이름으로 검색..."
            start={<Icon name="search" size={15} />}
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
          />
          <Select
            size="s"
            aria-label="조회 건수"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          >
            <option value="25">최근 25건</option>
            <option value="50">최근 50건</option>
            <option value="100">최근 100건</option>
            <option value="200">최근 200건</option>
          </Select>
        </>
      }
    >
      {logsQuery.isLoading ? (
        <Spinner label="감사 로그 불러오는 중" />
      ) : logs.length === 0 ? (
        <DenEmptyState
          kind={projectFilter.trim() ? "search" : "empty"}
          title="기록된 MCP 연동 로그가 없습니다"
          description="외부 개발 도구에서 MCP를 호출하면 이력이 자동으로 기록됩니다."
        />
      ) : (
        <div className="den-table-frame">
          <Table size="s" striped stickyHeader>
            <thead>
              <tr>
                <th scope="col">시각</th>
                <th scope="col">상태</th>
                <th scope="col">인증 방식</th>
                <th scope="col">프로젝트</th>
                <th scope="col">메서드 · 대상</th>
                <th scope="col" data-align="end">
                  응답 시간
                </th>
                <th scope="col">추적 ID</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="den-muted den-tabular">
                    {new Date(log.createdAt).toLocaleString("ko-KR")}
                  </td>
                  <td>
                    <Badge color={statusColor(log.status)} size="xs">
                      {AUDIT_STATUS_LABELS[log.status] ?? log.status}
                    </Badge>
                  </td>
                  <td>
                    <Badge color={guardColor(log.guardMode)} variant="outlined" size="xs">
                      {GUARD_MODE_LABELS[log.guardMode] ?? log.guardMode}
                    </Badge>
                  </td>
                  <td className="den-mono">{log.projectSlug ?? "-"}</td>
                  <td>
                    <span className="den-mono" style={{ fontWeight: 600 }}>
                      {log.method}
                    </span>
                    {log.targetName ? (
                      <div className="den-mono den-muted">{log.targetName}</div>
                    ) : null}
                  </td>
                  <td className="den-mono" data-align="end">
                    {log.latencyMs}ms
                  </td>
                  <td className="den-mono den-muted">{log.traceId.slice(0, 8)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </Page>
  );
}

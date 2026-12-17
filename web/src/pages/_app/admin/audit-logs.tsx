import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Card,
  Select,
  Spinner,
  Table,
  TextField,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type { McpAuditStatus, McpGuardMode } from "@/shared/api/types";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@haekii-studio/ui-react/icons";
import { Page } from "@/shared/ui/layout/page";

export const Route = createFileRoute("/_app/admin/audit-logs")({
  component: AdminAuditLogsPage,
});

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
        { label: "MCP 감사 로그" },
      ]}
      description="외부 개발자 에이전트의 /mcp 호출, 2중 격리 가드 통과 모드 및 차단 이력을 추적합니다."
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
            aria-label="프로젝트 슬러그 필터"
            placeholder="프로젝트 슬러그 필터..."
            start={<Icon name="search" size={15} />}
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            style={{ width: "220px" }}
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
          title="기록된 MCP 감사 로그가 없습니다"
          description="외부 에이전트가 /mcp 엔드포인트를 호출하면 이력이 자동으로 쌓입니다."
        />
      ) : (
        <Card variant="outlined" size="s">
          <Table size="s" striped stickyHeader>
            <thead>
              <tr>
                <th>시각</th>
                <th>상태</th>
                <th>격리 가드</th>
                <th>프로젝트</th>
                <th>메서드 · 대상</th>
                <th>응답 시간</th>
                <th>Trace ID</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="den-muted">{new Date(log.createdAt).toLocaleString("ko-KR")}</td>
                  <td>
                    <Badge color={statusColor(log.status)} size="xs">
                      {log.status}
                    </Badge>
                  </td>
                  <td>
                    <Badge color={guardColor(log.guardMode)} variant="outlined" size="xs">
                      {log.guardMode}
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
                  <td className="den-mono">{log.latencyMs}ms</td>
                  <td className="den-mono den-muted">{log.traceId.slice(0, 8)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </Page>
  );
}

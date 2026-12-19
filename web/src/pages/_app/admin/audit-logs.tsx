import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button, Spinner, Table } from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type { McpAuditStatus, McpGuardMode } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { StatusDotBadge, type TableIconTone } from "@/shared/ui/status-badge";
import { TableControlBar, TableFilterChip } from "@/shared/ui/table-controls";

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

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "전체" },
  { value: "ok", label: "정상" },
  { value: "denied", label: "차단됨" },
  { value: "error", label: "오류" },
] as const;

const LIMIT_OPTIONS = [
  { value: "25", label: "최근 25건" },
  { value: "50", label: "최근 50건" },
  { value: "100", label: "최근 100건" },
  { value: "200", label: "최근 200건" },
] as const;

type StatusFilter = (typeof STATUS_FILTER_OPTIONS)[number]["value"];
type LimitOption = (typeof LIMIT_OPTIONS)[number]["value"];

function statusTone(status: McpAuditStatus): TableIconTone {
  if (status === "ok") return "success";
  if (status === "denied") return "danger";
  return "warning";
}

function AdminAuditLogsPage() {
  const [queryText, setQueryText] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState<LimitOption>("50");

  const debouncedQuery = useDebouncedValue(queryText, 200);

  const params = {
    limit: Number.parseInt(limit, 10) || 50,
  };

  const logsQuery = useQuery({
    queryKey: denQueryKeys.mcpAuditLogs(params),
    queryFn: () => denApi.mcp.listAuditLogs(params),
    placeholderData: keepPreviousData,
  });

  const logs = useMemo(() => logsQuery.data ?? [], [logsQuery.data]);

  const filteredLogs = useMemo(() => {
    const keyword = debouncedQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (statusFilter !== "all" && log.status !== statusFilter) return false;
      if (!keyword) return true;
      return (
        (log.projectSlug ?? "").toLowerCase().includes(keyword) ||
        log.method.toLowerCase().includes(keyword) ||
        (log.targetName ?? "").toLowerCase().includes(keyword) ||
        log.traceId.toLowerCase().includes(keyword)
      );
    });
  }, [logs, debouncedQuery, statusFilter]);

  const hasActiveFilters = Boolean(queryText.trim() || statusFilter !== "all" || limit !== "50");
  const resetFilters = () => {
    setQueryText("");
    setStatusFilter("all");
    setLimit("50");
  };

  const countLabel =
    filteredLogs.length === logs.length
      ? `총 ${logs.length}건`
      : `${filteredLogs.length} / ${logs.length}건`;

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
    >
      <TableControlBar
        searchValue={queryText}
        onSearchChange={setQueryText}
        searchPlaceholder="프로젝트, 메서드, 대상 검색..."
        searchLabel="MCP 연동 로그 검색"
        filters={
          <>
            <TableFilterChip
              label="상태"
              icon="filter"
              value={statusFilter}
              defaultValue="all"
              options={STATUS_FILTER_OPTIONS}
              onChange={setStatusFilter}
            />
            <TableFilterChip
              label="범위"
              value={limit}
              defaultValue="50"
              options={LIMIT_OPTIONS}
              onChange={setLimit}
            />
          </>
        }
        hasActiveFilters={hasActiveFilters}
        onResetFilters={resetFilters}
        countLabel={logsQuery.isLoading ? undefined : countLabel}
      />

      {logsQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "48px 0" }}>
          <Spinner label="감사 로그 불러오는 중" />
        </div>
      ) : (
        <div
          className="den-table-canvas"
          data-fetching={logsQuery.isPlaceholderData ? "" : undefined}
        >
          <Table size="m">
            <thead>
              <tr>
                <th scope="col">호출 · 대상</th>
                <th scope="col">프로젝트 · 인증</th>
                <th scope="col">상태</th>
                <th scope="col" data-align="end">
                  응답
                </th>
                <th scope="col" data-align="end">
                  시각
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.length === 0 ? (
                <tr className="den-table-empty-row">
                  <td colSpan={5} className="den-table-empty-cell">
                    <DenEmptyState
                      size="s"
                      kind={hasActiveFilters ? "search" : "empty"}
                      title={
                        hasActiveFilters
                          ? "조건에 맞는 MCP 연동 로그가 없습니다"
                          : "기록된 MCP 연동 로그가 없습니다"
                      }
                      description={
                        hasActiveFilters
                          ? "검색어나 상태 필터를 조정해 다시 확인해 보세요."
                          : "외부 개발 도구에서 MCP를 호출하면 이력이 자동으로 기록됩니다."
                      }
                      actions={
                        hasActiveFilters ? (
                          <Button variant="filled" size="s" onClick={resetFilters}>
                            필터 초기화
                          </Button>
                        ) : undefined
                      }
                    />
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const tone = statusTone(log.status);
                  const iconName =
                    log.status === "denied"
                      ? "shield"
                      : log.status === "error"
                        ? "warning"
                        : "code";
                  return (
                    <tr key={log.id}>
                      <td>
                        <div className="den-table-entity">
                          <div
                            className="den-table-icon den-table-icon--compact"
                            data-tone={tone}
                            aria-hidden="true"
                          >
                            <Icon name={iconName} size={15} />
                          </div>
                          <div className="den-table-entity-text">
                            <div className="den-table-title den-mono">
                              {log.method}
                              {log.targetName ? ` · ${log.targetName}` : ""}
                            </div>
                            <div className="den-table-sub">
                              <span className="den-table-sub-code">
                                trace: {log.traceId.slice(0, 8)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="den-table-entity-text">
                          <div className="den-table-title den-mono">{log.projectSlug ?? "-"}</div>
                          <div className="den-table-sub">
                            {GUARD_MODE_LABELS[log.guardMode] ?? log.guardMode}
                          </div>
                        </div>
                      </td>
                      <td>
                        <StatusDotBadge color={tone}>
                          {AUDIT_STATUS_LABELS[log.status] ?? log.status}
                        </StatusDotBadge>
                      </td>
                      <td className="den-mono den-muted" data-align="end">
                        {log.latencyMs}ms
                      </td>
                      <td data-align="end">
                        <span
                          className="den-table-meta-rest"
                          title={formatFullDateTime(log.createdAt)}
                        >
                          {formatRelativeDate(log.createdAt)}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </Table>
        </div>
      )}
    </Page>
  );
}

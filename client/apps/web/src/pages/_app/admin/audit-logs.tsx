import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner, Table, Tabs, TabsList, TabsTab } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { McpAuditStatus, McpGuardMode } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";
import { StatusDotBadge, type TableIconTone } from "@/shared/ui/status-badge";
import { TableControlBar, TableFilterChip } from "@/shared/ui/table-controls";

export const Route = createFileRoute("/_app/admin/audit-logs")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.securityAuditLogs({ limit: 50 }),
        queryFn: () => coworkApi.securityAudit.list({ limit: 50 }),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.mcpAuditLogs({ limit: 50 }),
        queryFn: () => coworkApi.mcp.listAuditLogs({ limit: 50 }),
      }),
    ]),
  component: AdminAuditLogsPage,
});

const AUDIT_STATUS_LABELS: Record<McpAuditStatus, string> = {
  ok: "정상",
  denied: "차단됨",
  error: "오류",
};

const GUARD_MODE_LABELS: Record<McpGuardMode, string> = {
  project_query: "프로젝트 쿼리",
  marker_verified: "폴더 표식 검증",
  initialize_open: "초기화",
  pat_org_open: "조직 기본 허용",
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
  const [logTab, setLogTab] = useState<"security" | "mcp">("security");
  const [queryText, setQueryText] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState<LimitOption>("50");

  const debouncedQuery = useDebouncedValue(queryText, 200);
  const limitNum = Number.parseInt(limit, 10) || 50;

  const securityQuery = useQuery({
    queryKey: coworkQueryKeys.securityAuditLogs({ limit: limitNum }),
    queryFn: () => coworkApi.securityAudit.list({ limit: limitNum }),
    placeholderData: keepPreviousData,
  });

  const mcpQuery = useQuery({
    queryKey: coworkQueryKeys.mcpAuditLogs({ limit: limitNum }),
    queryFn: () => coworkApi.mcp.listAuditLogs({ limit: limitNum }),
    placeholderData: keepPreviousData,
  });

  const securityLogs = useMemo(() => securityQuery.data ?? [], [securityQuery.data]);
  const mcpLogs = useMemo(() => mcpQuery.data ?? [], [mcpQuery.data]);

  const filteredSecurityLogs = useMemo(() => {
    const keyword = debouncedQuery.trim().toLowerCase();
    if (!keyword) return securityLogs;
    return securityLogs.filter(
      (log) =>
        log.action.toLowerCase().includes(keyword) ||
        (log.appSlug ?? "").toLowerCase().includes(keyword) ||
        (log.actorDisplayName ?? "").toLowerCase().includes(keyword) ||
        (log.actorEmail ?? "").toLowerCase().includes(keyword) ||
        (log.targetId ?? "").toLowerCase().includes(keyword),
    );
  }, [securityLogs, debouncedQuery]);

  const filteredMcpLogs = useMemo(() => {
    const keyword = debouncedQuery.trim().toLowerCase();
    return mcpLogs.filter((log) => {
      if (statusFilter !== "all" && log.status !== statusFilter) return false;
      if (!keyword) return true;
      return (
        (log.projectSlug ?? "").toLowerCase().includes(keyword) ||
        log.method.toLowerCase().includes(keyword) ||
        (log.targetName ?? "").toLowerCase().includes(keyword) ||
        log.traceId.toLowerCase().includes(keyword)
      );
    });
  }, [mcpLogs, debouncedQuery, statusFilter]);

  const hasActiveFilters = Boolean(
    queryText.trim() || (logTab === "mcp" && statusFilter !== "all") || limit !== "50",
  );
  const resetFilters = () => {
    setQueryText("");
    setStatusFilter("all");
    setLimit("50");
  };

  const activeTotal = logTab === "security" ? securityLogs.length : mcpLogs.length;
  const activeFiltered =
    logTab === "security" ? filteredSecurityLogs.length : filteredMcpLogs.length;
  const countLabel =
    activeFiltered === activeTotal ? `총 ${activeTotal}건` : `${activeFiltered} / ${activeTotal}건`;

  const isFetching = logTab === "security" ? securityQuery.isFetching : mcpQuery.isFetching;

  return (
    <SettingsPageFrame
      title="감사 로그"
      backTo="/admin"
      description="인앱 등록·OAuth 승인·계정 보안 이력과 외부 개발 도구의 MCP 호출 기록을 통합 조회합니다."
      tabs={
        <Tabs
          label="감사 로그 유형"
          variant="plain"
          size="m"
          value={logTab}
          onValueChange={(next) => setLogTab(next as "security" | "mcp")}
        >
          <TabsList>
            <TabsTab value="security">보안 · 인앱 ({securityLogs.length})</TabsTab>
            <TabsTab value="mcp">MCP 연동 ({mcpLogs.length})</TabsTab>
          </TabsList>
        </Tabs>
      }
      headerAction={
        <>
          <Button
            variant="outlined"
            size="m"
            className="hidden md:inline-flex"
            start={<Icon name="refresh" size={16} />}
            loading={isFetching}
            onClick={() =>
              void (logTab === "security" ? securityQuery.refetch() : mcpQuery.refetch())
            }
          >
            새로고침
          </Button>
          <button
            type="button"
            className="md:hidden cowork-liquid-glass-btn shrink-0"
            aria-label="새로고침"
            title="새로고침"
            disabled={isFetching}
            onClick={() =>
              void (logTab === "security" ? securityQuery.refetch() : mcpQuery.refetch())
            }
          >
            <Icon name="refresh" size={17} />
          </button>
        </>
      }
    >
      <TableControlBar
        searchValue={queryText}
        onSearchChange={setQueryText}
        searchPlaceholder={
          logTab === "security"
            ? "행위(action), 앱 슬러그, 사용자 검색..."
            : "프로젝트, 메서드, 대상 검색..."
        }
        searchLabel="감사 로그 검색"
        filters={
          <>
            {logTab === "mcp" ? (
              <TableFilterChip
                label="상태"
                icon="filter"
                value={statusFilter}
                defaultValue="all"
                options={STATUS_FILTER_OPTIONS}
                onChange={setStatusFilter}
              />
            ) : null}
            <TableFilterChip
              label="범위"
              value={limit}
              defaultValue="50"
              options={LIMIT_OPTIONS}
              onChange={setLimit}
            />
          </>
        }
        filterGroups={[
          ...(logTab === "mcp"
            ? [
                {
                  id: "status",
                  label: "상태",
                  value: statusFilter,
                  defaultValue: "all",
                  options: STATUS_FILTER_OPTIONS,
                  onChange: (next: string) => setStatusFilter(next as StatusFilter),
                },
              ]
            : []),
          {
            id: "limit",
            label: "조회 범위",
            value: limit,
            defaultValue: "50",
            options: LIMIT_OPTIONS,
            onChange: (next) => setLimit(next as LimitOption),
          },
        ]}
        resultCount={
          (logTab === "security" ? securityQuery.isLoading : mcpQuery.isLoading)
            ? undefined
            : logTab === "security"
              ? filteredSecurityLogs.length
              : filteredMcpLogs.length
        }
        resultUnit="건"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={resetFilters}
        countLabel={
          (logTab === "security" ? securityQuery.isLoading : mcpQuery.isLoading)
            ? undefined
            : countLabel
        }
      />

      {logTab === "security" ? (
        securityQuery.isLoading ? (
          <div className="cowork-row" style={{ justifyContent: "center", padding: "48px 0" }}>
            <Spinner label="보안 감사 로그 불러오는 중" />
          </div>
        ) : (
          <div
            className="cowork-table-canvas"
            data-fetching={securityQuery.isPlaceholderData ? "" : undefined}
          >
            <Table size="m">
              <thead>
                <tr>
                  <th scope="col">이벤트 · 앱</th>
                  <th scope="col">수행자</th>
                  <th scope="col">대상</th>
                  <th scope="col" data-align="end">
                    시각
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredSecurityLogs.length === 0 ? (
                  <tr className="cowork-table-empty-row">
                    <td colSpan={4} className="cowork-table-empty-cell">
                      <CoworkEmptyState
                        size="s"
                        kind={hasActiveFilters ? "search" : "empty"}
                        title={
                          hasActiveFilters
                            ? "조건에 맞는 보안 감사 로그가 없습니다"
                            : "기록된 보안 감사 로그가 없습니다"
                        }
                        description="인앱 등록·설치·OAuth 권한 변경이나 계정 관리 이벤트가 자동으로 기록됩니다."
                      />
                    </td>
                  </tr>
                ) : (
                  filteredSecurityLogs.map((log) => (
                    <tr key={log.id}>
                      <td>
                        <div className="cowork-table-entity">
                          <div
                            className="cowork-table-icon cowork-table-icon--compact"
                            data-tone="brand"
                            aria-hidden="true"
                          >
                            <Icon name="shield" size={15} />
                          </div>
                          <div className="cowork-table-entity-text">
                            <div className="cowork-table-title cowork-mono">{log.action}</div>
                            <div className="cowork-table-sub">
                              {log.appSlug ? (
                                <Badge variant="outlined" size="xs">
                                  {log.appSlug}
                                </Badge>
                              ) : (
                                "시스템"
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="cowork-table-entity-text">
                          <div className="cowork-table-title">
                            {log.actorDisplayName ?? "시스템"}
                          </div>
                          <div className="cowork-table-sub">{log.actorEmail ?? "-"}</div>
                        </div>
                      </td>
                      <td>
                        <span className="cowork-table-sub-code cowork-mono">
                          {log.targetType ? `${log.targetType}:${log.targetId?.slice(0, 8) ?? ""}` : "-"}
                        </span>
                      </td>
                      <td data-align="end">
                        <span
                          className="cowork-table-meta-rest"
                          title={formatFullDateTime(log.createdAt)}
                        >
                          {formatRelativeDate(log.createdAt)}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </Table>
          </div>
        )
      ) : mcpQuery.isLoading ? (
        <div className="cowork-row" style={{ justifyContent: "center", padding: "48px 0" }}>
          <Spinner label="MCP 로그 불러오는 중" />
        </div>
      ) : (
        <div
          className="cowork-table-canvas"
          data-fetching={mcpQuery.isPlaceholderData ? "" : undefined}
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
              {filteredMcpLogs.length === 0 ? (
                <tr className="cowork-table-empty-row">
                  <td colSpan={5} className="cowork-table-empty-cell">
                    <CoworkEmptyState
                      size="s"
                      kind={hasActiveFilters ? "search" : "empty"}
                      title={
                        hasActiveFilters
                          ? "조건에 맞는 MCP 연동 로그가 없습니다"
                          : "기록된 MCP 연동 로그가 없습니다"
                      }
                      description="외부 개발 도구에서 MCP를 호출하면 이력이 자동으로 기록됩니다."
                    />
                  </td>
                </tr>
              ) : (
                filteredMcpLogs.map((log) => {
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
                        <div className="cowork-table-entity">
                          <div
                            className="cowork-table-icon cowork-table-icon--compact"
                            data-tone={tone}
                            aria-hidden="true"
                          >
                            <Icon name={iconName} size={15} />
                          </div>
                          <div className="cowork-table-entity-text">
                            <div className="cowork-table-title cowork-mono">
                              {log.method}
                              {log.targetName ? ` · ${log.targetName}` : ""}
                            </div>
                            <div className="cowork-table-sub">
                              <span className="cowork-table-sub-code">
                                trace: {log.traceId.slice(0, 8)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="cowork-table-entity-text">
                          <div className="cowork-table-title cowork-mono">{log.projectSlug ?? "-"}</div>
                          <div className="cowork-table-sub">
                            {GUARD_MODE_LABELS[log.guardMode] ?? log.guardMode}
                          </div>
                        </div>
                      </td>
                      <td>
                        <StatusDotBadge color={tone}>
                          {AUDIT_STATUS_LABELS[log.status] ?? log.status}
                        </StatusDotBadge>
                      </td>
                      <td className="cowork-mono cowork-muted" data-align="end">
                        {log.latencyMs}ms
                      </td>
                      <td data-align="end">
                        <span
                          className="cowork-table-meta-rest"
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
    </SettingsPageFrame>
  );
}

import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner, Table } from "@haekii-studio/ui-react";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { FellowEmptyState } from "@/shared/ui/fellow-empty-state";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";
import { TableControlBar, TableFilterChip } from "@/shared/ui/table-controls";

export const Route = createFileRoute("/_app/admin/audit-logs")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: fellowQueryKeys.securityAuditLogs({ limit: 50 }),
      queryFn: () => fellowApi.securityAudit.list({ limit: 50 }),
    }),
  component: AdminAuditLogsPage,
});

const LIMIT_OPTIONS = [
  { value: "25", label: "최근 25건" },
  { value: "50", label: "최근 50건" },
  { value: "100", label: "최근 100건" },
  { value: "200", label: "최근 200건" },
] as const;

type LimitOption = (typeof LIMIT_OPTIONS)[number]["value"];

function AdminAuditLogsPage() {
  const [queryText, setQueryText] = useState("");
  const [limit, setLimit] = useState<LimitOption>("50");

  const debouncedQuery = useDebouncedValue(queryText, 200);
  const limitNum = Number.parseInt(limit, 10) || 50;

  const securityQuery = useQuery({
    queryKey: fellowQueryKeys.securityAuditLogs({ limit: limitNum }),
    queryFn: () => fellowApi.securityAudit.list({ limit: limitNum }),
    placeholderData: keepPreviousData,
  });

  const securityLogs = useMemo(() => securityQuery.data ?? [], [securityQuery.data]);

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

  const hasActiveFilters = Boolean(queryText.trim() || limit !== "50");
  const resetFilters = () => {
    setQueryText("");
    setLimit("50");
  };

  const countLabel =
    filteredSecurityLogs.length === securityLogs.length
      ? `총 ${securityLogs.length}건`
      : `${filteredSecurityLogs.length} / ${securityLogs.length}건`;

  return (
    <SettingsPageFrame
      title="감사 로그"
      backTo="/admin"
      description="인앱 등록 · OAuth 승인 · 계정 보안 이력을 조회합니다."
      headerAction={
        <>
          <Button
            variant="outlined"
            size="m"
            className="hidden md:inline-flex"
            start={<Icon name="refresh" size={16} />}
            loading={securityQuery.isFetching}
            onClick={() => void securityQuery.refetch()}
          >
            새로고침
          </Button>
          <button
            type="button"
            className="md:hidden fellow-liquid-glass-btn shrink-0"
            aria-label="새로고침"
            title="새로고침"
            disabled={securityQuery.isFetching}
            onClick={() => void securityQuery.refetch()}
          >
            <Icon name="refresh" size={17} />
          </button>
        </>
      }
    >
      <TableControlBar
        searchValue={queryText}
        onSearchChange={setQueryText}
        searchPlaceholder="행위(action), 앱 슬러그, 사용자 검색..."
        searchLabel="감사 로그 검색"
        filters={
          <TableFilterChip
            label="범위"
            value={limit}
            defaultValue="50"
            options={LIMIT_OPTIONS}
            onChange={setLimit}
          />
        }
        filterGroups={[
          {
            id: "limit",
            label: "조회 범위",
            value: limit,
            defaultValue: "50",
            options: LIMIT_OPTIONS,
            onChange: (next) => setLimit(next as LimitOption),
          },
        ]}
        resultCount={securityQuery.isLoading ? undefined : filteredSecurityLogs.length}
        resultUnit="건"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={resetFilters}
        countLabel={securityQuery.isLoading ? undefined : countLabel}
      />

      {securityQuery.isLoading ? (
        <div className="fellow-row" style={{ justifyContent: "center", padding: "48px 0" }}>
          <Spinner label="보안 감사 로그 불러오는 중" />
        </div>
      ) : (
        <div
          className="fellow-table-canvas"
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
                <tr className="fellow-table-empty-row">
                  <td colSpan={4} className="fellow-table-empty-cell">
                    <FellowEmptyState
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
                      <div className="fellow-table-entity">
                        <div
                          className="fellow-table-icon fellow-table-icon--compact"
                          data-tone="brand"
                          aria-hidden="true"
                        >
                          <Icon name="shield" size={15} />
                        </div>
                        <div className="fellow-table-entity-text">
                          <div className="fellow-table-title fellow-mono">{log.action}</div>
                          <div className="fellow-table-sub">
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
                      <div className="fellow-table-entity-text">
                        <div className="fellow-table-title">
                          {log.actorDisplayName ?? "시스템"}
                        </div>
                        <div className="fellow-table-sub">{log.actorEmail ?? "-"}</div>
                      </div>
                    </td>
                    <td>
                      <span className="fellow-table-sub-code fellow-mono">
                        {log.targetType ? `${log.targetType}:${log.targetId?.slice(0, 8) ?? ""}` : "-"}
                      </span>
                    </td>
                    <td data-align="end">
                      <span
                        className="fellow-table-meta-rest"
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
      )}
    </SettingsPageFrame>
  );
}

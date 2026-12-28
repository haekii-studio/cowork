import { Link } from "@tanstack/react-router";
import { Badge, Button, Table } from "@haekii-studio/ui-react";
import type { GitConnectionRepoView, GitConnectionView } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { Icon } from "@/shared/ui/icon";
import { StatusDotBadge } from "@/shared/ui/status-badge";
import { TableRowMenu } from "@/shared/ui/table-controls";
import { GIT_PROVIDER_META, GIT_SYNC_STATUS_LABELS } from "./git-meta";

interface GitConnectionAccordionProps {
  conn: GitConnectionView;
  expanded: boolean;
  revealedSecret?: string;
  rotatePending: boolean;
  syncingRepoId?: string;
  syncPending: boolean;
  onToggleExpand: (id: string) => void;
  onOpenBrowse: (conn: GitConnectionView) => void;
  onOpenEdit: (conn: GitConnectionView) => void;
  onRotateSecret: (id: string) => void;
  onToggleEnabled: (conn: GitConnectionView) => void;
  onRequestDeleteConn: (conn: GitConnectionView) => void;
  onSyncRepo: (repoId: string) => void;
  onRequestDeleteRepo: (connId: string, repo: GitConnectionRepoView) => void;
  onCopyText: (value: string, label: string) => void;
}

/** 사내 Git 호스팅 연결 1건의 아코디언 카드(웹훅 · 추적 저장소 목록)입니다. */
export function GitConnectionAccordion({
  conn,
  expanded,
  revealedSecret,
  rotatePending,
  syncingRepoId,
  syncPending,
  onToggleExpand,
  onOpenBrowse,
  onOpenEdit,
  onRotateSecret,
  onToggleEnabled,
  onRequestDeleteConn,
  onSyncRepo,
  onRequestDeleteRepo,
  onCopyText,
}: GitConnectionAccordionProps) {
  const meta = GIT_PROVIDER_META[conn.provider];

  return (
    <div className="cowork-git-accordion">
      <div
        className="cowork-git-accordion-head"
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={() => onToggleExpand(conn.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggleExpand(conn.id);
          }
        }}
      >
        <div className="cowork-git-accordion-left">
          <span className="cowork-git-provider-badge" aria-hidden="true">
            {meta.short}
          </span>
          <div className="cowork-git-accordion-meta">
            <div className="cowork-git-accordion-title">
              <span>{conn.name}</span>
              <Badge variant="outlined" size="xs">
                {meta.label}
                {conn.authMethod === "github_app" ? " App" : ""}
              </Badge>
              <StatusDotBadge
                color={!conn.enabled ? "neutral" : conn.lastError ? "danger" : "success"}
              >
                {!conn.enabled
                  ? "비활성"
                  : conn.lastError
                    ? "오류"
                    : conn.verifiedAccount ?? "연결됨"}
              </StatusDotBadge>
            </div>
            <div className="cowork-git-accordion-sub">
              <span className="cowork-mono">{conn.baseUrl}</span> · 추적 저장소 {conn.repos.length}
              개 · 토큰 <span className="cowork-mono">{conn.tokenHint}</span>
            </div>
          </div>
        </div>

        <div className="cowork-git-accordion-right" onClick={(e) => e.stopPropagation()}>
          <Button
            type="button"
            variant="filled"
            size="xs"
            start={<Icon name="folder" size={13} />}
            onClick={() => onOpenBrowse(conn)}
          >
            저장소 찾기
          </Button>
          <TableRowMenu
            label={`${conn.name} 관리 메뉴`}
            items={[
              {
                id: "edit",
                label: "인증 · URL 수정",
                icon: "edit",
                onSelect: () => onOpenEdit(conn),
              },
              {
                id: "rotate-wh",
                label: "웹훅 시크릿 재발급",
                icon: "lock",
                onSelect: () => onRotateSecret(conn.id),
              },
              {
                id: "toggle",
                label: conn.enabled ? "연결 일시중지" : "연결 활성화",
                icon: "sliders",
                onSelect: () => onToggleEnabled(conn),
              },
              "separator",
              {
                id: "delete",
                label: "호스팅 연결 삭제",
                icon: "trash",
                danger: true,
                onSelect: () => onRequestDeleteConn(conn),
              },
            ]}
          />
          <Icon name={expanded ? "chevron-up" : "chevron-down"} size={16} />
        </div>
      </div>

      {expanded ? (
        <div className="cowork-git-accordion-body">
          {/* 웹훅 URL · Secret 복사 영역 */}
          <div className="cowork-git-webhook-bar">
            <div className="cowork-stack-2xs" style={{ minWidth: 0 }}>
              <div className="cowork-row" style={{ gap: "6px" }}>
                <strong style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>Webhook URL</strong>
                <span
                  className="cowork-muted"
                  style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}
                >
                  Push 이벤트 시 즉시 동기화 (방화벽 내부는 {conn.pollIntervalSeconds}초 주기 ETag
                  폴링)
                </span>
              </div>
              <span className="cowork-git-webhook-url" title={conn.webhookUrl}>
                {conn.webhookUrl}
              </span>
              {revealedSecret ? (
                <span className="cowork-git-webhook-url">
                  Secret (1회 표시): {revealedSecret}
                </span>
              ) : (
                <span
                  className="cowork-muted"
                  style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}
                >
                  Secret: <code className="cowork-mono">{conn.webhookSecretHint}</code>
                </span>
              )}
            </div>
            <div className="cowork-row" style={{ gap: "6px" }}>
              <Button
                type="button"
                variant="outlined"
                size="xs"
                start={<Icon name="copy" size={13} />}
                onClick={() => onCopyText(conn.webhookUrl, "Webhook URL")}
              >
                URL 복사
              </Button>
              {revealedSecret ? (
                <Button
                  type="button"
                  color="brand"
                  variant="accent"
                  size="xs"
                  start={<Icon name="copy" size={13} />}
                  onClick={() => onCopyText(revealedSecret, "Webhook Secret")}
                >
                  Secret 복사
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="plain"
                  size="xs"
                  loading={rotatePending}
                  onClick={() => onRotateSecret(conn.id)}
                >
                  Secret 재발급
                </Button>
              )}
            </div>
          </div>

          {/* 추적 저장소 목록 */}
          {conn.repos.length === 0 ? (
            <div className="cowork-row-between" style={{ padding: "8px 0" }}>
              <span
                className="cowork-muted"
                style={{ fontSize: "var(--hkui-sys-font-size-s)" }}
              >
                아직 추적 중인 저장소가 없습니다. 저장소 찾기(Browse)로 추가하세요.
              </span>
              <Button
                type="button"
                size="xs"
                color="brand"
                variant="accent"
                start={<Icon name="plus" size={13} />}
                onClick={() => onOpenBrowse(conn)}
              >
                저장소 선택
              </Button>
            </div>
          ) : (
            <div className="cowork-table-canvas">
              <Table size="s">
                <thead>
                  <tr>
                    <th scope="col">저장소 · 브랜치</th>
                    <th scope="col">발견된 자산</th>
                    <th scope="col">상태</th>
                    <th scope="col" className="cowork-git-repo-action-col" aria-label="작업" />
                  </tr>
                </thead>
                <tbody>
                  {conn.repos.map((repo) => {
                    const pendingTotal =
                      repo.lastSyncSummary.appsPendingInstall +
                      repo.lastSyncSummary.appsPendingReapproval;
                    return (
                      <tr key={repo.id}>
                        <td>
                          <div className="cowork-table-entity-text">
                            <div className="cowork-table-title cowork-mono">
                              {repo.repoFullName}
                            </div>
                            <div className="cowork-table-sub">
                              <span className="cowork-table-sub-code">{repo.defaultBranch}</span>
                              {repo.lastSyncedCommit ? (
                                <>
                                  {" · "}
                                  <span className="cowork-table-sub-code">
                                    {repo.lastSyncedCommit.slice(0, 7)}
                                  </span>
                                </>
                              ) : null}
                              {repo.lastSyncedAt ? (
                                <>
                                  {" · "}
                                  <span title={formatFullDateTime(repo.lastSyncedAt)}>
                                    {formatRelativeDate(repo.lastSyncedAt)}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="cowork-row" style={{ gap: "4px", flexWrap: "wrap" }}>
                            <Badge variant="outlined" size="xs">
                              스킬 {repo.lastSyncSummary.skills}
                            </Badge>
                            <Badge variant="outlined" size="xs">
                              가이드 {repo.lastSyncSummary.guides}
                            </Badge>
                            <Badge variant="outlined" size="xs">
                              앱 {repo.lastSyncSummary.apps}
                            </Badge>
                            <Badge variant="outlined" size="xs">
                              온톨로지 {repo.lastSyncSummary.ontology}
                            </Badge>
                            {pendingTotal > 0 ? (
                              <Link to="/plugins" search={{ tab: "browse" }}>
                                <Badge color="warning" variant="filled" size="xs">
                                  승인 대기 {pendingTotal}
                                </Badge>
                              </Link>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          <div className="cowork-table-entity-text">
                            <StatusDotBadge
                              color={
                                repo.lastSyncStatus === "success"
                                  ? "success"
                                  : repo.lastSyncStatus === "failed"
                                    ? "danger"
                                    : "neutral"
                              }
                            >
                              {GIT_SYNC_STATUS_LABELS[repo.lastSyncStatus]}
                            </StatusDotBadge>
                            {repo.lastSyncError ? (
                              <span className="cowork-table-sub" title={repo.lastSyncError}>
                                {repo.lastSyncError}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="cowork-git-repo-action-col">
                          <div className="cowork-git-repo-actions">
                            <Button
                              type="button"
                              size="xs"
                              variant="filled"
                              className="min-h-9 md:min-h-8 h-9 md:h-8"
                              loading={syncPending && syncingRepoId === repo.id}
                              start={<Icon name="refresh" size={12} />}
                              onClick={() => onSyncRepo(repo.id)}
                            >
                              동기화
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="plain"
                              color="danger"
                              aria-label={`${repo.repoFullName} 추적 해제`}
                              onClick={() => onRequestDeleteRepo(conn.id, repo)}
                            >
                              <Icon name="trash" size={14} />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

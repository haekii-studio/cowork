import { useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Callout,
  Field,
  FieldGroup,
  ModalDialog,
  Spinner,
  Table,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { FeedSourceView } from "@/shared/api/types";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { StatusDotBadge } from "@/shared/ui/status-badge";
import { TableRowMenu } from "@/shared/ui/table-controls";

const SYNC_STATUS_LABELS: Record<FeedSourceView["lastSyncStatus"], string> = {
  idle: "대기",
  syncing: "동기화 중",
  success: "성공",
  failed: "실패",
};

export const Route = createFileRoute("/_app/admin/feeds")({
  component: AdminFeedsPage,
});

function AdminFeedsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const createFeedDialogRef = useRef<HTMLDialogElement>(null);

  const [feedSlug, setFeedSlug] = useState("");
  const [feedName, setFeedName] = useState("");
  const [feedRepoUrl, setFeedRepoUrl] = useState("https://github.com/example-org/skills.git");
  const [feedRef, setFeedRef] = useState("main");
  const [feedPaths, setFeedPaths] = useState("skills");
  const [feedError, setFeedError] = useState<string | null>(null);
  const [pendingDeleteFeed, setPendingDeleteFeed] = useState<FeedSourceView | null>(null);

  const feedsQuery = useQuery({
    queryKey: denQueryKeys.feedSources,
    queryFn: () => denApi.catalog.listFeeds(),
  });

  const createFeedMutation = useMutation({
    mutationFn: denApi.catalog.createFeed,
    onSuccess: (feed) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.feedSources });
      toast.show({ title: `외부 저장소 '${feed.slug}'를 등록했습니다.`, color: "success" });
      setFeedSlug("");
      setFeedName("");
      createFeedDialogRef.current?.close();
    },
    onError: (err) => {
      setFeedError(err instanceof ProblemDetailsError ? err.message : "피드 등록에 실패했습니다.");
    },
  });

  const syncFeedMutation = useMutation({
    mutationFn: denApi.catalog.syncFeed,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.show({
        title: `'${res.sourceSlug}' 동기화 완료`,
        description: `수집 ${res.importedCount}건 · 건너뜀 ${res.skippedCount}건`,
        color: res.skippedCount > 0 ? "warning" : "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "동기화 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const deleteFeedMutation = useMutation({
    mutationFn: denApi.catalog.deleteFeed,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.feedSources });
      toast.show({ title: "외부 저장소를 삭제했습니다.", color: "neutral" });
    },
  });

  const handleCreateFeed = (e: FormEvent) => {
    e.preventDefault();
    setFeedError(null);
    const paths = feedPaths
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    createFeedMutation.mutate({
      slug: feedSlug,
      name: feedName,
      repoUrl: feedRepoUrl,
      gitRef: feedRef,
      paths,
      visibility: "public",
    });
  };

  const feeds = feedsQuery.data ?? [];

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/governance" },
        { label: "외부 스킬 동기화" },
      ]}
      description="공개 Git 저장소에서 스킬을 단방향으로 가져와 마켓스토어에 반영합니다."
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          start={<Icon name="plus" size={15} />}
          onClick={() => createFeedDialogRef.current?.showModal()}
        >
          저장소 연결
        </Button>
      }
    >
      <Callout color="brand" size="s">
        <p>
          공개 저장소에서 Den으로 <strong>단방향</strong>으로만 가져옵니다. 사내 전용 스킬이나 회사
          지식은 외부 저장소로 절대 내보내지 않습니다.
        </p>
      </Callout>

      {feedsQuery.isLoading ? (
        <Spinner label="연결된 저장소 목록 불러오는 중" />
      ) : feeds.length === 0 ? (
        <DenEmptyState
          kind="empty"
          title="연결된 외부 스킬 저장소가 없습니다"
          description="Git 저장소 URL과 스킬 경로를 등록하면 SKILL.md를 자동으로 가져와 검증합니다."
          actions={
            <Button
              color="brand"
              variant="accent"
              start={<Icon name="plus" size={15} />}
              onClick={() => createFeedDialogRef.current?.showModal()}
            >
              첫 저장소 연결
            </Button>
          }
        />
      ) : (
        <div className="den-table-canvas">
          <Table size="m">
            <thead>
              <tr>
                <th scope="col">저장소</th>
                <th scope="col">경로</th>
                <th scope="col">동기화</th>
                <th scope="col" data-align="end">
                  동작
                </th>
              </tr>
            </thead>
            <tbody>
              {feeds.map((feed) => (
                <tr key={feed.id}>
                  <td>
                    <div className="den-table-entity">
                      <div
                        className="den-table-icon"
                        data-tone={
                          feed.lastSyncStatus === "success"
                            ? "success"
                            : feed.lastSyncStatus === "failed"
                              ? "danger"
                              : "brand"
                        }
                        aria-hidden="true"
                      >
                        <Icon name="layers" size={18} />
                      </div>
                      <div className="den-table-entity-text">
                        <div className="den-table-title">{feed.name}</div>
                        <div className="den-table-sub">
                          <span className="den-table-sub-code">{feed.repoUrl}</span> ·{" "}
                          <span className="den-table-sub-code">{feed.gitRef}</span>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="den-table-sub-code">{feed.paths.join(", ")}</span>
                  </td>
                  <td>
                    <div className="den-table-entity-text">
                      <div>
                        <StatusDotBadge
                          color={
                            feed.lastSyncStatus === "success"
                              ? "success"
                              : feed.lastSyncStatus === "failed"
                                ? "danger"
                                : "neutral"
                          }
                        >
                          {SYNC_STATUS_LABELS[feed.lastSyncStatus] ?? feed.lastSyncStatus}
                        </StatusDotBadge>
                      </div>
                      {feed.lastSyncError ? (
                        <div className="den-table-sub" title={feed.lastSyncError}>
                          {feed.lastSyncError}
                        </div>
                      ) : feed.lastSyncedCommit ? (
                        <div className="den-table-sub-code">
                          {feed.lastSyncedCommit.slice(0, 7)}
                        </div>
                      ) : null}
                    </div>
                  </td>
                  <td data-align="end">
                    <div className="den-table-meta-cell">
                      <span className="den-table-meta-rest den-table-meta-rest--swap">
                        {feed.lastSyncedCommit ? feed.lastSyncedCommit.slice(0, 7) : "관리"}
                      </span>
                      <div className="den-table-row-actions">
                        <Button
                          size="xs"
                          variant="filled"
                          start={<Icon name="refresh" size={13} />}
                          loading={
                            syncFeedMutation.isPending && syncFeedMutation.variables === feed.slug
                          }
                          onClick={() => syncFeedMutation.mutate(feed.slug)}
                        >
                          동기화
                        </Button>
                        <TableRowMenu
                          label={`${feed.name} 작업 메뉴`}
                          items={[
                            {
                              id: "sync",
                              label: "지금 동기화",
                              icon: "refresh",
                              disabled:
                                syncFeedMutation.isPending &&
                                syncFeedMutation.variables === feed.slug,
                              onSelect: () => syncFeedMutation.mutate(feed.slug),
                            },
                            {
                              id: "copy-url",
                              label: "저장소 URL 복사",
                              icon: "copy",
                              onSelect: () => {
                                void navigator.clipboard.writeText(feed.repoUrl);
                                toast.show({ title: "저장소 URL을 복사했습니다.", color: "success" });
                              },
                            },
                            "separator",
                            {
                              id: "delete",
                              label: "연결 삭제",
                              icon: "trash",
                              danger: true,
                              disabled:
                                deleteFeedMutation.isPending &&
                                deleteFeedMutation.variables === feed.slug,
                              onSelect: () => setPendingDeleteFeed(feed),
                            },
                          ]}
                        />
                      </div>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}

      <ModalDialog
        id="create-feed-dialog"
        ref={createFeedDialogRef}
        size="m"
        label="외부 스킬 저장소 연결"
      >
        <form className="den-dialog-content" onSubmit={handleCreateFeed}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">외부 스킬 저장소 연결</h2>
            <Button type="button" variant="plain" size="xs" aria-label="닫기" onClick={() => createFeedDialogRef.current?.close()}>
              <Icon name="close" size={16} />
            </Button>
          </div>
          {feedError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{feedError}</p>
            </Callout>
          ) : null}
          <FieldGroup>
            <div className="den-form-grid-2">
              <Field label="표시 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 공개 스킬 저장소"
                  value={feedName}
                  onChange={(e) => setFeedName(e.target.value)}
                  required
                />
              </Field>
              <Field label="슬러그" required>
                <TextField
                  variant="filled"
                  placeholder="예: public-skills"
                  value={feedSlug}
                  onChange={(e) => setFeedSlug(e.target.value)}
                  required
                />
              </Field>
            </div>
            <Field label="Git 저장소 URL" required>
              <TextField
                variant="filled"
                value={feedRepoUrl}
                onChange={(e) => setFeedRepoUrl(e.target.value)}
                required
              />
            </Field>
            <div className="den-form-grid-2">
              <Field label="브랜치 / 태그" required>
                <TextField variant="filled" value={feedRef} onChange={(e) => setFeedRef(e.target.value)} required />
              </Field>
              <Field label="수집 경로 (쉼표 구분)" required>
                <TextField
                  variant="filled"
                  placeholder="skills, .agents/skills"
                  value={feedPaths}
                  onChange={(e) => setFeedPaths(e.target.value)}
                  required
                />
              </Field>
            </div>
          </FieldGroup>
          <div className="den-linear-footer">
            <span />
            <div className="den-row">
              <Button type="button" variant="plain" size="s" onClick={() => createFeedDialogRef.current?.close()}>
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={createFeedMutation.isPending}
              >
                연결 등록
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>

      <ConfirmAlertDialog
        id="delete-feed-source-dialog"
        open={pendingDeleteFeed !== null}
        title="외부 스킬 저장소 연결을 삭제할까요?"
        description={
          pendingDeleteFeed ? (
            <>
              <strong>{pendingDeleteFeed.name}</strong> (
              <code className="den-mono">{pendingDeleteFeed.slug}</code>) 저장소 동기화 설정을
              제거합니다.
            </>
          ) : null
        }
        confirmLabel="연결 삭제"
        loading={deleteFeedMutation.isPending}
        onCancel={() => setPendingDeleteFeed(null)}
        onConfirm={() => {
          if (!pendingDeleteFeed) return;
          deleteFeedMutation.mutate(pendingDeleteFeed.slug, {
            onSettled: () => setPendingDeleteFeed(null),
          });
        }}
      />
    </Page>
  );
}

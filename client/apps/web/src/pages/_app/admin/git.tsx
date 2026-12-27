import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Spinner, useToast } from "@haekii-studio/ui-react";
import { GitConnectionAccordion } from "@/features/admin/git-connection-accordion";
import {
  GitBrowseReposModal,
  GitConnectionWizardModal,
} from "@/features/admin/git-connection-wizard-modal";
import { GitPublicFeedsSection } from "@/features/admin/git-public-feeds-section";
import type { GitAddRepoParams } from "@/features/admin/git-remote-repo-picker";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  FeedSourceView,
  GitConnectionRepoView,
  GitConnectionView,
} from "@/shared/api/types";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";
import { FlatSection } from "@/shared/ui/layout/settings-page";

export const Route = createFileRoute("/_app/admin/git")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.gitConnections,
        queryFn: () => coworkApi.git.listConnections(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.feedSources,
        queryFn: () => coworkApi.catalog.listFeeds(),
      }),
    ]),
  component: AdminGitPage,
});

function AdminGitPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const wizardDialogRef = useRef<HTMLDialogElement>(null);
  const browseDialogRef = useRef<HTMLDialogElement>(null);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, string>>({});

  const [editingConn, setEditingConn] = useState<GitConnectionView | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardOpenKey, setWizardOpenKey] = useState(0);
  const [wizardUpdateError, setWizardUpdateError] = useState<string | null>(null);

  const [browseTargetConn, setBrowseTargetConn] = useState<GitConnectionView | null>(null);
  const [browseOpenKey, setBrowseOpenKey] = useState(0);

  const [pendingDeleteConn, setPendingDeleteConn] = useState<GitConnectionView | null>(null);
  const [pendingDeleteRepo, setPendingDeleteRepo] = useState<{
    connId: string;
    repo: GitConnectionRepoView;
  } | null>(null);
  const [pendingDeleteFeed, setPendingDeleteFeed] = useState<FeedSourceView | null>(null);

  const connectionsQuery = useQuery({
    queryKey: coworkQueryKeys.gitConnections,
    queryFn: () => coworkApi.git.listConnections(),
  });

  const feedsQuery = useQuery({
    queryKey: coworkQueryKeys.feedSources,
    queryFn: () => coworkApi.catalog.listFeeds(),
  });

  const connections = useMemo(() => connectionsQuery.data ?? [], [connectionsQuery.data]);
  const feeds = useMemo(() => feedsQuery.data ?? [], [feedsQuery.data]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openCreateWizard = () => {
    setEditingConn(null);
    setWizardUpdateError(null);
    setWizardOpenKey((k) => k + 1);
    setWizardOpen(true);
  };

  const openEditConnection = (conn: GitConnectionView) => {
    setEditingConn(conn);
    setWizardUpdateError(null);
    setWizardOpenKey((k) => k + 1);
    setWizardOpen(true);
  };

  const openBrowseModal = (conn: GitConnectionView) => {
    setBrowseTargetConn(conn);
    setBrowseOpenKey((k) => k + 1);
  };

  const updateConnMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      body: Parameters<typeof coworkApi.git.updateConnection>[1];
    }) => coworkApi.git.updateConnection(payload.id, payload.body),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.gitConnections });
      toast.show({ title: `'${updated.name}' 설정을 저장했습니다.`, color: "success" });
      if (editingConn) {
        wizardDialogRef.current?.close();
      }
    },
    onError: (err) => {
      setWizardUpdateError(
        err instanceof ProblemDetailsError ? err.message : "Git 연결 수정에 실패했습니다.",
      );
    },
  });

  const deleteConnMutation = useMutation({
    mutationFn: (id: string) => coworkApi.git.deleteConnection(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.gitConnections });
      setPendingDeleteConn(null);
      toast.show({
        title: "Git 호스팅 연결을 삭제했습니다.",
        description: "이미 설치된 인앱의 SSO 연결은 운영 중단을 막기 위해 유지됩니다.",
        color: "neutral",
      });
    },
  });

  const rotateSecretMutation = useMutation({
    mutationFn: (id: string) => coworkApi.git.rotateWebhookSecret(id),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.gitConnections });
      setRevealedSecrets((prev) => ({ ...prev, [res.connectionId]: res.webhookSecret }));
      toast.show({
        title: "새 웹훅 시크릿을 발급했습니다.",
        description: "복사해 Git 호스팅 웹훅 설정에 붙여넣으세요.",
        color: "success",
      });
    },
  });

  const addRepoMutation = useMutation({
    mutationFn: (params: GitAddRepoParams) =>
      coworkApi.git.addRepo(params.connectionId, {
        repoFullName: params.repoFullName,
        cloneUrl: params.cloneUrl,
        webUrl: params.webUrl,
        defaultBranch: params.defaultBranch ?? "main",
        isPrivate: params.isPrivate ?? true,
        syncImmediately: true,
      }),
    onSuccess: (added) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.gitConnections }),
        queryClient.invalidateQueries({ queryKey: ["admin", "git", "remote-repos"] }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
      ]);
      toast.show({
        title: `'${added.repoFullName}' 저장소를 연결했습니다.`,
        description:
          added.lastSyncStatus === "success"
            ? `스킬 ${added.lastSyncSummary.skills} · 가이드 ${added.lastSyncSummary.guides} · 앱 ${added.lastSyncSummary.apps} · 온톨로지 ${added.lastSyncSummary.ontology}`
            : added.lastSyncError ?? undefined,
        color: added.lastSyncStatus === "failed" ? "warning" : "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "저장소 추가 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const syncRepoMutation = useMutation({
    mutationFn: (repoId: string) => coworkApi.git.syncRepo(repoId),
    onSuccess: (res) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.gitConnections }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: ["ontology"] }),
      ]);
      const pendingApps =
        res.summary.appsPendingInstall + res.summary.appsPendingReapproval;
      toast.show({
        title: `'${res.repoFullName}' 동기화 완료 (${res.commitSha.slice(0, 7)})`,
        description:
          pendingApps > 0
            ? `스킬 ${res.summary.skills} · 앱 ${res.summary.apps} (승인 대기 ${pendingApps}건)`
            : `스킬 ${res.summary.skills} · 가이드 ${res.summary.guides} · 앱 ${res.summary.apps} · 온톨로지 ${res.summary.ontology}`,
        color: pendingApps > 0 || res.warnings.length > 0 ? "warning" : "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "저장소 동기화 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const removeRepoMutation = useMutation({
    mutationFn: ({ connId, repoId }: { connId: string; repoId: string }) =>
      coworkApi.git.removeRepo(connId, repoId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.gitConnections });
      setPendingDeleteRepo(null);
      toast.show({ title: "저장소 추적을 해제했습니다.", color: "neutral" });
    },
  });

  const deleteFeedMutation = useMutation({
    mutationFn: coworkApi.catalog.deleteFeed,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedSources });
      setPendingDeleteFeed(null);
      toast.show({ title: "공개 피드 연결을 삭제했습니다.", color: "neutral" });
    },
  });

  const copyText = (value: string, label: string) => {
    void navigator.clipboard.writeText(value);
    toast.show({ title: `${label}을(를) 복사했습니다.`, color: "success" });
  };

  return (
    <SettingsPageFrame
      title="Git 연동"
      backTo="/admin"
      description="사내 GitHub · GitLab · Gitea를 필요한 만큼 연결하면 스킬, 가이드, 인앱(cowork-app.json), 온톨로지를 자동으로 동기화합니다."
      headerAction={
        <>
          <Button
            color="brand"
            variant="accent"
            size="s"
            className="hidden md:inline-flex"
            start={<Icon name="plus" size={16} />}
            onClick={openCreateWizard}
          >
            Git 호스팅 연결
          </Button>
          <button
            type="button"
            className="md:hidden cowork-liquid-primary-pill w-9 h-9 px-0 rounded-full"
            aria-label="Git 호스팅 연결"
            title="Git 호스팅 연결"
            onClick={openCreateWizard}
          >
            <Icon name="plus" size={17} />
          </button>
        </>
      }
    >
      <div className="cowork-flat-stack">
        {/* 자동 발견 규약 요약 */}
        <div className="cowork-git-convention-grid">
          <div className="cowork-git-convention-item">
            <strong>스킬 · 가이드</strong>
            <span className="cowork-mono">skills/*/SKILL.md · guides/*.md</span>
            <span>머지 즉시 익스텐션 &gt; 스킬에 자동 반영됩니다.</span>
          </div>
          <div className="cowork-git-convention-item">
            <strong>업무 인앱</strong>
            <span className="cowork-mono">cowork-app.json</span>
            <span>최초 감지는 미설치 대기, 스코프·도메인 변경 시 재승인됩니다.</span>
          </div>
          <div className="cowork-git-convention-item">
            <strong>온톨로지 · 영향도</strong>
            <span className="cowork-mono">ontology/**/*.yaml</span>
            <span>관계 그래프와 MCP 영향도 인덱스를 읽기 전용으로 갱신합니다.</span>
          </div>
        </div>

        {/* 섹션 1: 다중 사내 Git 호스팅 (1:N 아코디언) */}
        <FlatSection
          title={`사내 Git 호스팅 연결 (${connections.length})`}
          description="GitHub(PAT · App), GitLab, Gitea 호스팅을 복수로 연결하고 저장소별 웹훅 또는 주기 폴링으로 자동 수집합니다."
        >
          {connectionsQuery.isLoading ? (
            <div className="cowork-row" style={{ justifyContent: "center", padding: "40px 0" }}>
              <Spinner label="Git 호스팅 목록 불러오는 중" />
            </div>
          ) : connections.length === 0 ? (
            <CoworkEmptyState
              kind="empty"
              size="m"
              title="연결된 사내 Git 호스팅이 없습니다"
              description="GitHub, GitLab 또는 사내 Gitea를 연결해 저장소의 스킬·인앱·온톨로지를 자동 동기화해 보세요."
              actions={
                <Button
                  color="brand"
                  variant="accent"
                  size="s"
                  start={<Icon name="git-branch" size={15} />}
                  onClick={openCreateWizard}
                >
                  첫 Git 호스팅 연결
                </Button>
              }
            />
          ) : (
            <div className="cowork-git-accordion-list">
              {connections.map((conn) => (
                <GitConnectionAccordion
                  key={conn.id}
                  conn={conn}
                  expanded={expandedIds.has(conn.id)}
                  revealedSecret={revealedSecrets[conn.id]}
                  rotatePending={
                    rotateSecretMutation.isPending && rotateSecretMutation.variables === conn.id
                  }
                  syncingRepoId={syncRepoMutation.variables}
                  syncPending={syncRepoMutation.isPending}
                  onToggleExpand={toggleExpand}
                  onOpenBrowse={openBrowseModal}
                  onOpenEdit={openEditConnection}
                  onRotateSecret={(id) => rotateSecretMutation.mutate(id)}
                  onToggleEnabled={(target) =>
                    updateConnMutation.mutate({
                      id: target.id,
                      body: { enabled: !target.enabled },
                    })
                  }
                  onRequestDeleteConn={setPendingDeleteConn}
                  onSyncRepo={(repoId) => syncRepoMutation.mutate(repoId)}
                  onRequestDeleteRepo={(connId, repo) => setPendingDeleteRepo({ connId, repo })}
                  onCopyText={copyText}
                />
              ))}
            </div>
          )}
        </FlatSection>

        {/* 섹션 2: 공개 스킬 피드 */}
        <GitPublicFeedsSection
          feeds={feeds}
          loading={feedsQuery.isLoading}
          onRequestDeleteFeed={setPendingDeleteFeed}
        />
      </div>

      <GitConnectionWizardModal
        key={`wizard-${wizardOpenKey}-${editingConn?.id ?? "new"}`}
        open={wizardOpen}
        dialogRef={wizardDialogRef}
        editingConn={editingConn}
        onClose={() => setWizardOpen(false)}
        onCreatedConnection={(connectionId, webhookSecret) => {
          setRevealedSecrets((prev) => ({ ...prev, [connectionId]: webhookSecret }));
          setExpandedIds((prev) => new Set(prev).add(connectionId));
        }}
        onUpdateConnection={(payload) => updateConnMutation.mutate(payload)}
        updatePending={updateConnMutation.isPending}
        updateError={wizardUpdateError}
        addPending={addRepoMutation.isPending}
        addingRepoFullName={addRepoMutation.variables?.repoFullName}
        onAddRepo={(params) => addRepoMutation.mutate(params)}
        onCopyText={copyText}
      />

      <GitBrowseReposModal
        key={`browse-${browseOpenKey}-${browseTargetConn?.id ?? "none"}`}
        open={browseTargetConn !== null}
        dialogRef={browseDialogRef}
        targetConn={browseTargetConn}
        addPending={addRepoMutation.isPending}
        addingRepoFullName={addRepoMutation.variables?.repoFullName}
        onAddRepo={(params) => addRepoMutation.mutate(params)}
        onClose={() => setBrowseTargetConn(null)}
      />

      <ConfirmAlertDialog
        id="delete-git-connection-dialog"
        open={pendingDeleteConn !== null}
        title="Git 호스팅 연결을 삭제할까요?"
        description={
          pendingDeleteConn ? (
            <>
              <strong>{pendingDeleteConn.name}</strong> ({pendingDeleteConn.baseUrl}) 연결과 하위
              저장소 추적을 해제합니다. 이미 설치된 인앱의 OAuth SSO는 중단되지 않고 경고 상태로
              유지됩니다.
            </>
          ) : null
        }
        confirmLabel="연결 삭제"
        loading={deleteConnMutation.isPending}
        onCancel={() => setPendingDeleteConn(null)}
        onConfirm={() => {
          if (pendingDeleteConn) deleteConnMutation.mutate(pendingDeleteConn.id);
        }}
      />

      <ConfirmAlertDialog
        id="delete-git-repo-dialog"
        open={pendingDeleteRepo !== null}
        title="저장소 추적을 해제할까요?"
        description={
          pendingDeleteRepo ? (
            <>
              <code className="cowork-mono">{pendingDeleteRepo.repo.repoFullName}</code> 저장소의 자동
              동기화를 중단합니다.
            </>
          ) : null
        }
        confirmLabel="추적 해제"
        loading={removeRepoMutation.isPending}
        onCancel={() => setPendingDeleteRepo(null)}
        onConfirm={() => {
          if (pendingDeleteRepo) {
            removeRepoMutation.mutate({
              connId: pendingDeleteRepo.connId,
              repoId: pendingDeleteRepo.repo.id,
            });
          }
        }}
      />

      <ConfirmAlertDialog
        id="delete-public-feed-dialog"
        open={pendingDeleteFeed !== null}
        title="공개 스킬 피드를 삭제할까요?"
        description={
          pendingDeleteFeed ? (
            <>
              <strong>{pendingDeleteFeed.name}</strong> 공개 피드 구독을 제거합니다.
            </>
          ) : null
        }
        confirmLabel="피드 삭제"
        loading={deleteFeedMutation.isPending}
        onCancel={() => setPendingDeleteFeed(null)}
        onConfirm={() => {
          if (pendingDeleteFeed) deleteFeedMutation.mutate(pendingDeleteFeed.slug);
        }}
      />
    </SettingsPageFrame>
  );
}

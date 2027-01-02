import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Divider,
  SegmentedControl,
  Select,
  Spinner,
  Switch,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import {
  BuilderMobileHeader,
  countDiagnosticsBySeverity,
  formatShortSha,
  getDiagnosticSeverityMeta,
  GitConnectionDialog,
} from "@/features/builder";
import { fellowApi, fellowQueryKeys, meQueryOptions } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  GitConnectionRepoView,
  GitConnectionView,
  GitProvider,
  GitRepoActivationState,
  PublicIndexEntrySummary,
  PublicPluginSourceView,
  PublicSourceKind,
} from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { canViewBuilderSources, hasPermission } from "@/shared/lib/permissions";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { FellowEmptyState } from "@/shared/ui/fellow-empty-state";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

type RepoFilter = "all" | GitRepoActivationState;

const PROVIDER_LABELS: Record<GitProvider, string> = {
  github: "GitHub",
  gitlab: "GitLab",
  gitea: "Gitea",
};

function formatPollInterval(seconds?: number): string {
  const sec = seconds && seconds > 0 ? seconds : 300;
  if (sec % 60 === 0) return `${sec / 60}분마다 자동 확인`;
  return `${sec}초마다 자동 확인`;
}

function getRepoActivationState(repo: GitConnectionRepoView): GitRepoActivationState {
  if (repo.activationState) return repo.activationState;
  return repo.enabled ? "active" : "disabled";
}

function formatManifestBadgeLabel(path: string, kind: string): string {
  const lower = path.toLowerCase();
  if (lower.includes(".fellow-plugin/marketplace.json")) {
    return ".fellow-plugin/marketplace.json";
  }
  if (lower.includes(".fellow-plugin/plugin.json")) {
    return ".fellow-plugin/plugin.json";
  }
  if (lower.includes("marketplace.json")) return ".fellow-plugin/marketplace.json";
  if (lower.includes("plugin.json")) return ".fellow-plugin/plugin.json";
  return kind || path;
}

function normalizeIndexEntry(raw: Record<string, unknown>): PublicIndexEntrySummary | null {
  const repoUrl = typeof raw.repoUrl === "string" ? raw.repoUrl.trim() : "";
  if (!repoUrl) return null;
  const slug =
    typeof raw.slug === "string" && raw.slug.trim()
      ? raw.slug.trim()
      : repoUrl.split("/").pop()?.replace(/\.git$/i, "") || "plugin";
  const title = typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : slug;
  const description = typeof raw.description === "string" ? raw.description.trim() : undefined;
  const gitRef = typeof raw.gitRef === "string" && raw.gitRef.trim() ? raw.gitRef.trim() : undefined;
  const path = typeof raw.path === "string" && raw.path.trim() ? raw.path.trim() : undefined;
  return { slug, title, description, repoUrl, gitRef, path };
}

export const Route = createFileRoute("/_app/builder/sources")({
  loader: async ({ context }) => {
    const me = context.queryClient.getQueryData(fellowQueryKeys.me) as
      | { role: "owner" | "admin" | "member"; permissions?: readonly string[] }
      | undefined;
    if (me && !canViewBuilderSources(me as Parameters<typeof canViewBuilderSources>[0])) {
      return;
    }
    await prefetchQuiet(context.queryClient, {
      queryKey: fellowQueryKeys.builderSources,
      queryFn: () => fellowApi.builder.sources.overview(),
    });
  },
  component: BuilderSourcesPage,
});

function BuilderSourcesPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { setTopbarMeta } = useWorkspaceShell();
  const queryClient = useQueryClient();
  const toast = useToast();

  const canApprove = hasPermission(user, "apps.approve");
  const canViewSources = canViewBuilderSources(user);

  const [connDialogOpen, setConnDialogOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<GitConnectionView | null>(null);
  const [deleteConnTarget, setDeleteConnTarget] = useState<GitConnectionView | null>(null);
  const [deletePublicTarget, setDeletePublicTarget] = useState<PublicPluginSourceView | null>(null);
  const [issuedWebhook, setIssuedWebhook] = useState<{
    name: string;
    webhookUrl: string;
    webhookSecret: string;
  } | null>(null);
  const [repoFilter, setRepoFilter] = useState<RepoFilter>("all");
  const [expandedDiagKey, setExpandedDiagKey] = useState<string | null>(null);
  const [expandedIndexSlug, setExpandedIndexSlug] = useState<string | null>(null);

  // 공개 URL 1줄 입력 폼 상태
  const [publicKind, setPublicKind] = useState<PublicSourceKind>("repo");
  const [publicUrl, setPublicUrl] = useState("");
  const [publicError, setPublicError] = useState<string | null>(null);

  useEffect(() => {
    setTopbarMeta({
      crumbs: [{ label: "에이전틱 빌더", to: "/builder" }, { label: "소스 연결" }],
    });
    return () => setTopbarMeta(null);
  }, [setTopbarMeta]);

  const sourcesQuery = useQuery({
    queryKey: fellowQueryKeys.builderSources,
    queryFn: () => fellowApi.builder.sources.overview(),
    enabled: canViewSources,
  });

  const canManage = sourcesQuery.data?.canManage ?? canApprove;
  const connections = useMemo(
    () => sourcesQuery.data?.connections ?? [],
    [sourcesQuery.data?.connections],
  );
  const publicSources = useMemo(
    () => sourcesQuery.data?.publicSources ?? [],
    [sourcesQuery.data?.publicSources],
  );

  const invalidateSources = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: fellowQueryKeys.builderSources }),
      queryClient.invalidateQueries({ queryKey: fellowQueryKeys.pluginsRoot }),
      queryClient.invalidateQueries({ queryKey: fellowQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: fellowQueryKeys.feedSources }),
    ]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: `${label} 복사했어요.`, color: "success" });
    } catch {
      toast.show({ title: "클립보드 복사에 실패했어요.", color: "warning" });
    }
  };

  const rotateWebhookMutation = useMutation({
    mutationFn: (conn: GitConnectionView) => fellowApi.builder.sources.rotateWebhook(conn.id),
    onSuccess: (res, conn) => {
      void invalidateSources();
      setIssuedWebhook({
        name: conn.name,
        webhookUrl: res.webhookUrl,
        webhookSecret: res.webhookSecret,
      });
      toast.show({ title: `'${conn.name}' 웹훅 시크릿을 재발급했어요.`, color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "웹훅 시크릿 재발급에 실패했어요.",
        color: "danger",
      });
    },
  });

  const deleteConnMutation = useMutation({
    mutationFn: (id: string) => fellowApi.builder.sources.removeConnection(id),
    onSuccess: () => {
      void invalidateSources();
      setDeleteConnTarget(null);
      toast.show({
        title: "Git 연결을 제거했어요. 기존 설치된 플러그인은 유지되며 연결 끊김 경고만 표시됩니다.",
        color: "neutral",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "연결 삭제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const scanMutation = useMutation({
    mutationFn: (connId: string) => fellowApi.builder.sources.scanConnection(connId),
    onSuccess: (res) => {
      void invalidateSources();
      toast.show({
        title: `저장소 스캔을 완료했어요 (검사 ${res.scannedCount}개 · .fellow-plugin 감지 후보 ${res.candidateCount}개).`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "저장소 스캔에 실패했어요.",
        color: "danger",
      });
    },
  });

  const toggleRepoMutation = useMutation({
    mutationFn: (vars: {
      connId: string;
      repo: GitConnectionRepoView;
      enable: boolean;
    }) =>
      fellowApi.builder.sources.updateRepo(vars.connId, vars.repo.id, {
        activationState: vars.enable ? "active" : "disabled",
        enabled: vars.enable,
      }),
    onSuccess: (_res, vars) => {
      void invalidateSources();
      toast.show({
        title: vars.enable
          ? `'${vars.repo.repoFullName}' 저장소를 활성화했어요.`
          : `'${vars.repo.repoFullName}' 저장소를 비활성화했어요.`,
        color: vars.enable ? "success" : "neutral",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "저장소 상태를 변경하지 못했어요.",
        color: "danger",
      });
    },
  });

  const syncRepoMutation = useMutation({
    mutationFn: (vars: { connId: string; repoId: string; repoFullName: string }) =>
      fellowApi.builder.sources.syncRepo(vars.connId, vars.repoId),
    onSuccess: (res) => {
      void invalidateSources();
      toast.show({
        title: `'${res.repoFullName}' 동기화를 완료했어요 (${formatShortSha(res.commitSha) ?? "최신"}).`,
        color: res.warnings.length > 0 ? "warning" : "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "동기화에 실패했어요.",
        color: "danger",
      });
    },
  });

  const addPublicEntryMutation = useMutation({
    mutationFn: (entry: PublicIndexEntrySummary) =>
      fellowApi.builder.sources.addPublicSource({
        repoUrl: entry.repoUrl,
        sourceKind: "repo",
        name: entry.title,
        gitRef: entry.gitRef,
      }),
    onSuccess: (res) => {
      void invalidateSources();
      toast.show({
        title: `'${res.source.name}' 플러그인 저장소를 연결했어요.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "인덱스 항목을 연결하지 못했어요.",
        color: "danger",
      });
    },
  });

  const addPublicMutation = useMutation({
    mutationFn: () => {
      const trimmed = publicUrl.trim();
      if (!trimmed) {
        throw new Error("공개 Git 저장소 URL을 입력해 주세요.");
      }
      if (!/^https?:\/\//i.test(trimmed)) {
        throw new Error("http:// 또는 https://로 시작하는 공개 Git URL을 입력해 주세요.");
      }
      return fellowApi.builder.sources.addPublicSource({
        repoUrl: trimmed,
        sourceKind: publicKind,
      });
    },
    onSuccess: (res) => {
      void invalidateSources();
      setPublicUrl("");
      setPublicError(null);
      toast.show({
        title:
          publicKind === "index"
            ? `'${res.source.name}' 공개 인덱스 구독을 추가했어요.`
            : `'${res.source.name}' 공개 저장소를 연결했어요.`,
        color: "success",
      });
    },
    onError: (err) => {
      setPublicError(
        err instanceof ProblemDetailsError
          ? err.message
          : err instanceof Error
            ? err.message
            : "공개 소스를 추가하지 못했어요.",
      );
    },
  });

  const syncPublicMutation = useMutation({
    mutationFn: (slug: string) => fellowApi.builder.sources.syncPublicSource(slug),
    onSuccess: (res) => {
      void invalidateSources();
      toast.show({
        title: `'${res.slug}' 동기화를 완료했어요 (${res.importedCount}개 반영).`,
        color: res.warnings.length > 0 ? "warning" : "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "공개 소스 동기화에 실패했어요.",
        color: "danger",
      });
    },
  });

  const removePublicMutation = useMutation({
    mutationFn: (slug: string) => fellowApi.builder.sources.removePublicSource(slug),
    onSuccess: () => {
      void invalidateSources();
      setDeletePublicTarget(null);
      toast.show({ title: "공개 소스 구독을 제거했어요.", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "공개 소스 제거에 실패했어요.",
        color: "danger",
      });
    },
  });

  const filterRepos = (repos: readonly GitConnectionRepoView[]) => {
    if (repoFilter === "all") return repos;
    return repos.filter((repo) => getRepoActivationState(repo) === repoFilter);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface">
      <BuilderMobileHeader />

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[820px] mx-auto px-4 md:px-6 py-6 md:py-8 pb-24 md:pb-12 flex flex-col gap-8">
          {!canViewSources ? (
            <div className="py-12">
              <FellowEmptyState
                kind="empty"
                title="소스 연결 조회 권한이 없어요"
                description="Git 호스팅 연결 상태와 공개 소스 목록은 빌더(apps.publish) 또는 관리자(apps.approve) 권한이 있는 멤버만 열람할 수 있어요."
                actions={
                  <Button
                    variant="outlined"
                    size="m"
                    render={<Link to="/builder/docs/local-agents" />}
                  >
                    빌더 가이드 보기
                  </Button>
                }
              />
            </div>
          ) : (
            <>
          {/* 상단 헤더 */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-[20px] leading-[26px] font-semibold tracking-[-0.025em] text-normal m-0">
                소스 연결
              </h1>
              <p className="text-[13px] text-quiet m-0 mt-1 break-keep">
                Git 저장소를 플러그인의 단일 원본으로 연결합니다. 기본 5분 자동 폴링 · 선택형 웹훅 · 수동 동기화를 지원해요.
              </p>
            </div>
            {canManage ? (
              <Button
                color="brand"
                size="m"
                start={<Icon name="plus" size={14} />}
                onClick={() => {
                  setEditingConn(null);
                  setConnDialogOpen(true);
                }}
              >
                Git 호스팅 연결
              </Button>
            ) : (
              <Badge color="neutral" variant="filled" size="s">
                읽기 전용
              </Badge>
            )}
          </div>

          {!canManage ? (
            <Callout color="info" size="s">
              <p className="m-0 text-[12.5px]">
                연결 상태와 진단 내역을 열람할 수 있습니다. 호스팅 추가·토큰 변경·저장소 활성화는 관리자(앱 승인 권한)만 실행할 수 있어요.
              </p>
            </Callout>
          ) : null}

          {/* 1회성 웹훅 시크릿 표시 */}
          {issuedWebhook ? (
            <div className="flex flex-col gap-2">
              <Callout color="success" size="s">
                <div className="flex items-center justify-between gap-3">
                  <strong className="text-[13px]">
                    &lsquo;{issuedWebhook.name}&rsquo; 웹훅 시크릿이 발급되었어요
                  </strong>
                  <Button variant="plain" size="xs" onClick={() => setIssuedWebhook(null)}>
                    닫기
                  </Button>
                </div>
                <p className="text-[12.5px] m-0 mt-0.5">
                  시크릿 원문은 보안을 위해 지금 1회만 표시됩니다. 필요하면 호스팅 웹훅 설정에 등록해 주세요.
                </p>
              </Callout>
              <CodeSnippet
                title="웹훅 URL · Secret (선택 사항)"
                code={`WEBHOOK_URL=${issuedWebhook.webhookUrl}\nWEBHOOK_SECRET=${issuedWebhook.webhookSecret}`}
              />
            </div>
          ) : null}

          {sourcesQuery.isLoading ? (
            <div className="py-16 flex items-center justify-center">
              <Spinner label="소스 연결 상태 불러오는 중" />
            </div>
          ) : sourcesQuery.isError ? (
            <FellowEmptyState
              kind="error"
              title="소스 연결 정보를 불러오지 못했어요"
              description="잠시 후 다시 시도해 주세요."
              actions={
                <Button variant="outlined" size="m" onClick={() => void sourcesQuery.refetch()}>
                  다시 시도
                </Button>
              }
            />
          ) : (
            <>
              {/* 섹션 1: Git 호스팅 1:N 연결 + 후보 저장소 */}
              <section className="flex flex-col gap-4" aria-label="Git 호스팅 연결">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[14.5px] font-semibold text-normal m-0">
                    Git 호스팅 연결 ({connections.length})
                  </h2>
                  {connections.length > 0 ? (
                    <SegmentedControl
                      label="저장소 상태 필터"
                      size="xs"
                      fit="content"
                      value={repoFilter}
                      onValueChange={(next) => setRepoFilter(next as RepoFilter)}
                      options={[
                        { value: "all", label: "전체" },
                        { value: "candidate", label: "후보" },
                        { value: "active", label: "활성" },
                        { value: "disabled", label: "비활성" },
                      ]}
                    />
                  ) : null}
                </div>

                {connections.length === 0 ? (
                  <div className="py-8 border-t border-b border-surface">
                    <FellowEmptyState
                      size="s"
                      kind="empty"
                      title="아직 연결된 Git 호스팅이 없어요"
                      description="GitHub · GitLab · Gitea 읽기 전용 토큰을 연결하고 .fellow-plugin/plugin.json 또는 .fellow-plugin/marketplace.json이 있는 저장소를 활성화해 보세요."
                      actions={
                        canManage ? (
                          <Button
                            color="brand"
                            size="m"
                            onClick={() => {
                              setEditingConn(null);
                              setConnDialogOpen(true);
                            }}
                          >
                            첫 Git 호스팅 연결
                          </Button>
                        ) : undefined
                      }
                    />
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    {connections.map((conn) => {
                      const visibleRepos = filterRepos(conn.repos);
                      const candidateCount = conn.repos.filter(
                        (r) => getRepoActivationState(r) === "candidate",
                      ).length;
                      const activeCount = conn.repos.filter(
                        (r) => getRepoActivationState(r) === "active",
                      ).length;
                      const scanningThis =
                        scanMutation.isPending && scanMutation.variables === conn.id;

                      return (
                        <article
                          key={conn.id}
                          className="rounded-box border border-surface bg-surface-raised/40 overflow-hidden"
                        >
                          {/* 연결 헤더 */}
                          <div className="px-4 py-3.5 flex flex-wrap items-start justify-between gap-3 border-b border-surface">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge color="neutral" variant="filled" size="xs">
                                  {PROVIDER_LABELS[conn.provider]}
                                </Badge>
                                <h3 className="text-[14px] font-semibold text-normal m-0 truncate">
                                  {conn.name}
                                </h3>
                                {conn.allowPrivateNetwork ? (
                                  <Badge color="warning" variant="outlined" size="xs">
                                    사설망 허용
                                  </Badge>
                                ) : null}
                                <span
                                  className={`inline-flex items-center gap-1 text-[11.5px] ${
                                    conn.enabled ? "text-success-on-quiet" : "text-quiet"
                                  }`}
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full"
                                    style={{
                                      backgroundColor: conn.enabled
                                        ? "var(--hkui-sys-color-success-fill-loud)"
                                        : "var(--hkui-sys-color-text-quiet)",
                                    }}
                                  />
                                  {conn.enabled ? "연결됨" : "중지됨"}
                                </span>
                              </div>
                              <p className="text-[12px] font-mono text-quiet m-0 mt-1 truncate">
                                {conn.baseUrl} · 토큰 {conn.tokenHint}
                                {conn.verifiedAccount ? ` · 계정 ${conn.verifiedAccount}` : ""}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-quiet mt-1">
                                <span>{formatPollInterval(conn.pollIntervalSeconds)}</span>
                                <span>활성 {activeCount} · 후보 {candidateCount}</span>
                                <span>웹훅 시크릿 {conn.webhookSecretHint}</span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <Button
                                variant="plain"
                                size="xs"
                                start={<Icon name="copy" size={13} />}
                                onClick={() => void copyText(conn.webhookUrl, "Webhook URL을")}
                              >
                                Webhook URL
                              </Button>
                              {canManage ? (
                                <>
                                  <Button
                                    variant="plain"
                                    size="xs"
                                    disabled={rotateWebhookMutation.isPending}
                                    onClick={() => rotateWebhookMutation.mutate(conn)}
                                  >
                                    시크릿 재발급
                                  </Button>
                                  <Button
                                    variant="outlined"
                                    size="xs"
                                    loading={scanningThis}
                                    start={<Icon name="search" size={13} />}
                                    onClick={() => scanMutation.mutate(conn.id)}
                                  >
                                    저장소 스캔
                                  </Button>
                                  <Button
                                    variant="plain"
                                    size="xs"
                                    onClick={() => {
                                      setEditingConn(conn);
                                      setConnDialogOpen(true);
                                    }}
                                  >
                                    수정
                                  </Button>
                                  <Button
                                    variant="plain"
                                    size="xs"
                                    color="danger"
                                    onClick={() => setDeleteConnTarget(conn)}
                                  >
                                    삭제
                                  </Button>
                                </>
                              ) : null}
                            </div>
                          </div>

                          {conn.lastError ? (
                            <div className="px-4 py-2.5 border-b border-surface">
                              <Callout color="danger" size="s">
                                <p className="m-0 text-[12px]">{conn.lastError}</p>
                              </Callout>
                            </div>
                          ) : null}

                          {/* 저장소 목록 */}
                          {visibleRepos.length === 0 ? (
                            <div className="px-4 py-6 text-center text-[12.5px] text-quiet">
                              {conn.repos.length === 0
                                ? "아직 감지된 후보 저장소가 없어요. '저장소 스캔'을 눌러 .fellow-plugin/plugin.json 또는 .fellow-plugin/marketplace.json이 있는 저장소를 찾아보세요."
                                : "선택한 상태에 해당하는 저장소가 없어요."}
                            </div>
                          ) : (
                            <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
                              {visibleRepos.map((repo) => {
                                const state = getRepoActivationState(repo);
                                const isActive = state === "active";
                                const isCandidate = state === "candidate";
                                const diagCounts = countDiagnosticsBySeverity(repo.diagnostics);
                                const diagKey = `repo:${repo.id}`;
                                const diagExpanded = expandedDiagKey === diagKey;
                                const shortSha = formatShortSha(repo.lastSyncedCommit);
                                const syncingThis =
                                  syncRepoMutation.isPending &&
                                  syncRepoMutation.variables?.repoId === repo.id;
                                const togglingThis =
                                  toggleRepoMutation.isPending &&
                                  toggleRepoMutation.variables?.repo.id === repo.id;

                                return (
                                  <div key={repo.id} className="px-4 py-3 flex flex-col gap-2">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                          <a
                                            href={repo.webUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="text-[13px] font-semibold text-normal hover:underline truncate"
                                          >
                                            {repo.repoFullName}
                                          </a>
                                          <Badge
                                            color={
                                              isActive
                                                ? "success"
                                                : isCandidate
                                                  ? "info"
                                                  : "neutral"
                                            }
                                            variant="filled"
                                            size="xs"
                                          >
                                            {isActive
                                              ? "활성"
                                              : isCandidate
                                                ? "후보"
                                                : "비활성"}
                                          </Badge>
                                          {repo.isPrivate ? (
                                            <Badge color="neutral" variant="outlined" size="xs">
                                              비공개
                                            </Badge>
                                          ) : null}
                                          {typeof repo.pluginCount === "number" && repo.pluginCount > 0 ? (
                                            <Badge color="neutral" variant="filled" size="xs" className="tabular-nums">
                                              플러그인 {repo.pluginCount}개
                                            </Badge>
                                          ) : null}
                                          {diagCounts.total > 0 ? (
                                            <Button
                                              variant="plain"
                                              size="xs"
                                              className="!h-5 !px-1.5"
                                              onClick={() =>
                                                setExpandedDiagKey(diagExpanded ? null : diagKey)
                                              }
                                            >
                                              <Badge
                                                color={
                                                  diagCounts.error > 0
                                                    ? "danger"
                                                    : diagCounts.warning > 0
                                                      ? "warning"
                                                      : "info"
                                                }
                                                variant="filled"
                                                size="xs"
                                                className="tabular-nums"
                                              >
                                                진단 {diagCounts.total}
                                              </Badge>
                                            </Button>
                                          ) : null}
                                        </div>

                                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                          {(repo.detectedManifests ?? []).map((m, idx) => (
                                            <Badge
                                              key={`${m.path}-${idx}`}
                                              color="neutral"
                                              variant="outlined"
                                              size="xs"
                                              shape="rounded"
                                              className="font-mono"
                                            >
                                              {formatManifestBadgeLabel(m.path, m.kind)}
                                            </Badge>
                                          ))}
                                          <span className="text-[11.5px] font-mono text-quiet">
                                            {repo.defaultBranch}
                                            {shortSha ? ` · ${shortSha}` : ""}
                                          </span>
                                          {repo.lastSyncedAt ? (
                                            <span className="text-[11.5px] text-quiet">
                                              · {formatRelativeDate(repo.lastSyncedAt)}
                                            </span>
                                          ) : null}
                                        </div>

                                        {repo.lastSyncError ? (
                                          <p className="text-[12px] text-danger m-0 mt-1">
                                            {repo.lastSyncError}
                                          </p>
                                        ) : null}
                                      </div>

                                      {canManage ? (
                                        <div className="flex items-center gap-2 shrink-0">
                                          {isActive ? (
                                            <Button
                                              variant="outlined"
                                              size="xs"
                                              loading={syncingThis}
                                              start={<Icon name="refresh" size={13} />}
                                              onClick={() =>
                                                syncRepoMutation.mutate({
                                                  connId: conn.id,
                                                  repoId: repo.id,
                                                  repoFullName: repo.repoFullName,
                                                })
                                              }
                                            >
                                              지금 동기화
                                            </Button>
                                          ) : null}
                                          <Switch
                                            aria-label={`${repo.repoFullName} 활성화`}
                                            checked={isActive}
                                            disabled={togglingThis}
                                            onChange={(e) =>
                                              toggleRepoMutation.mutate({
                                                connId: conn.id,
                                                repo,
                                                enable: e.target.checked,
                                              })
                                            }
                                          />
                                        </div>
                                      ) : null}
                                    </div>

                                    {diagExpanded && repo.diagnostics && repo.diagnostics.length > 0 ? (
                                      <div className="rounded-field bg-surface-lowered/70 p-3 flex flex-col gap-1.5 text-[12px]">
                                        {repo.diagnostics.map((diag, idx) => {
                                          const meta = getDiagnosticSeverityMeta(diag.severity);
                                          return (
                                            <div key={`${diag.code}-${idx}`} className="flex items-start gap-2">
                                              <Badge color={meta.color} variant="filled" size="xs" className="shrink-0">
                                                {meta.label}
                                              </Badge>
                                              <div className="min-w-0">
                                                <span className="text-normal">{diag.message}</span>
                                                {diag.path ? (
                                                  <span className="ml-1.5 font-mono text-quiet">
                                                    ({diag.path})
                                                  </span>
                                                ) : null}
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              <Divider />

              {/* 섹션 2: 무토큰 공개 URL 직접 연결 · 공개 인덱스 구독 */}
              <section className="flex flex-col gap-4" aria-label="공개 URL 및 인덱스 구독">
                <div>
                  <h2 className="text-[14.5px] font-semibold text-normal m-0">
                    공개 URL 직접 연결 · 공개 인덱스 구독
                  </h2>
                  <p className="text-[12.5px] text-quiet m-0 mt-1">
                    토큰 없이 .fellow-plugin/plugin.json이 있는 공개 Git 저장소 1개를 연결하거나, .fellow-plugin/marketplace.json 공개 인덱스 저장소를 구독합니다.
                  </p>
                </div>

                {canManage ? (
                  <form
                    noValidate
                    className="flex flex-col sm:flex-row sm:items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setPublicError(null);
                      addPublicMutation.mutate();
                    }}
                  >
                    <div className="sm:w-[176px] shrink-0">
                      <Select
                        variant="filled"
                        size="m"
                        aria-label="공개 소스 유형"
                        value={publicKind}
                        onChange={(e) => setPublicKind(e.target.value as PublicSourceKind)}
                      >
                        <option value="repo">단일 플러그인 저장소</option>
                        <option value="index">공개 인덱스 (.fellow-plugin/marketplace.json)</option>
                      </Select>
                    </div>
                    <div className="flex-1 min-w-0">
                      <TextField
                        type="url"
                        variant="filled"
                        size="m"
                        value={publicUrl}
                        onChange={(e) => {
                          setPublicUrl(e.target.value);
                          if (publicError) setPublicError(null);
                        }}
                        placeholder="https://github.com/org/public-plugin.git"
                        aria-label="공개 Git 저장소 URL"
                        start={<Icon name="link" size={15} className="text-quiet" />}
                      />
                    </div>
                    <Button
                      type="submit"
                      variant="outlined"
                      size="m"
                      loading={addPublicMutation.isPending}
                      className="shrink-0"
                    >
                      추가
                    </Button>
                  </form>
                ) : null}

                {publicError ? (
                  <Callout color="danger" size="s">
                    <p className="m-0 text-[12.5px]">{publicError}</p>
                  </Callout>
                ) : null}

                {publicSources.length === 0 ? (
                  <div className="py-6 border-t border-b border-surface text-center text-[12.5px] text-quiet">
                    구독 중인 공개 저장소나 인덱스가 없어요.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--hkui-sys-color-surface-border)] border-t border-b border-surface">
                    {publicSources.map((src) => {
                      const isIndex = src.sourceKind === "index";
                      const diagCounts = countDiagnosticsBySeverity(src.diagnostics);
                      const diagKey = `pub:${src.slug}`;
                      const diagExpanded = expandedDiagKey === diagKey;
                      const shortSha = formatShortSha(src.lastSyncedCommit);
                      const syncingThis =
                        syncPublicMutation.isPending && syncPublicMutation.variables === src.slug;

                      return (
                        <div key={src.id} className="py-3.5 flex flex-col gap-2">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[13.5px] font-semibold text-normal truncate">
                                  {src.name}
                                </span>
                                <Badge color={isIndex ? "info" : "neutral"} variant="filled" size="xs">
                                  {isIndex ? "공개 인덱스" : "단일 저장소"}
                                </Badge>
                                {isIndex && src.subscribedEntries && src.subscribedEntries.length > 0 ? (
                                  <Button
                                    variant="plain"
                                    size="xs"
                                    className="!h-5 !px-1.5"
                                    onClick={() =>
                                      setExpandedIndexSlug(
                                        expandedIndexSlug === src.slug ? null : src.slug,
                                      )
                                    }
                                  >
                                    <Badge color="neutral" variant="outlined" size="xs" className="tabular-nums">
                                      항목 {src.subscribedEntries.length}개 {expandedIndexSlug === src.slug ? "접기" : "보기"}
                                    </Badge>
                                  </Button>
                                ) : null}
                                {diagCounts.total > 0 ? (
                                  <Button
                                    variant="plain"
                                    size="xs"
                                    className="!h-5 !px-1.5"
                                    onClick={() =>
                                      setExpandedDiagKey(diagExpanded ? null : diagKey)
                                    }
                                  >
                                    <Badge
                                      color={
                                        diagCounts.error > 0
                                          ? "danger"
                                          : diagCounts.warning > 0
                                            ? "warning"
                                            : "info"
                                      }
                                      variant="filled"
                                      size="xs"
                                      className="tabular-nums"
                                    >
                                      진단 {diagCounts.total}
                                    </Badge>
                                  </Button>
                                ) : null}
                              </div>
                              <p className="text-[12px] font-mono text-quiet m-0 mt-0.5 truncate">
                                {src.repoUrl} · {src.gitRef}
                                {shortSha ? ` · ${shortSha}` : ""}
                              </p>
                              <p className="text-[11.5px] text-quiet m-0 mt-0.5">
                                {formatPollInterval(src.pollIntervalSeconds)}
                                {src.lastSyncedAt ? ` · 최근 동기화 ${formatRelativeDate(src.lastSyncedAt)}` : ""}
                              </p>
                              {src.lastSyncError ? (
                                <p className="text-[12px] text-danger m-0 mt-1">
                                  {src.lastSyncError}
                                </p>
                              ) : null}
                            </div>

                            {canManage ? (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <Button
                                  variant="outlined"
                                  size="xs"
                                  loading={syncingThis}
                                  start={<Icon name="refresh" size={13} />}
                                  onClick={() => syncPublicMutation.mutate(src.slug)}
                                >
                                  지금 동기화
                                </Button>
                                <Button
                                  variant="plain"
                                  size="xs"
                                  color="danger"
                                  onClick={() => setDeletePublicTarget(src)}
                                >
                                  제거
                                </Button>
                              </div>
                            ) : null}
                          </div>

                          {isIndex && expandedIndexSlug === src.slug && src.subscribedEntries.length > 0 ? (
                            <div className="rounded-field border border-surface bg-surface-raised/50 divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
                              {src.subscribedEntries
                                .map((raw) => normalizeIndexEntry(raw as Record<string, unknown>))
                                .filter((entry): entry is PublicIndexEntrySummary => Boolean(entry))
                                .map((entry) => {
                                  const alreadyConnected = publicSources.some(
                                    (s) =>
                                      s.sourceKind !== "index" &&
                                      s.repoUrl.replace(/\.git$/i, "").toLowerCase() ===
                                        entry.repoUrl.replace(/\.git$/i, "").toLowerCase(),
                                  );
                                  const connectingThis =
                                    addPublicEntryMutation.isPending &&
                                    addPublicEntryMutation.variables?.repoUrl === entry.repoUrl;
                                  return (
                                    <div
                                      key={`${src.slug}-${entry.slug}-${entry.repoUrl}`}
                                      className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="text-[12.5px] font-semibold text-normal truncate">
                                            {entry.title}
                                          </span>
                                          <span className="text-[11px] font-mono text-quiet">
                                            {entry.slug}
                                          </span>
                                        </div>
                                        {entry.description ? (
                                          <p className="text-[12px] text-quiet m-0 mt-0.5 truncate">
                                            {entry.description}
                                          </p>
                                        ) : null}
                                        <p className="text-[11px] font-mono text-quiet m-0 mt-0.5 truncate">
                                          {entry.repoUrl}
                                          {entry.gitRef ? ` · ${entry.gitRef}` : ""}
                                        </p>
                                      </div>
                                      {canManage ? (
                                        alreadyConnected ? (
                                          <Badge color="success" variant="filled" size="xs" className="shrink-0">
                                            연결됨
                                          </Badge>
                                        ) : (
                                          <Button
                                            variant="outlined"
                                            size="xs"
                                            loading={connectingThis}
                                            className="shrink-0"
                                            onClick={() => addPublicEntryMutation.mutate(entry)}
                                          >
                                            추가
                                          </Button>
                                        )
                                      ) : null}
                                    </div>
                                  );
                                })}
                            </div>
                          ) : null}

                          {diagExpanded && src.diagnostics && src.diagnostics.length > 0 ? (
                            <div className="rounded-field bg-surface-lowered/70 p-3 flex flex-col gap-1.5 text-[12px]">
                              {src.diagnostics.map((diag, idx) => {
                                const meta = getDiagnosticSeverityMeta(diag.severity);
                                return (
                                  <div key={`${diag.code}-${idx}`} className="flex items-start gap-2">
                                    <Badge color={meta.color} variant="filled" size="xs" className="shrink-0">
                                      {meta.label}
                                    </Badge>
                                    <div className="min-w-0">
                                      <span className="text-normal">{diag.message}</span>
                                      {diag.path ? (
                                        <span className="ml-1.5 font-mono text-quiet">
                                          ({diag.path})
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
            </>
          )}
        </div>
      </div>

      <GitConnectionDialog
        key={editingConn?.id ?? (connDialogOpen ? "new" : "closed")}
        open={connDialogOpen}
        editingConnection={editingConn}
        onClose={() => {
          setConnDialogOpen(false);
          setEditingConn(null);
        }}
        onCreated={(created) => {
          setIssuedWebhook({
            name: created.connection.name,
            webhookUrl: created.connection.webhookUrl,
            webhookSecret: created.webhookSecret,
          });
        }}
      />

      <DestructiveConfirmDialog
        open={deleteConnTarget !== null}
        title={
          deleteConnTarget
            ? `'${deleteConnTarget.name}' Git 연결을 삭제할까요?`
            : "Git 연결 삭제"
        }
        description="연결만 제거되며, 이미 동기화된 플러그인과 OAuth·에이전트 연결은 삭제되지 않고 '연결 끊김' 경고만 표시됩니다."
        confirmWord="삭제"
        confirmLabel="연결 삭제"
        busy={deleteConnMutation.isPending}
        onConfirm={() => {
          if (deleteConnTarget) deleteConnMutation.mutate(deleteConnTarget.id);
        }}
        onClose={() => setDeleteConnTarget(null)}
      />

      <DestructiveConfirmDialog
        open={deletePublicTarget !== null}
        title={
          deletePublicTarget
            ? `'${deletePublicTarget.name}' 구독을 제거할까요?`
            : "공개 소스 제거"
        }
        description="자동 동기화가 중단됩니다. 이미 설치된 플러그인은 기존 상태로 유지됩니다."
        confirmWord="삭제"
        confirmLabel="구독 제거"
        busy={removePublicMutation.isPending}
        onConfirm={() => {
          if (deletePublicTarget) removePublicMutation.mutate(deletePublicTarget.slug);
        }}
        onClose={() => setDeletePublicTarget(null)}
      />
    </div>
  );
}

import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Field,
  FieldGroup,
  ModalDialog,
  SegmentedControl,
  Spinner,
  Switch,
  Table,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  FeedSourceView,
  GitAuthMethod,
  GitConnectionRepoView,
  GitConnectionView,
  GitProvider,
  RemoteGitRepositoryItem,
  VerifyGitConnectionResultView,
} from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { FormStepFooter, FormStepper } from "@/shared/ui/form-stepper";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { FlatSection } from "@/shared/ui/layout/settings-page";
import { StatusDotBadge } from "@/shared/ui/status-badge";
import { TableRowMenu } from "@/shared/ui/table-controls";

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

const PROVIDER_META: Record<
  GitProvider,
  {
    label: string;
    short: string;
    defaultBaseUrl: string;
    urlPlaceholder: string;
    tokenGuide: string;
    desc: string;
  }
> = {
  github: {
    label: "GitHub",
    short: "GH",
    defaultBaseUrl: "https://api.github.com",
    urlPlaceholder: "https://api.github.com 또는 https://github.company.com/api/v3",
    tokenGuide: "Fine-grained PAT(Contents Read) 또는 GitHub App 설치 토큰",
    desc: "클라우드 · Enterprise Server (PAT · App)",
  },
  gitlab: {
    label: "GitLab",
    short: "GL",
    defaultBaseUrl: "https://gitlab.com",
    urlPlaceholder: "https://gitlab.com 또는 https://gitlab.company.internal",
    tokenGuide: "Project/Group/Personal Token (read_api, read_repository)",
    desc: "클라우드 · 사내 셀프호스트",
  },
  gitea: {
    label: "Gitea",
    short: "GT",
    defaultBaseUrl: "",
    urlPlaceholder: "https://git.company.com",
    tokenGuide: "Access Token (read:repository, read:user)",
    desc: "사내 경량 셀프호스트 Git",
  },
};

const WIZARD_STEPS = [
  { id: "auth", label: "호스팅 · 인증 검증" },
  { id: "repos", label: "저장소 선택 · 웹훅" },
] as const;

const SYNC_STATUS_LABELS: Record<GitConnectionRepoView["lastSyncStatus"], string> = {
  idle: "대기",
  syncing: "동기화 중",
  success: "동기화됨",
  failed: "실패",
};

function AdminGitPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const wizardDialogRef = useRef<HTMLDialogElement>(null);
  const browseDialogRef = useRef<HTMLDialogElement>(null);
  const feedDialogRef = useRef<HTMLDialogElement>(null);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, string>>({});

  // Kaneo식 2단계 연결 마법사 상태
  const [wizardStep, setWizardStep] = useState(0);
  const [editingConn, setEditingConn] = useState<GitConnectionView | null>(null);
  const [createdConnId, setCreatedConnId] = useState<string | null>(null);
  const [createdWebhookUrl, setCreatedWebhookUrl] = useState<string | null>(null);
  const [createdWebhookSecret, setCreatedWebhookSecret] = useState<string | null>(null);
  const [provider, setProvider] = useState<GitProvider>("github");
  const [authMethod, setAuthMethod] = useState<GitAuthMethod>("pat");
  const [connName, setConnName] = useState("");
  const [baseUrl, setBaseUrl] = useState(PROVIDER_META.github.defaultBaseUrl);
  const [token, setToken] = useState("");
  const [allowPrivateNetwork, setAllowPrivateNetwork] = useState(false);
  const [appId, setAppId] = useState("");
  const [installationId, setInstallationId] = useState("");
  const [pollIntervalSeconds, setPollIntervalSeconds] = useState("300");
  const [verifyResult, setVerifyResult] = useState<VerifyGitConnectionResultView | null>(null);
  const [wizardError, setWizardError] = useState<string | null>(null);

  // Browse 피커 상태 (독립 모달 + 마법사 2단계 공용)
  const [browseTargetConn, setBrowseTargetConn] = useState<GitConnectionView | null>(null);
  const [browseSearch, setBrowseSearch] = useState("");
  const debouncedBrowseSearch = useDebouncedValue(browseSearch, 250);
  const [manualRepoName, setManualRepoName] = useState("");
  const [manualCloneUrl, setManualCloneUrl] = useState("");
  const [manualBranch, setManualBranch] = useState("main");

  // 삭제 확인 상태
  const [pendingDeleteConn, setPendingDeleteConn] = useState<GitConnectionView | null>(null);
  const [pendingDeleteRepo, setPendingDeleteRepo] = useState<{
    connId: string;
    repo: GitConnectionRepoView;
  } | null>(null);
  const [pendingDeleteFeed, setPendingDeleteFeed] = useState<FeedSourceView | null>(null);

  // 공개 스킬 피드 추가 모달 상태
  const [feedSlug, setFeedSlug] = useState("");
  const [feedName, setFeedName] = useState("");
  const [feedRepoUrl, setFeedRepoUrl] = useState("https://github.com/example-org/skills.git");
  const [feedRef, setFeedRef] = useState("main");
  const [feedPaths, setFeedPaths] = useState("skills, .agents/skills");
  const [feedError, setFeedError] = useState<string | null>(null);

  const connectionsQuery = useQuery({
    queryKey: coworkQueryKeys.gitConnections,
    queryFn: () => coworkApi.git.listConnections(),
  });

  const feedsQuery = useQuery({
    queryKey: coworkQueryKeys.feedSources,
    queryFn: () => coworkApi.catalog.listFeeds(),
  });

  const activeBrowseConnId =
    browseTargetConn?.id ?? (wizardStep === 1 ? createdConnId : null);

  const remoteReposQuery = useQuery({
    queryKey: ["admin", "git", "remote-repos", activeBrowseConnId, debouncedBrowseSearch],
    queryFn: () =>
      coworkApi.git.browseRemoteRepos(activeBrowseConnId!, {
        q: debouncedBrowseSearch.trim() || undefined,
        page: 1,
        perPage: 30,
      }),
    enabled: Boolean(activeBrowseConnId),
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
    setCreatedConnId(null);
    setCreatedWebhookUrl(null);
    setCreatedWebhookSecret(null);
    setWizardStep(0);
    setProvider("github");
    setAuthMethod("pat");
    setConnName("");
    setBaseUrl(PROVIDER_META.github.defaultBaseUrl);
    setToken("");
    setAllowPrivateNetwork(false);
    setAppId("");
    setInstallationId("");
    setPollIntervalSeconds("300");
    setVerifyResult(null);
    setWizardError(null);
    setBrowseSearch("");
    wizardDialogRef.current?.showModal();
  };

  const openEditConnection = (conn: GitConnectionView) => {
    setEditingConn(conn);
    setCreatedConnId(conn.id);
    setCreatedWebhookUrl(conn.webhookUrl);
    setCreatedWebhookSecret(null);
    setWizardStep(0);
    setProvider(conn.provider);
    setAuthMethod(conn.authMethod);
    setConnName(conn.name);
    setBaseUrl(conn.baseUrl);
    setToken("");
    setAllowPrivateNetwork(conn.allowPrivateNetwork);
    setAppId(conn.appId ?? "");
    setInstallationId(conn.installationId ?? "");
    setPollIntervalSeconds(String(conn.pollIntervalSeconds));
    setVerifyResult(null);
    setWizardError(null);
    wizardDialogRef.current?.showModal();
  };

  const openBrowseModal = (conn: GitConnectionView) => {
    setBrowseTargetConn(conn);
    setBrowseSearch("");
    setManualRepoName("");
    setManualCloneUrl("");
    setManualBranch("main");
    browseDialogRef.current?.showModal();
  };

  const verifyMutation = useMutation({
    mutationFn: () =>
      coworkApi.git.verifyConnection({
        provider,
        authMethod,
        baseUrl: baseUrl.trim() || undefined,
        token: token.trim(),
        allowPrivateNetwork,
      }),
    onSuccess: (res) => {
      setVerifyResult(res);
      setWizardError(null);
    },
    onError: (err) => {
      setVerifyResult({
        ok: false,
        account: null,
        apiHint: null,
        errorMessage:
          err instanceof ProblemDetailsError ? err.message : "연결 검증 요청에 실패했습니다.",
      });
    },
  });

  const createConnMutation = useMutation({
    mutationFn: () =>
      coworkApi.git.createConnection({
        name: connName.trim(),
        provider,
        authMethod,
        baseUrl: baseUrl.trim() || undefined,
        token: token.trim(),
        allowPrivateNetwork,
        appId: authMethod === "github_app" ? appId.trim() || null : null,
        installationId: authMethod === "github_app" ? installationId.trim() || null : null,
        pollIntervalSeconds: Number.parseInt(pollIntervalSeconds, 10) || 300,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.gitConnections });
      setCreatedConnId(created.connection.id);
      setCreatedWebhookUrl(created.connection.webhookUrl);
      setCreatedWebhookSecret(created.webhookSecret);
      setRevealedSecrets((prev) => ({
        ...prev,
        [created.connection.id]: created.webhookSecret,
      }));
      setExpandedIds((prev) => new Set(prev).add(created.connection.id));
      setWizardStep(1);
      setWizardError(null);
      toast.show({
        title: `'${created.connection.name}' 연결을 생성했습니다.`,
        description: "이제 추적할 저장소를 선택하고 웹훅을 설정하세요.",
        color: "success",
      });
    },
    onError: (err) => {
      setWizardError(
        err instanceof ProblemDetailsError ? err.message : "Git 연결 생성에 실패했습니다.",
      );
    },
  });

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
      setWizardError(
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
    mutationFn: (params: {
      connectionId: string;
      repoFullName: string;
      cloneUrl: string;
      webUrl?: string;
      defaultBranch?: string;
      isPrivate?: boolean;
    }) =>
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

  // 공개 스킬 피드(Haekii 공식 스킬 포함) 뮤테이션
  const toggleFeedMutation = useMutation({
    mutationFn: ({ slug, enabled }: { slug: string; enabled: boolean }) =>
      coworkApi.catalog.toggleFeed(slug, enabled),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedSources });
      toast.show({
        title: `'${updated.name}' 피드를 ${updated.enabled ? "활성화" : "비활성화"}했습니다.`,
        color: "success",
      });
    },
  });

  const syncFeedMutation = useMutation({
    mutationFn: coworkApi.catalog.syncFeed,
    onSuccess: (res) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedSources }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      ]);
      toast.show({
        title: `'${res.sourceSlug}' 동기화 완료`,
        description: `수집 ${res.importedCount}건 · 건너뜀 ${res.skippedCount}건`,
        color: res.skippedCount > 0 ? "warning" : "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "공개 피드 동기화 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const createFeedMutation = useMutation({
    mutationFn: coworkApi.catalog.createFeed,
    onSuccess: (feed) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedSources });
      setFeedSlug("");
      setFeedName("");
      feedDialogRef.current?.close();
      toast.show({ title: `공개 피드 '${feed.name}'을 연결했습니다.`, color: "success" });
    },
    onError: (err) => {
      setFeedError(err instanceof ProblemDetailsError ? err.message : "피드 등록에 실패했습니다.");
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

  const handleWizardSubmit = (e: FormEvent) => {
    e.preventDefault();
    setWizardError(null);
    if (editingConn) {
      const normalizedNextUrl = baseUrl.trim().replace(/\/+$/, "");
      const normalizedPrevUrl = editingConn.baseUrl.trim().replace(/\/+$/, "");
      if (normalizedNextUrl !== normalizedPrevUrl && !token.trim()) {
        setWizardError(
          "서버 Base URL을 변경할 때는 보안을 위해 새 인증 토큰을 함께 입력해야 합니다.",
        );
        return;
      }
      updateConnMutation.mutate({
        id: editingConn.id,
        body: {
          name: connName.trim(),
          authMethod,
          baseUrl: baseUrl.trim() || undefined,
          token: token.trim() || undefined,
          allowPrivateNetwork,
          appId: authMethod === "github_app" ? appId.trim() || null : null,
          installationId: authMethod === "github_app" ? installationId.trim() || null : null,
          pollIntervalSeconds: Number.parseInt(pollIntervalSeconds, 10) || 300,
        },
      });
      return;
    }

    if (wizardStep === 0) {
      createConnMutation.mutate();
    } else {
      wizardDialogRef.current?.close();
    }
  };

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

  const handleManualAddRepo = (e: FormEvent, connectionId: string) => {
    e.preventDefault();
    if (!manualRepoName.trim() || !manualCloneUrl.trim()) return;
    addRepoMutation.mutate({
      connectionId,
      repoFullName: manualRepoName.trim(),
      cloneUrl: manualCloneUrl.trim(),
      defaultBranch: manualBranch.trim() || "main",
      isPrivate: true,
    });
    setManualRepoName("");
    setManualCloneUrl("");
  };

  const renderRemoteRepoPicker = (connectionId: string) => {
    const items = remoteReposQuery.data?.items ?? [];
    return (
      <div className="cowork-stack-s">
        <TextField
          variant="filled"
          size="s"
          aria-label="원격 저장소 검색"
          placeholder="저장소 이름으로 검색..."
          start={<Icon name="search" size={14} />}
          value={browseSearch}
          onChange={(e) => setBrowseSearch(e.target.value)}
        />

        {remoteReposQuery.isLoading ? (
          <div className="cowork-row" style={{ justifyContent: "center", padding: "24px 0" }}>
            <Spinner size="s" label="원격 저장소 불러오는 중" />
          </div>
        ) : remoteReposQuery.isError ? (
          <Callout color="warning" size="s">
            <p>
              원격 저장소 목록을 자동으로 불러오지 못했습니다. 아래 직접 입력으로 저장소를 추가할 수
              있습니다.
            </p>
          </Callout>
        ) : items.length === 0 ? (
          <div className="cowork-muted" style={{ padding: "12px 0", fontSize: "var(--hkui-sys-font-size-s)" }}>
            조건에 맞는 원격 저장소가 없습니다.
          </div>
        ) : (
          <div className="cowork-git-repo-picker-list">
            {items.map((repo: RemoteGitRepositoryItem) => (
              <div key={repo.repoFullName} className="cowork-git-repo-picker-row">
                <div className="cowork-git-repo-picker-meta">
                  <div className="cowork-row" style={{ gap: "6px" }}>
                    <span className="cowork-git-repo-picker-name cowork-mono">{repo.repoFullName}</span>
                    <Badge variant="outlined" size="xs">
                      {repo.defaultBranch}
                    </Badge>
                    {repo.isPrivate ? (
                      <Badge color="neutral" variant="filled" size="xs">
                        비공개
                      </Badge>
                    ) : null}
                  </div>
                  {repo.description ? (
                    <span className="cowork-git-repo-picker-desc">{repo.description}</span>
                  ) : null}
                </div>
                {repo.alreadyTracked ? (
                  <Badge color="success" variant="filled-outlined" size="xs">
                    추적 중
                  </Badge>
                ) : (
                  <Button
                    type="button"
                    size="xs"
                    color="brand"
                    variant="accent"
                    loading={
                      addRepoMutation.isPending &&
                      addRepoMutation.variables?.repoFullName === repo.repoFullName
                    }
                    onClick={() =>
                      addRepoMutation.mutate({
                        connectionId,
                        repoFullName: repo.repoFullName,
                        cloneUrl: repo.cloneUrl,
                        webUrl: repo.webUrl,
                        defaultBranch: repo.defaultBranch,
                        isPrivate: repo.isPrivate,
                      })
                    }
                  >
                    연결
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/git" },
        { label: "Git 연동" },
      ]}
      maxWidth={1040}
      description="사내 GitHub · GitLab · Gitea를 필요한 만큼 연결하면 스킬, 가이드, 인앱(cowork-app.json), 온톨로지를 자동으로 동기화합니다."
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          className="cowork-header-mobile-circle"
          aria-label="Git 호스팅 연결"
          title="Git 호스팅 연결"
          start={<Icon name="plus" size={18} />}
          onClick={openCreateWizard}
        >
          <span className="cowork-desktop-only">Git 호스팅 연결</span>
        </Button>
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
              {connections.map((conn) => {
                const expanded = expandedIds.has(conn.id);
                const meta = PROVIDER_META[conn.provider];
                const revealed = revealedSecrets[conn.id];

                return (
                  <div key={conn.id} className="cowork-git-accordion">
                    <div
                      className="cowork-git-accordion-head"
                      role="button"
                      tabIndex={0}
                      aria-expanded={expanded}
                      onClick={() => toggleExpand(conn.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          toggleExpand(conn.id);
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
                              color={
                                !conn.enabled
                                  ? "neutral"
                                  : conn.lastError
                                    ? "danger"
                                    : "success"
                              }
                            >
                              {!conn.enabled
                                ? "비활성"
                                : conn.lastError
                                  ? "오류"
                                  : conn.verifiedAccount ?? "연결됨"}
                            </StatusDotBadge>
                          </div>
                          <div className="cowork-git-accordion-sub">
                            <span className="cowork-mono">{conn.baseUrl}</span> · 추적 저장소{" "}
                            {conn.repos.length}개 · 토큰{" "}
                            <span className="cowork-mono">{conn.tokenHint}</span>
                          </div>
                        </div>
                      </div>

                      <div
                        className="cowork-git-accordion-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          type="button"
                          variant="filled"
                          size="xs"
                          start={<Icon name="folder" size={13} />}
                          onClick={() => openBrowseModal(conn)}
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
                              onSelect: () => openEditConnection(conn),
                            },
                            {
                              id: "rotate-wh",
                              label: "웹훅 시크릿 재발급",
                              icon: "lock",
                              onSelect: () => rotateSecretMutation.mutate(conn.id),
                            },
                            {
                              id: "toggle",
                              label: conn.enabled ? "연결 일시중지" : "연결 활성화",
                              icon: "sliders",
                              onSelect: () =>
                                updateConnMutation.mutate({
                                  id: conn.id,
                                  body: { enabled: !conn.enabled },
                                }),
                            },
                            "separator",
                            {
                              id: "delete",
                              label: "호스팅 연결 삭제",
                              icon: "trash",
                              danger: true,
                              onSelect: () => setPendingDeleteConn(conn),
                            },
                          ]}
                        />
                        <Icon
                          name={expanded ? "chevron-up" : "chevron-down"}
                          size={16}
                        />
                      </div>
                    </div>

                    {expanded ? (
                      <div className="cowork-git-accordion-body">
                        {/* 웹훅 URL · Secret 복사 영역 */}
                        <div className="cowork-git-webhook-bar">
                          <div className="cowork-stack-2xs" style={{ minWidth: 0 }}>
                            <div className="cowork-row" style={{ gap: "6px" }}>
                              <strong style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                                Webhook URL
                              </strong>
                              <span className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                                Push 이벤트 시 즉시 동기화 (방화벽 내부는 {conn.pollIntervalSeconds}초 주기 ETag 폴링)
                              </span>
                            </div>
                            <span className="cowork-git-webhook-url" title={conn.webhookUrl}>
                              {conn.webhookUrl}
                            </span>
                            {revealed ? (
                              <span className="cowork-git-webhook-url">
                                Secret (1회 표시): {revealed}
                              </span>
                            ) : (
                              <span className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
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
                              onClick={() => copyText(conn.webhookUrl, "Webhook URL")}
                            >
                              URL 복사
                            </Button>
                            {revealed ? (
                              <Button
                                type="button"
                                color="brand"
                                variant="accent"
                                size="xs"
                                start={<Icon name="copy" size={13} />}
                                onClick={() => copyText(revealed, "Webhook Secret")}
                              >
                                Secret 복사
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="plain"
                                size="xs"
                                loading={
                                  rotateSecretMutation.isPending &&
                                  rotateSecretMutation.variables === conn.id
                                }
                                onClick={() => rotateSecretMutation.mutate(conn.id)}
                              >
                                Secret 재발급
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* 추적 저장소 목록 */}
                        {conn.repos.length === 0 ? (
                          <div className="cowork-row-between" style={{ padding: "8px 0" }}>
                            <span className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-s)" }}>
                              아직 추적 중인 저장소가 없습니다. 저장소 찾기(Browse)로 추가하세요.
                            </span>
                            <Button
                              type="button"
                              size="xs"
                              color="brand"
                              variant="accent"
                              start={<Icon name="plus" size={13} />}
                              onClick={() => openBrowseModal(conn)}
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
                                            <span className="cowork-table-sub-code">
                                              {repo.defaultBranch}
                                            </span>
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
                                            <Link to="/catalog" search={{ tab: "apps" }}>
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
                                            {SYNC_STATUS_LABELS[repo.lastSyncStatus]}
                                          </StatusDotBadge>
                                          {repo.lastSyncError ? (
                                            <span
                                              className="cowork-table-sub"
                                              title={repo.lastSyncError}
                                            >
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
                                            loading={
                                              syncRepoMutation.isPending &&
                                              syncRepoMutation.variables === repo.id
                                            }
                                            start={<Icon name="refresh" size={12} />}
                                            onClick={() => syncRepoMutation.mutate(repo.id)}
                                          >
                                            동기화
                                          </Button>
                                          <Button
                                            type="button"
                                            size="xs"
                                            variant="plain"
                                            color="danger"
                                            aria-label={`${repo.repoFullName} 추적 해제`}
                                            onClick={() =>
                                              setPendingDeleteRepo({ connId: conn.id, repo })
                                            }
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
              })}
            </div>
          )}
        </FlatSection>

        {/* 섹션 2: 공개 스킬 피드 (Haekii 공식 스킬 기본 구독 포함) */}
        <FlatSection
          title={`공개 스킬 피드 (${feeds.length})`}
          description="Haekii 공식 스킬 저장소가 기본 구독되어 있으며, 원할 때 비활성화하거나 외부 공개 저장소를 추가할 수 있습니다. 사내 저장소와 슬러그가 겹치면 우리 조직 스킬이 우선 적용됩니다."
          actions={
            <Button
              type="button"
              variant="outlined"
              size="xs"
              className="min-h-9 md:min-h-8 h-9 md:h-8"
              start={<Icon name="plus" size={13} />}
              onClick={() => {
                setFeedError(null);
                feedDialogRef.current?.showModal();
              }}
            >
              공개 피드 추가
            </Button>
          }
        >
          {feedsQuery.isLoading ? (
            <Spinner size="s" label="공개 피드 목록 불러오는 중" />
          ) : feeds.length === 0 ? (
            <CoworkEmptyState
              size="m"
              kind="empty"
              title="등록된 공개 스킬 피드가 없습니다"
              description="공개 Git 저장소 URL을 연결해 외부 커뮤니티 스킬을 단방향으로 가져오세요."
            />
          ) : (
            <div className="cowork-table-canvas">
              <Table size="m">
                <thead>
                  <tr>
                    <th scope="col">피드 · 저장소</th>
                    <th scope="col">수집 경로</th>
                    <th scope="col">동기화 상태</th>
                    <th scope="col" data-align="end">
                      구독
                    </th>
                    <th scope="col" className="cowork-table-action-col" aria-label="작업" />
                  </tr>
                </thead>
                <tbody>
                  {feeds.map((feed) => {
                    const isOfficial = feed.slug === "haekii-official";
                    return (
                      <tr key={feed.id}>
                        <td>
                          <div className="cowork-table-entity">
                            <div
                              className="cowork-table-icon"
                              data-tone={isOfficial ? "brand" : "neutral"}
                              aria-hidden="true"
                            >
                              <Icon name={isOfficial ? "sparkles" : "globe"} size={18} />
                            </div>
                            <div className="cowork-table-entity-text">
                              <div className="cowork-table-title">
                                {feed.name}{" "}
                                {isOfficial ? (
                                  <Badge color="brand" variant="filled-outlined" size="xs">
                                    Haekii 공식 기본
                                  </Badge>
                                ) : null}
                              </div>
                              <div className="cowork-table-sub">
                                <span className="cowork-table-sub-code">{feed.repoUrl}</span> ·{" "}
                                <span className="cowork-table-sub-code">{feed.gitRef}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="cowork-table-sub-code">{feed.paths.join(", ")}</span>
                        </td>
                        <td>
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
                        </td>
                        <td data-align="end">
                          <Switch
                            size="s"
                            checked={feed.enabled}
                            aria-label={`${feed.name} 구독 활성`}
                            onChange={(e) =>
                              toggleFeedMutation.mutate({
                                slug: feed.slug,
                                enabled: e.target.checked,
                              })
                            }
                          />
                        </td>
                        <td className="cowork-table-action-col">
                          <div className="cowork-row" style={{ gap: "4px", justifyContent: "flex-end" }}>
                            <Button
                              type="button"
                              size="xs"
                              variant="filled"
                              className="min-h-9 md:min-h-8 h-9 md:h-8"
                              disabled={!feed.enabled}
                              loading={
                                syncFeedMutation.isPending &&
                                syncFeedMutation.variables === feed.slug
                              }
                              start={<Icon name="refresh" size={12} />}
                              onClick={() => syncFeedMutation.mutate(feed.slug)}
                            >
                              동기화
                            </Button>
                            {!isOfficial ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="plain"
                                color="danger"
                                aria-label={`${feed.name} 삭제`}
                                onClick={() => setPendingDeleteFeed(feed)}
                              >
                                <Icon name="trash" size={14} />
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          )}
        </FlatSection>
      </div>

      {/* Kaneo식 2단계 Git 호스팅 연결 마법사 모달 */}
      <ModalDialog
        id="cowork-git-connection-wizard"
        ref={wizardDialogRef}
        size="l"
        label={editingConn ? "Git 호스팅 연결 수정" : "Git 호스팅 연결"}
      >
        <form className="cowork-dialog-content" onSubmit={handleWizardSubmit}>
          <div className="cowork-row-between">
            <div className="cowork-row" style={{ gap: "8px" }}>
              <h2 className="cowork-dialog-title">
                {editingConn ? `${editingConn.name} 설정 수정` : "Git 호스팅 연결"}
              </h2>
              {!editingConn ? (
                <Badge color="neutral" variant="filled" size="xs">
                  {wizardStep + 1} / {WIZARD_STEPS.length}
                </Badge>
              ) : null}
            </div>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => wizardDialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

          {!editingConn ? (
            <FormStepper
              steps={WIZARD_STEPS}
              current={wizardStep}
              onStepChange={(idx) => {
                if (idx === 1 && !createdConnId) return;
                setWizardStep(idx);
              }}
            />
          ) : null}

          {wizardError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{wizardError}</p>
            </Callout>
          ) : null}

          {wizardStep === 0 ? (
            <FieldGroup>
              {!editingConn ? (
                <Field label="Git 호스팅 선택" required>
                  <div className="cowork-git-provider-grid">
                    {(["github", "gitlab", "gitea"] as const).map((p) => {
                      const info = PROVIDER_META[p];
                      return (
                        <button
                          key={p}
                          type="button"
                          className="cowork-git-provider-choice"
                          data-active={provider === p ? "" : undefined}
                          onClick={() => {
                            setProvider(p);
                            setBaseUrl(info.defaultBaseUrl);
                            if (p !== "github") setAuthMethod("pat");
                            setVerifyResult(null);
                          }}
                        >
                          <strong>{info.label}</strong>
                          <span className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                            {info.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Field>
              ) : null}

              {provider === "github" ? (
                <Field label="GitHub 인증 방식">
                  <SegmentedControl
                    label="GitHub 인증 방식"
                    size="s"
                    fit="content"
                    value={authMethod}
                    onValueChange={(next) => {
                      setAuthMethod(next as GitAuthMethod);
                      setVerifyResult(null);
                    }}
                    options={[
                      { value: "pat", label: "Personal Access Token" },
                      { value: "github_app", label: "GitHub App 토큰" },
                    ]}
                  />
                </Field>
              ) : null}

              <div className="cowork-form-grid-2">
                <Field label="연결 표시 이름" required>
                  <TextField
                    variant="filled"
                    placeholder="예: 사내 GitLab 본부"
                    value={connName}
                    onChange={(e) => setConnName(e.target.value)}
                    required
                  />
                </Field>
                <Field label="폴링 주기 (초)" description="웹훅 불가 환경용 경량 ETag 폴링">
                  <TextField
                    variant="filled"
                    type="number"
                    min={60}
                    max={86400}
                    value={pollIntervalSeconds}
                    onChange={(e) => setPollIntervalSeconds(e.target.value)}
                  />
                </Field>
              </div>

              <Field
                label="서버 Base URL"
                description={
                  editingConn
                    ? "보안상 Base URL을 바꿀 때는 아래 새 인증 토큰을 반드시 함께 입력해야 합니다."
                    : "클라우드 기본 URL을 쓰거나 사내 셀프호스트 주소를 입력하세요."
                }
                required={provider === "gitea"}
              >
                <TextField
                  variant="filled"
                  placeholder={PROVIDER_META[provider].urlPlaceholder}
                  value={baseUrl}
                  onChange={(e) => {
                    setBaseUrl(e.target.value);
                    setVerifyResult(null);
                  }}
                  required={provider === "gitea"}
                />
              </Field>

              {provider === "github" && authMethod === "github_app" ? (
                <div className="cowork-form-grid-2">
                  <Field label="GitHub App ID (선택)">
                    <TextField
                      variant="filled"
                      placeholder="예: 123456"
                      value={appId}
                      onChange={(e) => setAppId(e.target.value)}
                    />
                  </Field>
                  <Field label="Installation ID (선택)">
                    <TextField
                      variant="filled"
                      placeholder="예: 98765432"
                      value={installationId}
                      onChange={(e) => setInstallationId(e.target.value)}
                    />
                  </Field>
                </div>
              ) : null}

              <Field
                label={editingConn ? "새 액세스 토큰 (변경 시 입력)" : "액세스 토큰"}
                description={PROVIDER_META[provider].tokenGuide}
                required={!editingConn}
              >
                <div className="cowork-row" style={{ gap: "8px" }}>
                  <TextField
                    variant="filled"
                    type="password"
                    autoComplete="new-password"
                    placeholder={
                      editingConn
                        ? `현재 저장됨 (${editingConn.tokenHint})`
                        : "토큰을 입력하세요 (AES-256-GCM 암호화 저장)"
                    }
                    value={token}
                    onChange={(e) => {
                      setToken(e.target.value);
                      setVerifyResult(null);
                    }}
                    required={!editingConn}
                    style={{ flex: 1 }}
                  />
                  <Button
                    type="button"
                    variant="filled"
                    size="s"
                    disabled={!token.trim()}
                    loading={verifyMutation.isPending}
                    onClick={() => verifyMutation.mutate()}
                  >
                    실시간 검증
                  </Button>
                </div>
              </Field>

              <label className="cowork-switch-label">
                <Switch
                  size="s"
                  checked={allowPrivateNetwork}
                  onChange={(e) => {
                    setAllowPrivateNetwork(e.target.checked);
                    setVerifyResult(null);
                  }}
                />
                <span>사내 사설망(Private IP / 내부 도메인) Git 서버 허용</span>
              </label>

              {verifyResult ? (
                <Callout color={verifyResult.ok ? "success" : "danger"} size="s">
                  <p>
                    {verifyResult.ok
                      ? `연결 검증 성공: ${verifyResult.account ?? "인증 확인됨"} (${verifyResult.apiHint ?? baseUrl})`
                      : verifyResult.errorMessage ?? "연결 검증에 실패했습니다."}
                  </p>
                </Callout>
              ) : null}
            </FieldGroup>
          ) : (
            <div className="cowork-stack-m">
              {createdWebhookUrl && createdWebhookSecret ? (
                <div className="cowork-git-webhook-bar">
                  <div className="cowork-stack-2xs" style={{ minWidth: 0 }}>
                    <strong style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                      Webhook URL · Secret (지금 1회 표시)
                    </strong>
                    <span className="cowork-git-webhook-url">{createdWebhookUrl}</span>
                    <span className="cowork-git-webhook-url">Secret: {createdWebhookSecret}</span>
                  </div>
                  <div className="cowork-row" style={{ gap: "6px" }}>
                    <Button
                      type="button"
                      size="xs"
                      variant="outlined"
                      onClick={() => copyText(createdWebhookUrl, "Webhook URL")}
                    >
                      URL 복사
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      color="brand"
                      variant="accent"
                      onClick={() => copyText(createdWebhookSecret, "Webhook Secret")}
                    >
                      Secret 복사
                    </Button>
                  </div>
                </div>
              ) : null}

              {createdConnId ? renderRemoteRepoPicker(createdConnId) : null}
            </div>
          )}

          {editingConn ? (
            <div className="cowork-linear-footer">
              <span />
              <div className="cowork-row">
                <Button
                  type="button"
                  variant="plain"
                  size="s"
                  onClick={() => wizardDialogRef.current?.close()}
                >
                  취소
                </Button>
                <Button
                  type="submit"
                  color="brand"
                  variant="accent"
                  size="s"
                  loading={updateConnMutation.isPending}
                >
                  변경 저장
                </Button>
              </div>
            </div>
          ) : wizardStep === 0 ? (
            <FormStepFooter
              step={0}
              totalSteps={2}
              canProceed={Boolean(connName.trim() && token.trim())}
              submitting={createConnMutation.isPending}
              submitLabel="연결 생성 후 저장소 선택"
              onCancel={() => wizardDialogRef.current?.close()}
              onBack={() => setWizardStep(0)}
              onNext={() => createConnMutation.mutate()}
            />
          ) : (
            <div className="cowork-linear-footer">
              <span className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                저장소는 나중에 아코디언 행의 &lsquo;저장소 찾기&rsquo;에서 언제든 추가할 수 있습니다.
              </span>
              <Button
                type="button"
                color="brand"
                variant="accent"
                size="s"
                onClick={() => wizardDialogRef.current?.close()}
              >
                완료
              </Button>
            </div>
          )}
        </form>
      </ModalDialog>

      {/* 원격 저장소 Browse 피커 모달 */}
      <ModalDialog
        id="cowork-git-browse-dialog"
        ref={browseDialogRef}
        size="l"
        label="추적할 저장소 선택"
        onClose={() => setBrowseTargetConn(null)}
      >
        {browseTargetConn ? (
          <div className="cowork-dialog-content">
            <div className="cowork-row-between">
              <div className="cowork-row" style={{ gap: "8px" }}>
                <h2 className="cowork-dialog-title">{browseTargetConn.name} — 저장소 선택</h2>
                <Badge variant="outlined" size="xs">
                  {PROVIDER_META[browseTargetConn.provider].label}
                </Badge>
              </div>
              <Button
                type="button"
                variant="plain"
                size="xs"
                aria-label="닫기"
                onClick={() => browseDialogRef.current?.close()}
              >
                <Icon name="close" size={16} />
              </Button>
            </div>

            {renderRemoteRepoPicker(browseTargetConn.id)}

            <form
              className="cowork-stack-xs"
              style={{
                paddingTop: "var(--hkui-sys-space-s)",
                borderTop: "1px solid var(--hkui-sys-color-border-subtle)",
              }}
              onSubmit={(e) => handleManualAddRepo(e, browseTargetConn.id)}
            >
              <strong style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                저장소 직접 입력 (목록에 없는 저장소)
              </strong>
              <div className="cowork-row" style={{ gap: "8px", flexWrap: "wrap" }}>
                <TextField
                  variant="filled"
                  size="s"
                  placeholder="owner/repo"
                  value={manualRepoName}
                  onChange={(e) => setManualRepoName(e.target.value)}
                  style={{ flex: "1 1 160px" }}
                />
                <TextField
                  variant="filled"
                  size="s"
                  placeholder="https://.../owner/repo.git"
                  value={manualCloneUrl}
                  onChange={(e) => setManualCloneUrl(e.target.value)}
                  style={{ flex: "2 1 200px" }}
                />
                <TextField
                  variant="filled"
                  size="s"
                  placeholder="main"
                  value={manualBranch}
                  onChange={(e) => setManualBranch(e.target.value)}
                  style={{ width: "92px" }}
                />
                <Button
                  type="submit"
                  size="s"
                  variant="filled"
                  disabled={!manualRepoName.trim() || !manualCloneUrl.trim()}
                  loading={addRepoMutation.isPending}
                >
                  직접 추가
                </Button>
              </div>
            </form>
          </div>
        ) : null}
      </ModalDialog>

      {/* 공개 스킬 피드 추가 모달 */}
      <ModalDialog id="cowork-create-public-feed" ref={feedDialogRef} size="m" label="공개 스킬 피드 추가">
        <form className="cowork-dialog-content" onSubmit={handleCreateFeed}>
          <div className="cowork-row-between">
            <h2 className="cowork-dialog-title">공개 스킬 피드 추가</h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => feedDialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          {feedError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{feedError}</p>
            </Callout>
          ) : null}
          <FieldGroup>
            <div className="cowork-form-grid-2">
              <Field label="표시 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 커뮤니티 스킬 모음"
                  value={feedName}
                  onChange={(e) => setFeedName(e.target.value)}
                  required
                />
              </Field>
              <Field label="슬러그" required>
                <TextField
                  variant="filled"
                  placeholder="예: community-skills"
                  value={feedSlug}
                  onChange={(e) => setFeedSlug(e.target.value)}
                  required
                />
              </Field>
            </div>
            <Field label="공개 Git 저장소 URL" required>
              <TextField
                variant="filled"
                value={feedRepoUrl}
                onChange={(e) => setFeedRepoUrl(e.target.value)}
                required
              />
            </Field>
            <div className="cowork-form-grid-2">
              <Field label="브랜치 / 태그" required>
                <TextField
                  variant="filled"
                  value={feedRef}
                  onChange={(e) => setFeedRef(e.target.value)}
                  required
                />
              </Field>
              <Field label="수집 경로 (쉼표 구분)" required>
                <TextField
                  variant="filled"
                  value={feedPaths}
                  onChange={(e) => setFeedPaths(e.target.value)}
                  required
                />
              </Field>
            </div>
          </FieldGroup>
          <div className="cowork-linear-footer">
            <span />
            <div className="cowork-row">
              <Button
                type="button"
                variant="plain"
                size="s"
                onClick={() => feedDialogRef.current?.close()}
              >
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={createFeedMutation.isPending}
              >
                피드 추가
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>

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
    </Page>
  );
}

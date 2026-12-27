import { useEffect, useState, type FormEvent, type RefObject } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Field,
  FieldGroup,
  ModalDialog,
  SegmentedControl,
  Switch,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  GitAuthMethod,
  GitConnectionView,
  GitProvider,
  VerifyGitConnectionResultView,
} from "@/shared/api/types";
import { FormStepFooter, FormStepper } from "@/shared/ui/form-stepper";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon } from "@/shared/ui/icon";
import { GIT_PROVIDER_META, GIT_WIZARD_STEPS } from "./git-meta";
import { GitRemoteRepoPicker, type GitAddRepoParams } from "./git-remote-repo-picker";

interface GitConnectionWizardModalProps {
  open: boolean;
  dialogRef: RefObject<HTMLDialogElement | null>;
  editingConn: GitConnectionView | null;
  onClose: () => void;
  onCreatedConnection: (connectionId: string, webhookSecret: string) => void;
  onUpdateConnection: (payload: {
    id: string;
    body: Parameters<typeof coworkApi.git.updateConnection>[1];
  }) => void;
  updatePending: boolean;
  updateError: string | null;
  addPending: boolean;
  addingRepoFullName?: string;
  onAddRepo: (params: GitAddRepoParams) => void;
  onCopyText: (value: string, label: string) => void;
}

/** 2단계 Git 호스팅 연결 생성 · 인증 수정 마법사 모달입니다. */
export function GitConnectionWizardModal({
  open,
  dialogRef,
  editingConn,
  onClose,
  onCreatedConnection,
  onUpdateConnection,
  updatePending,
  updateError,
  addPending,
  addingRepoFullName,
  onAddRepo,
  onCopyText,
}: GitConnectionWizardModalProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const isMobile = useIsMobile();
  const segmentSize = isMobile ? "m" : "s";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open, dialogRef]);

  const [wizardStep, setWizardStep] = useState(0);
  const [createdConnId, setCreatedConnId] = useState<string | null>(editingConn?.id ?? null);
  const [createdWebhookUrl, setCreatedWebhookUrl] = useState<string | null>(
    editingConn?.webhookUrl ?? null,
  );
  const [createdWebhookSecret, setCreatedWebhookSecret] = useState<string | null>(null);
  const [provider, setProvider] = useState<GitProvider>(editingConn?.provider ?? "github");
  const [authMethod, setAuthMethod] = useState<GitAuthMethod>(editingConn?.authMethod ?? "pat");
  const [connName, setConnName] = useState(editingConn?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(
    editingConn?.baseUrl ?? GIT_PROVIDER_META.github.defaultBaseUrl,
  );
  const [token, setToken] = useState("");
  const [allowPrivateNetwork, setAllowPrivateNetwork] = useState(
    editingConn?.allowPrivateNetwork ?? false,
  );
  const [appId, setAppId] = useState(editingConn?.appId ?? "");
  const [installationId, setInstallationId] = useState(editingConn?.installationId ?? "");
  const [pollIntervalSeconds, setPollIntervalSeconds] = useState(
    String(editingConn?.pollIntervalSeconds ?? 300),
  );
  const [verifyResult, setVerifyResult] = useState<VerifyGitConnectionResultView | null>(null);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [browseSearch, setBrowseSearch] = useState("");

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
      setWizardStep(1);
      setWizardError(null);
      onCreatedConnection(created.connection.id, created.webhookSecret);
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
      onUpdateConnection({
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
      dialogRef.current?.close();
    }
  };

  const displayError = wizardError ?? updateError;

  return (
    <ModalDialog
      id="cowork-git-connection-wizard"
      ref={dialogRef}
      size="l"
      label={editingConn ? "Git 호스팅 연결 수정" : "Git 호스팅 연결"}
      onClose={onClose}
    >
      <form className="cowork-dialog-content" onSubmit={handleWizardSubmit}>
        <div className="cowork-row-between">
          <div className="cowork-row" style={{ gap: "8px" }}>
            <h2 className="cowork-dialog-title">
              {editingConn ? `${editingConn.name} 설정 수정` : "Git 호스팅 연결"}
            </h2>
            {!editingConn ? (
              <Badge color="neutral" variant="filled" size="xs">
                {wizardStep + 1} / {GIT_WIZARD_STEPS.length}
              </Badge>
            ) : null}
          </div>
          <Button
            type="button"
            variant="plain"
            size="xs"
            aria-label="닫기"
            onClick={() => dialogRef.current?.close()}
          >
            <Icon name="close" size={16} />
          </Button>
        </div>

        {!editingConn ? (
          <FormStepper
            steps={GIT_WIZARD_STEPS}
            current={wizardStep}
            onStepChange={(idx) => {
              if (idx === 1 && !createdConnId) return;
              setWizardStep(idx);
            }}
          />
        ) : null}

        {displayError ? (
          <Callout color="danger" size="s" role="alert">
            <p>{displayError}</p>
          </Callout>
        ) : null}

        {wizardStep === 0 ? (
          <FieldGroup>
            {!editingConn ? (
              <Field label="Git 호스팅 선택" required>
                <div className="cowork-git-provider-grid">
                  {(["github", "gitlab", "gitea"] as const).map((p) => {
                    const info = GIT_PROVIDER_META[p];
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
                        <span
                          className="cowork-muted"
                          style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}
                        >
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
                  size={segmentSize}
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
                placeholder={GIT_PROVIDER_META[provider].urlPlaceholder}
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
              description={GIT_PROVIDER_META[provider].tokenGuide}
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
                    onClick={() => onCopyText(createdWebhookUrl, "Webhook URL")}
                  >
                    URL 복사
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    color="brand"
                    variant="accent"
                    onClick={() => onCopyText(createdWebhookSecret, "Webhook Secret")}
                  >
                    Secret 복사
                  </Button>
                </div>
              </div>
            ) : null}

            {createdConnId ? (
              <GitRemoteRepoPicker
                connectionId={createdConnId}
                search={browseSearch}
                onSearchChange={setBrowseSearch}
                addPending={addPending}
                addingRepoFullName={addingRepoFullName}
                onAddRepo={onAddRepo}
              />
            ) : null}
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
                onClick={() => dialogRef.current?.close()}
              >
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={updatePending}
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
            onCancel={() => dialogRef.current?.close()}
            onBack={() => setWizardStep(0)}
            onNext={() => createConnMutation.mutate()}
          />
        ) : (
          <div className="cowork-linear-footer">
            <span
              className="cowork-muted"
              style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}
            >
              저장소는 나중에 아코디언 행의 &lsquo;저장소 찾기&rsquo;에서 언제든 추가할 수
              있습니다.
            </span>
            <Button
              type="button"
              color="brand"
              variant="accent"
              size="s"
              onClick={() => dialogRef.current?.close()}
            >
              완료
            </Button>
          </div>
        )}
      </form>
    </ModalDialog>
  );
}

interface GitBrowseReposModalProps {
  open: boolean;
  dialogRef: RefObject<HTMLDialogElement | null>;
  targetConn: GitConnectionView | null;
  addPending: boolean;
  addingRepoFullName?: string;
  onAddRepo: (params: GitAddRepoParams) => void;
  onClose: () => void;
}

/** 원격 저장소 검색 및 직접 URL 추가를 수행하는 Browse 모달입니다. */
export function GitBrowseReposModal({
  open,
  dialogRef,
  targetConn,
  addPending,
  addingRepoFullName,
  onAddRepo,
  onClose,
}: GitBrowseReposModalProps) {
  const [browseSearch, setBrowseSearch] = useState("");
  const [manualRepoName, setManualRepoName] = useState("");
  const [manualCloneUrl, setManualCloneUrl] = useState("");
  const [manualBranch, setManualBranch] = useState("main");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open, dialogRef]);

  const handleManualAddRepo = (e: FormEvent, connectionId: string) => {
    e.preventDefault();
    if (!manualRepoName.trim() || !manualCloneUrl.trim()) return;
    onAddRepo({
      connectionId,
      repoFullName: manualRepoName.trim(),
      cloneUrl: manualCloneUrl.trim(),
      defaultBranch: manualBranch.trim() || "main",
      isPrivate: true,
    });
    setManualRepoName("");
    setManualCloneUrl("");
  };

  return (
    <ModalDialog
      id="cowork-git-browse-dialog"
      ref={dialogRef}
      size="l"
      label="추적할 저장소 선택"
      onClose={onClose}
    >
      {targetConn ? (
        <div className="cowork-dialog-content">
          <div className="cowork-row-between">
            <div className="cowork-row" style={{ gap: "8px" }}>
              <h2 className="cowork-dialog-title">{targetConn.name} — 저장소 선택</h2>
              <Badge variant="outlined" size="xs">
                {GIT_PROVIDER_META[targetConn.provider].label}
              </Badge>
            </div>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => dialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

          <GitRemoteRepoPicker
            connectionId={targetConn.id}
            search={browseSearch}
            onSearchChange={setBrowseSearch}
            addPending={addPending}
            addingRepoFullName={addingRepoFullName}
            onAddRepo={onAddRepo}
          />

          <form
            className="cowork-stack-xs"
            style={{
              paddingTop: "var(--hkui-sys-space-s)",
              borderTop: "1px solid var(--hkui-sys-color-border-subtle)",
            }}
            onSubmit={(e) => handleManualAddRepo(e, targetConn.id)}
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
                loading={addPending}
              >
                직접 추가
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </ModalDialog>
  );
}

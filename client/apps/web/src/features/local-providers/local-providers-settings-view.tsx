import { memo, useState } from "react";
import { Callout, Spinner, useToast } from "@haekii-studio/ui-react";
import type { LocalProviderAuthMethod, LocalProviderSummary } from "@cowork/desktop-contract";
import { getActiveHostProfile } from "@/features/hosts/host-catalog-store";
import {
  updateLocalProviderCli,
  useProviderUpdateItem,
} from "@/features/updater/desktop-updater-store";
import { getDesktopBridge, isDesktopRuntime, openExternalUrl } from "@/shared/platform/runtime";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";
import { AddProviderWizardModal } from "./add-provider-wizard-modal";
import {
  refreshLocalProviders,
  removeLocalProviderSummary,
  upsertLocalProviderSummary,
  useLocalProviderCheckedAt,
  useLocalProviderLoginState,
  useLocalProviders,
  useLocalProvidersRefreshing,
} from "./local-provider-store";

const STATUS_META: Record<
  LocalProviderSummary["status"],
  { label: string; dotClass: string; badgeClass: string }
> = {
  ready: {
    label: "인증됨",
    dotClass: "bg-[var(--hkui-sys-color-success-fill-loud)]",
    badgeClass: "bg-success-quiet text-success-on-quiet",
  },
  unauthenticated: {
    label: "인증되지 않음",
    dotClass: "bg-[var(--hkui-sys-color-danger-fill-loud)]",
    badgeClass: "bg-danger-quiet text-danger",
  },
  not_installed: {
    label: "미설치",
    dotClass: "bg-[var(--hkui-sys-color-text-quiet)]",
    badgeClass: "bg-surface-lowered text-quiet",
  },
  outdated: {
    label: "업데이트 필요",
    dotClass: "bg-[var(--hkui-sys-color-warning-fill-loud)]",
    badgeClass: "bg-warning-quiet text-warning-on-quiet",
  },
  error: {
    label: "오류",
    dotClass: "bg-[var(--hkui-sys-color-danger-fill-loud)]",
    badgeClass: "bg-danger-quiet text-danger",
  },
  checking: {
    label: "확인 중",
    dotClass: "bg-[var(--hkui-sys-color-text-quiet)]",
    badgeClass: "bg-surface-lowered text-quiet",
  },
};

const AUTH_METHODS_BY_KIND: Record<
  LocalProviderSummary["kind"],
  ReadonlyArray<{ value: LocalProviderAuthMethod; label: string }>
> = {
  claude: [
    { value: "claudeai", label: "Claude 구독 (OAuth)" },
    { value: "console", label: "Anthropic Console" },
    { value: "sso", label: "조직 SSO" },
  ],
  codex: [
    { value: "chatgpt", label: "ChatGPT 계정" },
    { value: "apiKey", label: "OpenAI API 키" },
  ],
  antigravity: [
    { value: "oauth-personal", label: "Google 계정 (개인)" },
    { value: "gemini-api-key", label: "Gemini API 키" },
  ],
};

function formatTime(iso: string | null): string {
  if (!iso) return "미확인";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "미확인";
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

/**
 * checkedAt 시각만 독립 구독해 주기적 상태 점검 시 상세 폼과 목록이 리렌더되지 않도록 격리합니다.
 */
const CheckedAtLabel = memo(function CheckedAtLabel({ instanceId }: { instanceId: string }) {
  const checkedAt = useLocalProviderCheckedAt(instanceId);
  return <span className="text-[11.5px] text-quiet font-mono">마지막 점검 {formatTime(checkedAt)}</span>;
});

/**
 * 설정 → 로컬 프로바이더 (/account/local-providers) 마스터-디테일 화면.
 */
export function LocalProvidersSettingsView() {
  const providers = useLocalProviders();
  const refreshing = useLocalProvidersRefreshing();
  const toast = useToast();

  const [selectedId, setSelectedId] = useState<string>("");
  const [wizardOpen, setWizardOpen] = useState(false);

  const activeId =
    providers.some((p) => p.instanceId === selectedId) ? selectedId : (providers[0]?.instanceId ?? "");
  const activeProvider = providers.find((p) => p.instanceId === activeId) ?? null;

  const activeHost = getActiveHostProfile();

  if (!isDesktopRuntime()) {
    return (
      <SettingsPageFrame
        title="로컬 프로바이더"
        mobileTitle="로컬 프로바이더"
        backTo="/account"
        description="Cowork 데스크톱 앱에서만 내 PC의 로컬 CLI 에이전트를 연결할 수 있어요."
      >
        <Callout color="info">
          <p>
            브라우저에서는 로컬 프로세스를 직접 실행할 수 없어요. Cowork 데스크톱 앱을 설치해
            Claude · Codex · Antigravity를 연결해 주세요.
          </p>
        </Callout>
      </SettingsPageFrame>
    );
  }

  const handleRefresh = async () => {
    try {
      await refreshLocalProviders();
      toast.show({ title: "로컬 프로바이더 상태를 새로 점검했어요.", color: "success" });
    } catch (err) {
      toast.show({
        title: "점검 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    }
  };

  return (
    <SettingsPageFrame
      title="로컬 프로바이더"
      mobileTitle="로컬 프로바이더"
      backTo="/account"
      description="PC에 설치된 Claude · Codex · Antigravity CLI 에이전트와 다중 계정을 연결하고 관리해요."
      headerAction={
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            className="cowork-btn-secondary h-9 px-3 inline-flex items-center gap-1.5"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
          >
            <Icon name="refresh" size={14} className={refreshing ? "animate-spin" : undefined} />
            <span>{refreshing ? "점검 중" : "새로고침"}</span>
          </button>
          <button
            type="button"
            className="h-9 px-3.5 rounded-[8px] bg-brand hover:opacity-90 text-brand-on-loud text-[13px] font-medium inline-flex items-center gap-1.5"
            onClick={() => setWizardOpen(true)}
          >
            <Icon name="plus" size={14} />
            <span>제공자 추가</span>
          </button>
        </div>
      }
    >
      {/* 상단 적용 스코프 바 */}
      <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5 rounded-[10px] bg-surface-lowered border border-surface text-[12.5px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-normal">
          <Icon name="laptop" size={14} className="text-quiet" />
          <span>적용 범위: 이 기기</span>
        </span>
        {activeHost ? (
          <>
            <span className="text-quiet" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 text-quiet">
              <span>연결 호스트:</span>
              <strong className="text-normal font-medium">{activeHost.label}</strong>
            </span>
          </>
        ) : null}
      </div>

      {/* 마스터-디테일 2열 레이아웃 */}
      <div className="grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-5 items-start">
        <aside className="flex flex-col gap-1.5" aria-label="로컬 프로바이더 목록">
          {providers.length === 0 ? (
            <div className="p-4 flex items-center gap-2 text-[13px] text-quiet">
              <Spinner size="s" label="목록 불러오는 중" />
              <span>불러오는 중...</span>
            </div>
          ) : (
            providers.map((item) => {
              const meta = STATUS_META[item.status];
              const selected = item.instanceId === activeId;
              return (
                <button
                  key={item.instanceId}
                  type="button"
                  onClick={() => setSelectedId(item.instanceId)}
                  className={`w-full text-left px-3 py-2.5 rounded-[10px] border transition-colors flex flex-col gap-1 ${
                    selected
                      ? "bg-surface-raised border-brand"
                      : "bg-surface border-transparent hover:bg-surface-lowered"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.accentColor ?? "var(--hkui-sys-color-text-quiet)" }}
                        aria-hidden="true"
                      />
                      <span className="text-[13.5px] font-medium text-normal truncate">
                        {item.label}
                      </span>
                    </span>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${item.enabled ? meta.dotClass : "bg-surface-lowered"}`}
                      title={item.enabled ? meta.label : "비활성"}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-quiet pl-[18px]">
                    <span className="truncate font-mono">{item.version ?? meta.label}</span>
                    {!item.enabled ? <span>꺼짐</span> : null}
                  </div>
                </button>
              );
            })
          )}
        </aside>

        <div className="min-w-0">
          {activeProvider ? (
            <ProviderDetailPanel
              key={[
                activeProvider.instanceId,
                activeProvider.label,
                activeProvider.binaryPath,
                activeProvider.homePath,
                activeProvider.shadowHomePath,
                activeProvider.launchArgs,
                activeProvider.authMethod ?? "",
              ].join("\0")}
              provider={activeProvider}
              onRemoved={(removedId) => {
                removeLocalProviderSummary(removedId);
                setSelectedId("");
              }}
            />
          ) : (
            <p className="text-[13px] text-quiet py-6 m-0">
              선택된 로컬 프로바이더가 없어요.
            </p>
          )}
        </div>
      </div>

      <AddProviderWizardModal
        open={wizardOpen}
        existingProviders={providers}
        onClose={() => setWizardOpen(false)}
        onCreated={(created, autoLogin) => {
          setSelectedId(created.instanceId);
          if (autoLogin) {
            const bridge = getDesktopBridge();
            void bridge?.providers.login?.({
              instanceId: created.instanceId,
              method: created.authMethod ?? undefined,
            });
          }
        }}
      />
    </SettingsPageFrame>
  );
}

const ProviderDetailPanel = memo(function ProviderDetailPanel({
  provider,
  onRemoved,
}: {
  provider: LocalProviderSummary;
  onRemoved: (instanceId: string) => void;
}) {
  const toast = useToast();
  const loginState = useLocalProviderLoginState(provider.instanceId);
  const updateItem = useProviderUpdateItem(provider.kind);

  const [label, setLabel] = useState(provider.label);
  const [binaryPath, setBinaryPath] = useState(provider.binaryPath);
  const [homePath, setHomePath] = useState(provider.homePath);
  const [shadowHomePath, setShadowHomePath] = useState(provider.shadowHomePath);
  const [launchArgs, setLaunchArgs] = useState(provider.launchArgs);
  const [authMethod, setAuthMethod] = useState<LocalProviderAuthMethod>(
    provider.authMethod ?? AUTH_METHODS_BY_KIND[provider.kind][0]!.value,
  );
  const [envKey, setEnvKey] = useState("");
  const [envValue, setEnvValue] = useState("");
  const [customModelInput, setCustomModelInput] = useState("");
  const [loginCodeInput, setLoginCodeInput] = useState("");
  const [showHiddenModels, setShowHiddenModels] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const meta = STATUS_META[provider.status];
  const isDirty =
    label !== provider.label ||
    binaryPath !== provider.binaryPath ||
    homePath !== provider.homePath ||
    shadowHomePath !== provider.shadowHomePath ||
    launchArgs !== provider.launchArgs ||
    authMethod !== (provider.authMethod ?? AUTH_METHODS_BY_KIND[provider.kind][0]!.value);

  const patchProvider = async (
    patch: Parameters<NonNullable<NonNullable<ReturnType<typeof getDesktopBridge>>["providers"]["update"]>>[0],
    successTitle?: string,
  ) => {
    const bridge = getDesktopBridge();
    if (!bridge?.providers.update) return;
    setSaving(true);
    try {
      const updated = await bridge.providers.update(patch);
      upsertLocalProviderSummary(updated);
      if (successTitle) toast.show({ title: successTitle, color: "success" });
    } catch (err) {
      toast.show({
        title: "저장 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleStartLogin = async () => {
    const bridge = getDesktopBridge();
    if (!bridge?.providers.login) return;
    try {
      await bridge.providers.login({
        instanceId: provider.instanceId,
        method: authMethod,
      });
    } catch (err) {
      toast.show({
        title: "로그인 시작 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    }
  };

  const handleSubmitLoginCode = async () => {
    const bridge = getDesktopBridge();
    if (!bridge?.providers.submitLoginInput || !loginState?.flowId || !loginCodeInput.trim()) return;
    await bridge.providers.submitLoginInput({
      instanceId: provider.instanceId,
      flowId: loginState.flowId,
      value: loginCodeInput.trim(),
    });
    setLoginCodeInput("");
  };

  const handleCancelLogin = async () => {
    const bridge = getDesktopBridge();
    if (!bridge?.providers.cancelLogin) return;
    await bridge.providers.cancelLogin({
      instanceId: provider.instanceId,
      flowId: loginState?.flowId ?? undefined,
    });
  };

  const handleCopyHint = (hint: string) => {
    void navigator.clipboard.writeText(hint).then(() => {
      toast.show({ title: "명령어를 복사했어요.", color: "neutral" });
    });
  };

  const visibleModels = provider.models.filter((m) => !m.hidden);
  const hiddenModels = provider.models.filter((m) => m.hidden);

  const toggleFavoriteModel = (modelId: string) => {
    const next = provider.favoriteModelIds.includes(modelId)
      ? provider.favoriteModelIds.filter((id) => id !== modelId)
      : [...provider.favoriteModelIds, modelId];
    void patchProvider({ instanceId: provider.instanceId, favoriteModelIds: next });
  };

  const toggleHiddenModel = (modelId: string) => {
    const next = provider.hiddenModelIds.includes(modelId)
      ? provider.hiddenModelIds.filter((id) => id !== modelId)
      : [...provider.hiddenModelIds, modelId];
    void patchProvider({ instanceId: provider.instanceId, hiddenModelIds: next });
  };

  const handleAddCustomModel = () => {
    const trimmed = customModelInput.trim();
    if (!trimmed) return;
    if (provider.customModels.includes(trimmed)) {
      setCustomModelInput("");
      return;
    }
    void patchProvider(
      {
        instanceId: provider.instanceId,
        customModels: [...provider.customModels, trimmed],
      },
      `모델 '${trimmed}'을 추가했어요.`,
    ).then(() => setCustomModelInput(""));
  };

  const handleRemove = async () => {
    const bridge = getDesktopBridge();
    if (!bridge?.providers.remove) return;
    try {
      await bridge.providers.remove(provider.instanceId);
      setConfirmRemove(false);
      onRemoved(provider.instanceId);
      toast.show({ title: `${provider.label} 인스턴스를 삭제했어요.`, color: "neutral" });
    } catch (err) {
      toast.show({
        title: "삭제 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    }
  };

  const loginActive =
    loginState &&
    (loginState.phase === "starting" ||
      loginState.phase === "waiting_browser" ||
      loginState.phase === "waiting_code" ||
      loginState.phase === "verifying");

  return (
    <div className="flex flex-col gap-6">
      {/* 상태 카드 */}
      <section className="p-4 rounded-[12px] bg-surface-raised border border-surface flex flex-col gap-3">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: provider.accentColor ?? "var(--hkui-sys-color-text-quiet)" }}
              />
              <h2 className="text-[15px] font-semibold text-normal m-0">{provider.label}</h2>
              <span className={`inline-flex items-center gap-1.5 h-5 px-2 rounded-full text-[11px] font-medium ${meta.badgeClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                <span>{meta.label}</span>
              </span>
              {provider.version ? (
                <span className="text-[12px] text-quiet font-mono">v{provider.version}</span>
              ) : null}
              {provider.authLabel ? (
                <span className="text-[12px] text-quiet">· {provider.authLabel}</span>
              ) : null}
              {updateItem?.status === "update_available" ? (
                <span className="inline-flex items-center h-5 px-2 rounded-full text-[11px] font-medium bg-warning-quiet text-warning-on-quiet">
                  {updateItem.latestVersion ? `v${updateItem.latestVersion} 업데이트 가능` : "업데이트 가능"}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-[12px] text-quiet font-mono">{provider.instanceId}</span>
              <CheckedAtLabel instanceId={provider.instanceId} />
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <CoworkToggle
              checked={provider.enabled}
              ariaLabel={`${provider.label} 활성화`}
              onChange={(next) =>
                void patchProvider(
                  { instanceId: provider.instanceId, enabled: next },
                  next ? "프로바이더를 활성화했어요." : "프로바이더를 비활성화했어요.",
                )
              }
            />
            {updateItem?.canAutoUpdate &&
            (updateItem.status === "update_available" ||
              updateItem.status === "updating" ||
              provider.status === "outdated") ? (
              <button
                type="button"
                className="cowork-btn-secondary h-8 px-3 inline-flex items-center gap-1.5"
                disabled={updateItem.status === "updating"}
                onClick={() => void updateLocalProviderCli(provider.kind)}
              >
                {updateItem.status === "updating" ? (
                  <Spinner size="s" label="업데이트 중" />
                ) : (
                  <Icon name="download" size={13} />
                )}
                <span>{updateItem.status === "updating" ? "업데이트 중" : "업데이트"}</span>
              </button>
            ) : null}
            {provider.status === "unauthenticated" || provider.status === "ready" ? (
              <button
                type="button"
                className={
                  provider.status === "unauthenticated"
                    ? "h-8 px-3 rounded-[7px] bg-brand hover:opacity-90 text-brand-on-loud text-[12.5px] font-medium"
                    : "cowork-btn-secondary h-8 px-3"
                }
                disabled={Boolean(loginActive)}
                onClick={() => void handleStartLogin()}
              >
                {provider.status === "ready" ? "다시 로그인" : "로그인"}
              </button>
            ) : null}
          </div>
        </div>

        {provider.statusMessage ? (
          <div className="flex flex-col gap-2 pt-2 border-t border-surface">
            <p className="text-[12.5px] text-quiet m-0">{provider.statusMessage}</p>
            {provider.cliLoginHint ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[8px] bg-surface-lowered text-[12px] font-mono text-normal">
                <span className="truncate">{provider.cliLoginHint}</span>
                <button
                  type="button"
                  className="text-quiet hover:text-normal shrink-0 inline-flex items-center gap-1"
                  onClick={() => handleCopyHint(provider.cliLoginHint!)}
                >
                  <Icon name="copy" size={13} />
                  <span>복사</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {provider.minVersion && provider.status === "outdated" ? (
          <p className="text-[12px] text-warning-on-quiet m-0">
            최소 요구 버전: <code className="font-mono">{provider.minVersion}</code>
          </p>
        ) : null}

        {/* 진행 중 로그인 플로우 패널 */}
        {loginState && loginState.phase !== "idle" ? (
          <div className="p-3 rounded-[8px] bg-surface-lowered border border-surface flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-medium text-normal">
                {loginState.message ?? "로그인 진행 중..."}
              </span>
              {loginActive ? (
                <button
                  type="button"
                  className="text-[12px] text-quiet hover:text-danger"
                  onClick={() => void handleCancelLogin()}
                >
                  취소
                </button>
              ) : null}
            </div>

            {loginState.authorizationUrl ? (
              <button
                type="button"
                className="cowork-btn-secondary h-8 px-3 self-start inline-flex items-center gap-1.5"
                onClick={() => void openExternalUrl(loginState.authorizationUrl!)}
              >
                <Icon name="external-link" size={13} />
                <span>브라우저에서 로그인 페이지 열기</span>
              </button>
            ) : null}

            {loginState.phase === "waiting_code" ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={loginCodeInput}
                  onChange={(e) => setLoginCodeInput(e.target.value)}
                  placeholder={loginState.promptLabel ?? "인증 코드 입력"}
                  className="cowork-input flex-1 font-mono"
                />
                <button
                  type="button"
                  className="h-9 px-3.5 rounded-[8px] bg-brand text-brand-on-loud text-[12.5px] font-medium"
                  disabled={!loginCodeInput.trim()}
                  onClick={() => void handleSubmitLoginCode()}
                >
                  확인
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* 구성 폼 */}
      <section className="flex flex-col gap-3.5">
        <h3 className="text-[12px] font-semibold tracking-[0.02em] text-quiet m-0">인스턴스 구성</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-normal">레이블</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="cowork-input"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-normal">인증 방식</span>
            <select
              value={authMethod}
              onChange={(e) => setAuthMethod(e.target.value as LocalProviderAuthMethod)}
              className="cowork-select"
            >
              {AUTH_METHODS_BY_KIND[provider.kind].map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-[12.5px] font-medium text-normal">바이너리 경로</span>
            <input
              type="text"
              value={binaryPath}
              onChange={(e) => setBinaryPath(e.target.value)}
              placeholder={provider.kind === "antigravity" ? "agy (자동 탐색)" : `${provider.kind} (자동 탐색)`}
              className="cowork-input font-mono"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-normal">
              {provider.kind === "claude"
                ? "CLAUDE_CONFIG_DIR"
                : provider.kind === "codex"
                  ? "공유 CODEX_HOME"
                  : "격리 홈 디렉토리"}
            </span>
            <input
              type="text"
              value={homePath}
              onChange={(e) => setHomePath(e.target.value)}
              placeholder="기본 경로"
              className="cowork-input font-mono"
            />
          </label>
          {provider.kind === "codex" ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">섀도 홈 경로</span>
              <input
                type="text"
                value={shadowHomePath}
                onChange={(e) => setShadowHomePath(e.target.value)}
                placeholder="계정별 auth.json 분리"
                className="cowork-input font-mono"
              />
            </label>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">실행 인수</span>
              <input
                type="text"
                value={launchArgs}
                onChange={(e) => setLaunchArgs(e.target.value)}
                placeholder="예: --model ..."
                className="cowork-input font-mono"
              />
            </label>
          )}
          {provider.kind === "codex" ? (
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-[12.5px] font-medium text-normal">실행 인수</span>
              <input
                type="text"
                value={launchArgs}
                onChange={(e) => setLaunchArgs(e.target.value)}
                placeholder="예: --profile work"
                className="cowork-input font-mono"
              />
            </label>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            className="h-9 px-4 rounded-[8px] bg-brand hover:opacity-90 text-brand-on-loud text-[13px] font-medium disabled:opacity-45"
            disabled={!isDirty || saving}
            onClick={() =>
              void patchProvider(
                {
                  instanceId: provider.instanceId,
                  label: label.trim() || provider.label,
                  binaryPath: binaryPath.trim(),
                  homePath: homePath.trim(),
                  shadowHomePath: shadowHomePath.trim(),
                  launchArgs: launchArgs.trim(),
                  authMethod,
                },
                "인스턴스 구성을 저장했어요.",
              )
            }
          >
            {saving ? "저장 중..." : "구성 저장"}
          </button>
        </div>
      </section>

      {/* 환경변수 (시크릿 값은 저장소에만 암호화 보관, 화면에는 키 이름만 표시) */}
      <section className="border-t border-surface pt-5 flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-[12px] font-semibold tracking-[0.02em] text-quiet m-0">환경 변수</h3>
          <p className="text-[12px] text-quiet m-0">
            API 키·토큰 값은 OS 보안 저장소에만 암호화 저장되며 다시 표시되지 않아요.
          </p>
        </div>

        {provider.envKeys.length > 0 ? (
          <div className="flex flex-col divide-y divide-surface rounded-[10px] border border-surface bg-surface">
            {provider.envKeys.map((keyName) => (
              <div key={keyName} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-[12.5px] font-mono text-normal">
                  <Icon name="key" size={13} className="text-quiet" />
                  <span>{keyName}</span>
                  <span className="text-[11px] text-quiet">••••••••</span>
                </span>
                <button
                  type="button"
                  className="text-[12px] text-quiet hover:text-danger"
                  onClick={() =>
                    void patchProvider(
                      { instanceId: provider.instanceId, envRemoveKeys: [keyName] },
                      `${keyName} 변수를 삭제했어요.`,
                    )
                  }
                >
                  삭제
                </button>
              </div>
            ))}
          </div>
        ) : null}

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={envKey}
            onChange={(e) => setEnvKey(e.target.value)}
            placeholder="변수명 (예: GEMINI_API_KEY)"
            className="cowork-input sm:w-[200px] font-mono"
          />
          <input
            type="password"
            value={envValue}
            onChange={(e) => setEnvValue(e.target.value)}
            placeholder="값 입력"
            className="cowork-input flex-1 font-mono"
          />
          <button
            type="button"
            className="cowork-btn-secondary h-10 px-3.5 shrink-0"
            disabled={!envKey.trim() || !envValue.trim() || saving}
            onClick={() => {
              const key = envKey.trim();
              const val = envValue.trim();
              void patchProvider(
                { instanceId: provider.instanceId, envSet: { [key]: val } },
                `${key} 변수를 저장했어요.`,
              ).then(() => {
                setEnvKey("");
                setEnvValue("");
              });
            }}
          >
            추가
          </button>
        </div>
      </section>

      {/* 모델 목록 관리 */}
      <section className="border-t border-surface pt-5 flex flex-col gap-3">
        <h3 className="text-[12px] font-semibold tracking-[0.02em] text-quiet m-0">
          모델 목록 ({visibleModels.length})
        </h3>
        <div className="flex flex-col divide-y divide-surface rounded-[10px] border border-surface bg-surface">
          {visibleModels.map((model) => (
            <div key={model.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className="text-[13px] font-medium text-normal truncate">
                  {model.name}
                  {model.isCustom ? (
                    <span className="ml-1.5 text-[11px] text-quiet font-normal">사용자 지정</span>
                  ) : null}
                </span>
                <span className="text-[11.5px] font-mono text-quiet truncate">{model.id}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  className={`w-7 h-7 rounded-[6px] inline-flex items-center justify-center hover:bg-surface-lowered ${
                    model.favorite ? "text-warning-on-quiet" : "text-quiet"
                  }`}
                  aria-label={`${model.name} 즐겨찾기`}
                  onClick={() => toggleFavoriteModel(model.id)}
                >
                  <Icon name="star" variant={model.favorite ? "duotone" : "linear"} size={15} />
                </button>
                <button
                  type="button"
                  className="h-7 px-2 rounded-[6px] text-[11.5px] text-quiet hover:text-normal hover:bg-surface-lowered"
                  onClick={() => toggleHiddenModel(model.id)}
                >
                  숨김
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={customModelInput}
            onChange={(e) => setCustomModelInput(e.target.value)}
            placeholder="사용자 지정 모델 ID 추가"
            className="cowork-input flex-1 font-mono"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddCustomModel();
              }
            }}
          />
          <button
            type="button"
            className="cowork-btn-secondary h-10 px-3.5 shrink-0"
            disabled={!customModelInput.trim() || saving}
            onClick={handleAddCustomModel}
          >
            모델 추가
          </button>
        </div>

        {hiddenModels.length > 0 ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="self-start text-[12px] text-quiet hover:text-normal inline-flex items-center gap-1"
              onClick={() => setShowHiddenModels((v) => !v)}
            >
              <Icon
                name={showHiddenModels ? "chevron-down" : "chevron-right"}
                size={13}
              />
              <span>선택기에서 숨김 ({hiddenModels.length})</span>
            </button>
            {showHiddenModels ? (
              <div className="flex flex-col divide-y divide-surface rounded-[10px] border border-surface bg-surface-lowered">
                {hiddenModels.map((model) => (
                  <div key={model.id} className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-mono text-quiet truncate">{model.id}</span>
                    <button
                      type="button"
                      className="text-[12px] text-normal hover:underline"
                      onClick={() => toggleHiddenModel(model.id)}
                    >
                      다시 표시
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {!provider.isBuiltIn ? (
        <section className="border-t border-surface pt-5 flex items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-[13px] font-medium text-normal">인스턴스 삭제</span>
            <span className="text-[12px] text-quiet">
              Cowork 앱에 저장된 이 인스턴스 설정만 삭제되며 CLI 자체 파일은 유지돼요.
            </span>
          </div>
          <button
            type="button"
            className="cowork-btn-secondary h-9 px-3.5 text-danger shrink-0"
            onClick={() => setConfirmRemove(true)}
          >
            삭제
          </button>
        </section>
      ) : null}

      <ConfirmAlertDialog
        id="remove-local-provider-dialog"
        open={confirmRemove}
        title={`${provider.label} 인스턴스를 삭제할까요?`}
        description="이 기기의 Cowork 암호화 저장소에서 인스턴스 설정과 환경 변수가 제거돼요."
        confirmLabel="삭제"
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => void handleRemove()}
      />
    </div>
  );
});

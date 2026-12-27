import { useEffect, useState } from "react";
import { Callout, ProgressBar, SegmentedControl, Spinner, useToast } from "@haekii-studio/ui-react";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import type {
  AppUpdateState,
  DesktopPlatformInfo,
  LocalProviderKind,
  ProviderInstallMethod,
  ProviderUpdateItem,
  UpdateChannel,
} from "@cowork/desktop-contract";
import {
  getDesktopBridge,
  isDesktopRuntime,
  isLocalProvidersUiEnabled,
  openExternalUrl,
} from "@/shared/platform/runtime";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";
import {
  checkAllUpdates,
  downloadAppUpdate,
  getPendingUpdateSummary,
  installAppUpdate,
  runUpdateAll,
  updateLocalProviderCli,
  updateUpdaterSettings,
  useDesktopUpdaterCheckingAll,
  useDesktopUpdaterState,
} from "./desktop-updater-store";

const PROVIDER_ORDER: readonly LocalProviderKind[] = ["claude", "codex", "antigravity"];

const INSTALL_METHOD_LABEL: Record<ProviderInstallMethod, string> = {
  native: "네이티브",
  npm: "npm",
  pnpm: "pnpm",
  bun: "bun",
  brew: "Homebrew",
  unknown: "미감지",
};

const APP_STATUS_META: Record<AppUpdateState["status"], { label: string; className: string }> = {
  idle: { label: "확인 전", className: "bg-surface-lowered text-quiet" },
  unsupported: { label: "개발 모드", className: "bg-surface-lowered text-quiet" },
  checking: { label: "확인 중", className: "bg-surface-lowered text-quiet" },
  up_to_date: { label: "최신 버전", className: "bg-success-quiet text-success-on-quiet" },
  available: { label: "업데이트 가능", className: "bg-info-quiet text-info-on-quiet" },
  downloading: { label: "다운로드 중", className: "bg-info-quiet text-info-on-quiet" },
  downloaded: { label: "설치 준비 완료", className: "bg-brand-quiet text-normal" },
  error: { label: "오류", className: "bg-danger-quiet text-danger" },
};

const PROVIDER_STATUS_META: Record<
  ProviderUpdateItem["status"],
  { label: string; className: string }
> = {
  idle: { label: "확인 전", className: "bg-surface-lowered text-quiet" },
  checking: { label: "확인 중", className: "bg-surface-lowered text-quiet" },
  up_to_date: { label: "최신 버전", className: "bg-success-quiet text-success-on-quiet" },
  update_available: { label: "업데이트 가능", className: "bg-warning-quiet text-warning-on-quiet" },
  updating: { label: "업데이트 중", className: "bg-info-quiet text-info-on-quiet" },
  updated: { label: "업데이트 완료", className: "bg-success-quiet text-success-on-quiet" },
  self_managed: { label: "자체 업데이트", className: "bg-surface-lowered text-quiet" },
  not_installed: { label: "미설치", className: "bg-surface-lowered text-quiet" },
  error: { label: "오류", className: "bg-danger-quiet text-danger" },
};

function formatCheckedTime(iso: string | null): string {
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

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

/**
 * 설정 → 업데이트 (/account/updates) — 데스크톱 앱 자체 + 로컬 프로바이더 CLI 통합 업데이트 관리.
 */
export function DesktopUpdatesSettingsView() {
  const snapshot = useDesktopUpdaterState();
  const checkingAll = useDesktopUpdaterCheckingAll();
  const toast = useToast();
  const isMobile = useIsMobile();
  const segmentSize = isMobile ? "m" : "s";
  const showLocalProviders = isLocalProvidersUiEnabled();
  const [platformInfo, setPlatformInfo] = useState<DesktopPlatformInfo | null>(null);
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;
    void bridge
      .getInfo()
      .then((info) => setPlatformInfo(info))
      .catch(() => undefined);
  }, []);

  if (!isDesktopRuntime()) {
    return (
      <SettingsPageFrame
        title="업데이트"
        mobileTitle="업데이트"
        backTo="/account"
        description={
          showLocalProviders
            ? "Cowork 데스크톱 앱과 로컬 CLI 프로바이더 업데이트는 데스크톱 앱에서만 관리할 수 있어요."
            : "Cowork 데스크톱 앱 업데이트는 데스크톱 앱에서만 관리할 수 있어요."
        }
      >
        <Callout color="info">
          <p>웹 브라우저에서는 서버 배포 버전이 자동으로 적용돼요.</p>
        </Callout>
      </SettingsPageFrame>
    );
  }

  const pending = getPendingUpdateSummary(snapshot);
  const appState = snapshot?.app;
  const settings = snapshot?.settings;
  const appMeta = appState ? APP_STATUS_META[appState.status] : APP_STATUS_META.idle;
  const updateAllCount =
    (showLocalProviders ? pending.providerKinds.length : 0) +
    (pending.appNeedsDownload && Boolean(appState?.canAutoInstall) ? 1 : 0);
  const canRunUpdateAll =
    showLocalProviders && Boolean(snapshot) && !snapshot!.updatingAll && updateAllCount > 0;

  const handleCheckAll = async () => {
    try {
      await checkAllUpdates({ force: true });
      toast.show({
        title: showLocalProviders
          ? "앱과 로컬 프로바이더 버전을 확인했어요."
          : "데스크톱 앱 버전을 확인했어요.",
        color: "success",
      });
    } catch (err) {
      toast.show({
        title: "업데이트 확인 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    }
  };

  const handleUpdateAll = async () => {
    try {
      await runUpdateAll();
      toast.show({ title: "일괄 업데이트 작업을 마쳤어요.", color: "success" });
    } catch (err) {
      toast.show({
        title: "일괄 업데이트 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    }
  };

  const handleCopyCommand = (command: string) => {
    void navigator.clipboard.writeText(command).then(() => {
      toast.show({ title: "업데이트 명령어를 복사했어요.", color: "neutral" });
    });
  };

  return (
    <SettingsPageFrame
      title="업데이트"
      mobileTitle="업데이트"
      backTo="/account"
      description={
        showLocalProviders
          ? "Cowork 데스크톱 앱과 PC에 설치된 로컬 프로바이더 CLI(Claude · Codex · Antigravity)를 한곳에서 최신 상태로 유지해요."
          : "Cowork 데스크톱 앱을 최신 버전으로 유지하고 릴리스 채널을 선택해요."
      }
      headerAction={
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            className="cowork-btn-secondary h-9 px-3 inline-flex items-center gap-1.5"
            disabled={checkingAll || Boolean(snapshot?.updatingAll)}
            onClick={() => void handleCheckAll()}
          >
            <Icon name="refresh" size={14} className={checkingAll ? "animate-spin" : undefined} />
            <span>
              {checkingAll ? "확인 중" : showLocalProviders ? "모두 확인" : "업데이트 확인"}
            </span>
          </button>
          {canRunUpdateAll ? (
            <button
              type="button"
              className="h-9 px-3.5 rounded-[8px] bg-brand hover:opacity-90 text-brand-on-loud text-[13px] font-medium inline-flex items-center gap-1.5"
              disabled={Boolean(snapshot?.updatingAll)}
              onClick={() => void handleUpdateAll()}
            >
              <Icon name="download" size={14} />
              <span>
                {snapshot?.updatingAll ? "업데이트 중..." : `모두 업데이트 (${updateAllCount})`}
              </span>
            </button>
          ) : null}
        </div>
      }
    >
      {/* Cowork 데스크톱 앱 자체 업데이트 */}
      <section aria-label="Cowork 데스크톱 앱" className="flex flex-col gap-3">
        <h2 className="text-[12px] font-semibold tracking-[0.02em] text-quiet m-0">
          Cowork 데스크톱 앱
        </h2>

        {!appState ? (
          <div className="p-4 rounded-[12px] bg-surface-raised border border-surface flex items-center gap-2 text-[13px] text-quiet">
            <Spinner size="s" label="업데이트 정보 불러오는 중" />
            <span>업데이트 정보를 불러오는 중...</span>
          </div>
        ) : (
          <div className="p-4 rounded-[12px] bg-surface-raised border border-surface flex flex-col gap-3">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[14.5px] font-semibold text-normal">Cowork Desktop</span>
                  <span className="text-[12px] text-quiet tabular-nums">v{appState.currentVersion}</span>
                  <span
                    className={`inline-flex items-center h-5 px-2 rounded-full text-[11px] font-medium ${appMeta.className}`}
                  >
                    {appMeta.label}
                  </span>
                  {platformInfo ? (
                    <span className="inline-flex items-center h-5 px-2 rounded-full text-[11px] font-medium bg-surface-lowered text-quiet">
                      {platformInfo.isPackaged ? "설치판" : "개발 실행"}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2.5 flex-wrap text-[12px] text-quiet">
                  {platformInfo ? (
                    <span className="tabular-nums">Electron {platformInfo.electronVersion}</span>
                  ) : null}
                  {appState.availableVersion ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-normal tabular-nums">
                        최신 v{appState.availableVersion}
                      </span>
                    </>
                  ) : null}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">마지막 확인 {formatCheckedTime(appState.checkedAt)}</span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {appState.status === "downloaded" && appState.canAutoInstall ? (
                  <button
                    type="button"
                    className="h-8 px-3.5 rounded-[7px] bg-brand hover:opacity-90 text-brand-on-loud text-[12.5px] font-medium"
                    onClick={() => void installAppUpdate()}
                  >
                    지금 재시작하여 설치
                  </button>
                ) : appState.status === "available" && appState.canAutoInstall ? (
                  <button
                    type="button"
                    className="h-8 px-3.5 rounded-[7px] bg-brand hover:opacity-90 text-brand-on-loud text-[12.5px] font-medium"
                    onClick={() => void downloadAppUpdate()}
                  >
                    다운로드
                  </button>
                ) : appState.releaseUrl && !appState.canAutoInstall ? (
                  <button
                    type="button"
                    className="cowork-btn-secondary h-8 px-3 inline-flex items-center gap-1.5"
                    onClick={() => void openExternalUrl(appState.releaseUrl!)}
                  >
                    <Icon name="external-link" size={13} />
                    <span>GitHub 릴리스 열기</span>
                  </button>
                ) : null}
              </div>
            </div>

            {appState.status === "downloading" ? (
              <div className="flex flex-col gap-1.5 pt-1">
                <ProgressBar
                  value={appState.downloadPercent ?? 0}
                  max={100}
                  label="Cowork 데스크톱 앱 다운로드 진행률"
                />
                <div className="flex items-center justify-between text-[11.5px] font-mono text-quiet">
                  <span>{appState.downloadPercent ?? 0}%</span>
                  <span>
                    {formatBytes(appState.transferredBytes)}
                    {appState.totalBytes ? ` / ${formatBytes(appState.totalBytes)}` : ""}
                  </span>
                </div>
              </div>
            ) : null}

            {appState.unsupportedReason ? (
              <p className="text-[12.5px] text-quiet m-0 pt-2 border-t border-surface">
                {appState.unsupportedReason}
              </p>
            ) : null}

            {appState.errorMessage ? (
              <p className="text-[12.5px] text-danger m-0 pt-2 border-t border-surface">
                {appState.errorMessage}
              </p>
            ) : null}

            {appState.releaseNotes ? (
              <details className="pt-2 border-t border-surface">
                <summary className="text-[12px] font-medium text-quiet hover:text-normal cursor-pointer">
                  릴리스 노트 보기
                </summary>
                <pre className="mt-2 p-3 rounded-[8px] bg-surface-lowered text-[11.5px] font-mono text-normal whitespace-pre-wrap max-h-[200px] overflow-y-auto m-0">
                  {appState.releaseNotes}
                </pre>
              </details>
            ) : null}
          </div>
        )}
      </section>

      {/* 로컬 프로바이더 CLI 업데이트 */}
      {showLocalProviders ? (
      <section aria-label="로컬 프로바이더 CLI" className="border-t border-surface pt-6 flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[12px] font-semibold tracking-[0.02em] text-quiet m-0">
            로컬 프로바이더 CLI
          </h2>
          <p className="text-[12px] text-quiet m-0">
            감지된 설치 방식(네이티브 · npm · pnpm · bun · Homebrew)에 맞춰 안전하게 업데이트해요.
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          {PROVIDER_ORDER.map((kind) => {
            const item = snapshot?.providers[kind];
            if (!item) return null;
            const meta = PROVIDER_STATUS_META[item.status];
            const isBusy = item.status === "updating" || item.status === "checking";
            const showUpdateBtn =
              item.installed &&
              item.canAutoUpdate &&
              (item.status === "update_available" ||
                item.status === "self_managed" ||
                item.status === "error");
            const logOpen = Boolean(expandedLogs[kind]);

            return (
              <div
                key={kind}
                className="p-4 rounded-[12px] bg-surface-raised border border-surface flex flex-col gap-2.5"
              >
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[14px] font-semibold text-normal">{item.label}</span>
                      <span
                        className={`inline-flex items-center h-5 px-2 rounded-full text-[11px] font-medium ${meta.className}`}
                      >
                        {meta.label}
                      </span>
                      {item.installed ? (
                        <span className="inline-flex items-center h-5 px-2 rounded-full text-[11px] font-medium bg-surface-lowered text-quiet">
                          {INSTALL_METHOD_LABEL[item.installMethod]}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap text-[12px] text-quiet font-mono">
                      <span>{item.currentVersion ? `v${item.currentVersion}` : "버전 미확인"}</span>
                      {item.latestVersion && item.latestVersion !== item.currentVersion ? (
                        <>
                          <span aria-hidden="true">→</span>
                          <span className="text-normal">v{item.latestVersion}</span>
                        </>
                      ) : null}
                      {item.minVersion ? <span>(최소 v{item.minVersion})</span> : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {showUpdateBtn ? (
                      <button
                        type="button"
                        className={
                          item.status === "update_available"
                            ? "h-8 px-3 rounded-[7px] bg-brand hover:opacity-90 text-brand-on-loud text-[12.5px] font-medium inline-flex items-center gap-1.5"
                            : "cowork-btn-secondary h-8 px-3 inline-flex items-center gap-1.5"
                        }
                        disabled={isBusy || Boolean(snapshot?.updatingAll)}
                        onClick={() => void updateLocalProviderCli(kind)}
                      >
                        {item.status === "updating" ? (
                          <Spinner size="s" label={`${item.label} 업데이트 중`} />
                        ) : (
                          <Icon name="download" size={13} />
                        )}
                        <span>
                          {item.status === "updating"
                            ? "업데이트 중..."
                            : item.status === "self_managed"
                              ? "업데이트 실행"
                              : "업데이트"}
                        </span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {item.updateCommand ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-[8px] bg-surface-lowered text-[11.5px] font-mono text-quiet">
                    <span className="truncate">{item.updateCommand}</span>
                    <button
                      type="button"
                      className="text-quiet hover:text-normal shrink-0 inline-flex items-center gap-1"
                      onClick={() => handleCopyCommand(item.updateCommand!)}
                    >
                      <Icon name="copy" size={12} />
                      <span>복사</span>
                    </button>
                  </div>
                ) : null}

                {item.errorMessage ? (
                  <p className="text-[12px] text-danger m-0">{item.errorMessage}</p>
                ) : null}

                {item.lastOutput ? (
                  <div>
                    <button
                      type="button"
                      className="text-[11.5px] text-quiet hover:text-normal inline-flex items-center gap-1"
                      onClick={() =>
                        setExpandedLogs((prev) => ({ ...prev, [kind]: !prev[kind] }))
                      }
                    >
                      <Icon name={logOpen ? "chevron-down" : "chevron-right"} size={12} />
                      <span>실행 로그 {logOpen ? "숨기기" : "보기"}</span>
                    </button>
                    {logOpen ? (
                      <pre className="mt-1.5 p-2.5 rounded-[8px] bg-surface-lowered text-[11px] font-mono text-normal whitespace-pre-wrap max-h-[180px] overflow-y-auto m-0">
                        {item.lastOutput}
                      </pre>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>
      ) : null}

      {/* 자동 업데이트 정책 */}
      {settings ? (
        <section aria-label="자동 업데이트 정책" className="border-t border-surface pt-6 flex flex-col gap-2">
          <h2 className="text-[12px] font-semibold tracking-[0.02em] text-quiet m-0">
            자동 업데이트 정책
          </h2>
          <div className="flex flex-col divide-y divide-surface">
            <div className="py-3.5 flex items-center justify-between gap-6">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13.5px] font-medium text-normal">자동 업데이트 확인</span>
                <span className="text-[12.5px] text-quiet">
                  {showLocalProviders
                    ? "앱 실행 시와 주기적으로 데스크톱 앱 및 로컬 프로바이더 새 버전을 확인해요."
                    : "앱 실행 시와 주기적으로 Cowork 데스크톱 앱 새 버전을 확인해요."}
                </span>
              </div>
              <CoworkToggle
                checked={settings.autoCheck}
                ariaLabel="자동 업데이트 확인"
                onChange={(next) => void updateUpdaterSettings({ autoCheck: next })}
              />
            </div>

            <div className="py-3.5 flex items-center justify-between gap-6">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13.5px] font-medium text-normal">
                  데스크톱 앱 자동 다운로드
                </span>
                <span className="text-[12.5px] text-quiet">
                  패키징된 설치판에서 새 릴리스를 발견하면 백그라운드에서 미리 내려받아요.
                </span>
              </div>
              <CoworkToggle
                checked={settings.autoDownload}
                ariaLabel="데스크톱 앱 자동 다운로드"
                onChange={(next) => void updateUpdaterSettings({ autoDownload: next })}
              />
            </div>

            <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13.5px] font-medium text-normal">릴리스 채널</span>
                <span className="text-[12.5px] text-quiet">
                  안정판(stable) 또는 프리릴리스(RC 포함) 업데이트 트랙을 선택해요.
                </span>
              </div>
              <SegmentedControl
                label="릴리스 채널"
                size={segmentSize}
                fit="content"
                value={settings.channel}
                onValueChange={(value) =>
                  void updateUpdaterSettings({ channel: value as UpdateChannel })
                }
                options={[
                  { value: "stable", label: "안정판" },
                  { value: "prerelease", label: "프리릴리스" },
                ]}
              />
            </div>

            {showLocalProviders ? (
            <div className="py-3.5 flex items-center justify-between gap-6">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13.5px] font-medium text-normal">
                  유휴 시 로컬 프로바이더 자동 업데이트
                </span>
                <span className="text-[12.5px] text-quiet">
                  실행 중인 로컬 대화가 없을 때 새 버전이 있는 CLI 에이전트를 자동으로 업데이트해요.
                </span>
              </div>
              <CoworkToggle
                checked={settings.autoUpdateProviders}
                ariaLabel="유휴 시 로컬 프로바이더 자동 업데이트"
                onChange={(next) => void updateUpdaterSettings({ autoUpdateProviders: next })}
              />
            </div>
            ) : null}
          </div>
        </section>
      ) : null}
    </SettingsPageFrame>
  );
}

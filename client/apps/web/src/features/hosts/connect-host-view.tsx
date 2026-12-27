import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Callout, useToast } from "@haekii-studio/ui-react";
import {
  normalizeServerUrl,
  type HostProbeBranding,
} from "@cowork/desktop-contract";
import { coworkApi } from "@/shared/api/cowork-api";
import { CoworkEntryBrandMark, EntryStageShell } from "@/shared/ui/entry-stage-shell";
import { Icon } from "@/shared/ui/icon";
import {
  probeCoworkServer,
  removeHost,
  saveProbedHostAndActivate,
  switchActiveHost,
  useHostCatalogState,
} from "./host-catalog-store";

const HOST_ACCENT_PALETTE = [
  "#14161B",
  "#2563EB",
  "#16A34A",
  "#EA580C",
  "#0D9488",
  "#7C5CE7",
  "#DC2626",
] as const;

function extractDisplayHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

interface VerifiedPreview {
  serverUrl: string;
  branding: HostProbeBranding;
}

/**
 * 데스크톱 전용 다중 Cowork 서버 연결 · 검증 · 관리 화면 (/connect).
 * 저장된 토큰 전송 전에 공개 `/api/v1/branding`의 `hostId` 및 버전을 먼저 검증합니다.
 */
export function ConnectHostView() {
  const navigate = useNavigate();
  const toast = useToast();
  const { catalog, backgroundState, hostMismatch, switchingConnectionId } =
    useHostCatalogState();

  const [urlInput, setUrlInput] = useState("");
  const [probing, setProbing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<VerifiedPreview | null>(null);
  const [labelDraft, setLabelDraft] = useState("");
  const [accentDraft, setAccentDraft] = useState<string>(HOST_ACCENT_PALETTE[0]);

  const savedProfiles = Object.values(catalog.profiles);
  const normalizedPreview = urlInput.trim() ? normalizeServerUrl(urlInput) : null;

  const handleProbe = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setPreview(null);
    setProbing(true);
    try {
      const result = await probeCoworkServer(urlInput);
      if (!result.ok) {
        setErrorMessage(result.errorMessage);
        return;
      }
      setPreview({
        serverUrl: result.serverUrl,
        branding: result.branding,
      });
      setLabelDraft(result.branding.name);
      setAccentDraft(result.branding.themeColor || HOST_ACCENT_PALETTE[0]);
    } finally {
      setProbing(false);
    }
  };

  const handleSaveAndContinue = async () => {
    if (!preview) return;
    setErrorMessage(null);
    setSaving(true);
    try {
      await saveProbedHostAndActivate({
        serverUrl: preview.serverUrl,
        branding: preview.branding,
        label: labelDraft.trim() || preview.branding.name,
        accentColor: accentDraft,
      });

      let needsSetup = false;
      try {
        const status = await coworkApi.auth.setupStatus();
        needsSetup = status.needsSetup;
      } catch {
        // 초기 상태 확인이 실패하면 로그인 화면으로 이어갑니다.
      }
      toast.show({
        title: `${labelDraft.trim() || preview.branding.name} 서버를 연결했어요`,
        color: "success",
      });
      await navigate({ to: needsSetup ? "/setup" : "/login" });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "서버 정보를 저장하지 못했어요.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSwitchSaved = async (connectionId: string) => {
    setErrorMessage(null);
    const result = await switchActiveHost(connectionId);
    if (!result.ok) {
      setErrorMessage(result.errorMessage);
      return;
    }
    await navigate({ to: result.hasCredential ? "/" : "/login" });
  };

  const handleRemoveSaved = async (connectionId: string, label: string) => {
    await removeHost(connectionId);
    toast.show({ title: `${label} 서버를 목록에서 제거했어요.`, color: "neutral" });
  };

  return (
    <EntryStageShell
      ariaLabel="Cowork 서버 연결"
      tall
      centerContent={savedProfiles.length === 0 && !preview && !hostMismatch}
      mobileBannerHeight={188}
      mobileOverlapClass="-mt-5"
      footer={
        <>
          <div className="flex items-center gap-2">
            <CoworkEntryBrandMark useWorkspaceLogo={false} />
            <span className="text-[13px] font-medium text-normal">Cowork Desktop</span>
          </div>
          <span className="font-mono text-[11.5px] text-quiet">
            {savedProfiles.length > 0 ? `${savedProfiles.length}개 서버 등록됨` : "다중 호스트"}
          </span>
        </>
      }
    >
      <header className="flex flex-col gap-1.5">
        <h1 className="text-[24px] leading-[32px] md:text-[26px] md:leading-[34px] font-semibold tracking-[-0.025em] text-normal break-keep text-balance">
          연결할 Cowork 서버를
          <br />
          입력해 주세요
        </h1>
        <p className="text-[13.5px] leading-5 text-quiet break-keep">
          전체 주소를 붙여넣으면 공개 메타 정보와 호스트 식별자를 먼저 확인해요.
        </p>
      </header>

      {hostMismatch ? (
        <Callout color="danger" size="s" role="alert">
          <div className="flex flex-col gap-2">
            <p className="font-medium">호스트 식별자 불일치가 감지되어 토큰 전송을 차단했어요.</p>
            <p className="text-[12px] opacity-90">{hostMismatch.message}</p>
            <div className="flex flex-wrap gap-2 pt-0.5">
              <button
                type="button"
                className="text-[12px] font-medium underline hover:opacity-80 active:opacity-65 transition-opacity cursor-pointer"
                onClick={() => void handleRemoveSaved(hostMismatch.connectionId, "문제 호스트")}
              >
                이 서버 제거하고 다시 등록
              </button>
            </div>
          </div>
        </Callout>
      ) : null}

      {errorMessage ? (
        <Callout color="danger" size="s" role="alert">
          <p>{errorMessage}</p>
        </Callout>
      ) : null}

      {preview ? (
        <div className="flex flex-col gap-3.5 rounded-field bg-surface-lowered p-4 border border-[var(--hkui-sys-color-surface-border)]">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-9 h-9 rounded-[10px] flex items-center justify-center text-white text-[14px] font-semibold shrink-0"
              style={{ backgroundColor: accentDraft }}
              aria-hidden="true"
            >
              {(labelDraft.trim() || preview.branding.name).slice(0, 1).toUpperCase()}
            </span>
            <div className="flex flex-col min-w-0 flex-1">
              <span className="text-[14px] font-semibold text-normal truncate">
                {preview.branding.name}
              </span>
              <span className="font-mono text-[11.5px] text-quiet truncate">
                {extractDisplayHost(preview.serverUrl)} · v{preview.branding.serverVersion}
              </span>
            </div>
            <Icon name="check-circle" variant="duotone" size={18} className="text-success shrink-0" />
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-quiet">앱에서 표시할 이름</span>
            <input
              type="text"
              className="cowork-input h-10 px-3"
              value={labelDraft}
              maxLength={120}
              onChange={(e) => setLabelDraft(e.target.value)}
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-medium text-quiet">구분 색상</span>
            <div className="flex items-center gap-2">
              {HOST_ACCENT_PALETTE.map((hex) => {
                const selected = accentDraft.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`색상 ${hex}`}
                    aria-pressed={selected}
                    onClick={() => setAccentDraft(hex)}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                      selected
                        ? "border-normal scale-110"
                        : "border-transparent hover:scale-105"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                );
              })}
            </div>
          </div>

          <p className="font-mono text-[10.5px] text-quiet truncate">
            Host ID: {preview.branding.hostId}
          </p>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAndContinue()}
              className="flex-1 h-10 px-4 rounded-field bg-brand text-brand-on-loud text-[13.5px] font-medium inline-flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-55"
            >
              {saving ? "연결 중..." : "이 서버로 계속하기"}
            </button>
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setErrorMessage(null);
              }}
              className="h-10 px-3 rounded-field bg-surface text-[13px] text-quiet hover:text-normal border border-[var(--hkui-sys-color-surface-border)]"
            >
              다시 입력
            </button>
          </div>
        </div>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(e) => void handleProbe(e)}>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-normal">Cowork 서버 주소</span>
            <input
              type="text"
              inputMode="url"
              autoComplete="url"
              placeholder="https://cowork.company.com 또는 localhost:3000"
              className="cowork-input h-12 md:h-11 px-4 md:px-3.5 font-mono text-[13px]"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              required
            />
            {normalizedPreview && normalizedPreview !== urlInput.trim() ? (
              <span className="font-mono text-[11px] text-quiet">
                연결 대상: {normalizedPreview}
              </span>
            ) : null}
          </label>

          <button
            type="submit"
            disabled={probing || !urlInput.trim()}
            className="w-full h-12 md:h-11 px-5 rounded-field bg-brand text-brand-on-loud text-[14px] font-medium inline-flex items-center justify-center gap-2 transition-opacity hover:opacity-90 disabled:opacity-55 disabled:cursor-not-allowed"
          >
            <Icon name="server" size={16} />
            <span>{probing ? "서버 확인 중..." : "연결 확인"}</span>
          </button>
        </form>
      )}

      {savedProfiles.length > 0 ? (
        <div className="flex flex-col gap-2 pt-1">
          <div className="text-[11.5px] font-semibold text-quiet">등록된 서버</div>
          <div className="flex flex-col gap-1.5">
            {savedProfiles.map((profile) => {
              const isActive = profile.connectionId === catalog.activeConnectionId;
              const bg = backgroundState[profile.connectionId];
              const unread = !isActive ? (bg?.unreadNotifications ?? 0) : 0;
              const mismatch = hostMismatch?.connectionId === profile.connectionId;
              const hasToken = Boolean(catalog.credentials[profile.connectionId]?.accessToken);
              const busy = switchingConnectionId === profile.connectionId;

              return (
                <div
                  key={profile.connectionId}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-field bg-surface-lowered border border-[var(--hkui-sys-color-surface-border)]"
                >
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSwitchSaved(profile.connectionId)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-[6px] -mx-1 px-1 py-0.5 hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          profile.accentColor || "var(--hkui-sys-color-brand-default)",
                      }}
                      aria-hidden="true"
                    />
                    <span className="flex flex-col min-w-0 flex-1">
                      <span className="text-[13px] font-medium text-normal truncate">
                        {profile.label}
                      </span>
                      <span className="font-mono text-[11px] text-quiet truncate">
                        {extractDisplayHost(profile.serverUrl)}
                        {mismatch ? " · 불일치 차단됨" : !hasToken ? " · 로그인 필요" : ""}
                      </span>
                    </span>
                    {unread > 0 ? (
                      <span className="min-w-[18px] h-[16px] px-1 rounded-full bg-brand text-brand-on-loud text-[10px] font-medium inline-flex items-center justify-center tabular-nums">
                        {unread > 99 ? "99+" : unread}
                      </span>
                    ) : isActive && !mismatch ? (
                      <span className="text-[11px] text-quiet shrink-0">현재</span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className="w-7 h-7 rounded-[6px] inline-flex items-center justify-center text-quiet hover:text-danger hover:bg-danger-quiet/50 transition-colors shrink-0"
                    aria-label={`${profile.label} 서버 제거`}
                    title="서버 제거"
                    onClick={() => void handleRemoveSaved(profile.connectionId, profile.label)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </EntryStageShell>
  );
}

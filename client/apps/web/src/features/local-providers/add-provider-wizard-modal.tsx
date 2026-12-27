import { useState } from "react";
import { Callout, TextField, useToast } from "@haekii-studio/ui-react";
import type { LocalProviderKind, LocalProviderSummary } from "@cowork/desktop-contract";
import { getDesktopBridge } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { upsertLocalProviderSummary } from "./local-provider-store";
import { ProviderBrandIcon } from "./provider-brand-icon";

const PROVIDER_CARDS: ReadonlyArray<{
  kind: LocalProviderKind;
  name: string;
  description: string;
  defaultLabel: string;
  defaultAccent: string;
  hint: string;
}> = [
  {
    kind: "claude",
    name: "Claude Code",
    description: "Anthropic Claude Code CLI 에이전트",
    defaultLabel: "Claude Code",
    defaultAccent: "#d97757",
    hint: "다중 계정은 CLAUDE_CONFIG_DIR로 분리하며 macOS 키체인 호환을 위해 HOME은 유지해요.",
  },
  {
    kind: "codex",
    name: "Codex",
    description: "OpenAI Codex app-server CLI 에이전트",
    defaultLabel: "Codex",
    defaultAccent: "#10a37f",
    hint: "다중 계정은 Shadow Home을 지정하면 auth.json과 모델 캐시만 계정별로 분리돼요.",
  },
  {
    kind: "antigravity",
    name: "Antigravity",
    description: "Google Antigravity ACP CLI (>= 1.5.1)",
    defaultLabel: "Antigravity",
    defaultAccent: "#4f8df9",
    hint: "개인 계정은 격리된 GEMINI_HOME으로 관리하며 수동 점검 시 ACP 세션을 기동하지 않아요.",
  },
];

const ACCENT_PRESETS = [
  { label: "테라코타", value: "#d97757" },
  { label: "에메랄드", value: "#10a37f" },
  { label: "코발트", value: "#4f8df9" },
  { label: "앰버", value: "#d99b26" },
  { label: "플럼", value: "#8b5cf6" },
  { label: "슬레이트", value: "#64748b" },
];

function suggestInstanceId(
  kind: LocalProviderKind,
  existing: ReadonlyArray<LocalProviderSummary>,
): string {
  const taken = new Set(existing.map((p) => p.instanceId));
  if (!taken.has(kind)) return kind;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${kind}_${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${kind}_custom`;
}

interface AddProviderWizardModalProps {
  open: boolean;
  existingProviders: ReadonlyArray<LocalProviderSummary>;
  onClose: () => void;
  onCreated: (created: LocalProviderSummary, autoLogin: boolean) => void;
}

/**
 * T3 Code 3단계 '제공자 추가' 마법사를 Haekii UI v2로 재구성한 모달입니다.
 * 1단계(제공자) → 2단계(ID) → 3단계(구성), 빠른 로그인 CTA와 직접 구성 경로를 이원화합니다.
 */
export function AddProviderWizardModal({
  open,
  existingProviders,
  onClose,
  onCreated,
}: AddProviderWizardModalProps) {
  const toast = useToast();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [kind, setKind] = useState<LocalProviderKind>("claude");
  const [label, setLabel] = useState("Claude Code");
  const [instanceId, setInstanceId] = useState(() => suggestInstanceId("claude", existingProviders));
  const [accentColor, setAccentColor] = useState("#d97757");
  const [binaryPath, setBinaryPath] = useState("");
  const [homePath, setHomePath] = useState("");
  const [shadowHomePath, setShadowHomePath] = useState("");
  const [launchArgs, setLaunchArgs] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedCard = PROVIDER_CARDS.find((c) => c.kind === kind) ?? PROVIDER_CARDS[0]!;

  const resetAndClose = () => {
    setStep(1);
    setError(null);
    setBinaryPath("");
    setHomePath("");
    setShadowHomePath("");
    setLaunchArgs("");
    onClose();
  };

  const selectKind = (nextKind: LocalProviderKind) => {
    const card = PROVIDER_CARDS.find((c) => c.kind === nextKind) ?? PROVIDER_CARDS[0]!;
    setKind(nextKind);
    setLabel(`${card.defaultLabel}${existingProviders.some((p) => p.kind === nextKind) ? " (추가)" : ""}`);
    setInstanceId(suggestInstanceId(nextKind, existingProviders));
    setAccentColor(card.defaultAccent);
    setError(null);
  };

  const submitCreate = async (autoLogin: boolean) => {
    const bridge = getDesktopBridge();
    if (!bridge?.providers.create) {
      setError("이 환경에서는 로컬 프로바이더 추가를 지원하지 않아요.");
      return;
    }
    const cleanId = instanceId.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(cleanId)) {
      setError("인스턴스 ID는 영문 소문자·숫자·밑줄·하이픈만 사용할 수 있어요.");
      return;
    }
    if (!label.trim()) {
      setError("표시 레이블을 입력해 주세요.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await bridge.providers.create({
        instanceId: cleanId,
        kind,
        label: label.trim(),
        accentColor,
        binaryPath: binaryPath.trim(),
        homePath: homePath.trim(),
        shadowHomePath: shadowHomePath.trim(),
        launchArgs: launchArgs.trim(),
        enabled: true,
      });
      upsertLocalProviderSummary(created);
      toast.show({
        title: `${created.label} 인스턴스를 추가했어요.`,
        color: "success",
      });
      resetAndClose();
      onCreated(created, autoLogin);
    } catch (err) {
      setError(err instanceof Error ? err.message : "프로바이더 추가에 실패했어요.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ResponsiveFormDialog
      id="cowork-add-local-provider-dialog"
      open={open}
      label="제공자 추가"
      size="m"
      onClose={resetAndClose}
    >
      <div className="flex flex-col gap-4 p-5 md:p-0">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-[16px] font-semibold text-normal m-0">제공자 추가</h2>
            <p className="text-[12.5px] text-quiet m-0">
              이 기기에 설치된 CLI 에이전트 인스턴스를 추가하고 계정을 분리해 관리해요.
            </p>
          </div>
          <button
            type="button"
            className="w-7 h-7 rounded-[6px] bg-surface-lowered text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active inline-flex items-center justify-center shrink-0 transition-colors"
            aria-label="닫기"
            onClick={resetAndClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        {/* 단계 표시 바 */}
        <ol className="flex items-center gap-2 list-none p-0 m-0 text-[12px]">
          {(
            [
              { num: 1, title: "제공자" },
              { num: 2, title: "ID" },
              { num: 3, title: "구성" },
            ] as const
          ).map((item, idx) => {
            const active = step === item.num;
            const done = step > item.num;
            return (
              <li key={item.num} className="flex items-center gap-2">
                {idx > 0 ? <span className="w-5 h-px bg-surface-lowered" aria-hidden="true" /> : null}
                <span
                  className={
                    active
                      ? "inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-brand text-brand-on-loud font-medium"
                      : done
                        ? "inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-surface-lowered text-normal font-medium"
                        : "inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-surface-lowered text-quiet"
                  }
                >
                  <span>{item.num}</span>
                  <span>{item.title}</span>
                </span>
              </li>
            );
          })}
        </ol>

        {error ? (
          <Callout color="danger" size="s" role="alert">
            <p>{error}</p>
          </Callout>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {PROVIDER_CARDS.map((card) => {
                const selected = kind === card.kind;
                return (
                  <button
                    key={card.kind}
                    type="button"
                    onClick={() => selectKind(card.kind)}
                    className={`p-3.5 rounded-[10px] border text-left flex flex-col gap-2 cursor-pointer transition-colors ${
                      selected
                        ? "bg-surface-selected border-brand"
                        : "bg-surface border-surface hover:bg-surface-hover active:bg-surface-active"
                    }`}
                  >
                    <span className="inline-flex items-center justify-between w-full">
                      <span className="w-9 h-9 rounded-[9px] bg-surface-lowered border border-surface inline-flex items-center justify-center shrink-0 text-normal">
                        <ProviderBrandIcon kind={card.kind} size={22} />
                      </span>
                      {selected ? (
                        <Icon name="check-circle" variant="duotone" size={16} className="text-normal" />
                      ) : null}
                    </span>
                    <span className="flex flex-col gap-0.5">
                      <span className="text-[13.5px] font-semibold text-normal">{card.name}</span>
                      <span className="text-[11.5px] text-quiet leading-4">{card.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <Callout color="info" size="s">
              <p>{selectedCard.hint}</p>
            </Callout>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-surface">
              <button
                type="button"
                className="cowork-btn-secondary h-9 px-3.5"
                onClick={() => setStep(2)}
                disabled={submitting}
              >
                직접 구성
              </button>
              <button
                type="button"
                className="h-9 px-4 rounded-[8px] bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[13px] font-medium transition-opacity disabled:opacity-50"
                disabled={submitting}
                onClick={() => void submitCreate(true)}
              >
                {submitting ? "추가 중..." : `${selectedCard.name}에 로그인`}
              </button>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-normal">레이블</span>
                <TextField
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={`예: ${selectedCard.defaultLabel} (업무용)`}
                  maxLength={80}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-normal">인스턴스 ID</span>
                <TextField
                  type="text"
                  value={instanceId}
                  onChange={(e) => setInstanceId(e.target.value)}
                  placeholder={`${kind}_2`}
                  className="font-mono"
                  maxLength={64}
                />
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">강조 색상</span>
              <div className="flex items-center gap-2 flex-wrap">
                {ACCENT_PRESETS.map((preset) => {
                  const active = accentColor === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setAccentColor(preset.value)}
                      aria-label={preset.label}
                      aria-pressed={active}
                      className={`h-8 px-2.5 rounded-[7px] border inline-flex items-center gap-1.5 text-[12px] cursor-pointer transition-colors ${
                        active
                          ? "bg-surface-selected border-brand text-normal font-medium"
                          : "bg-surface border-surface text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active"
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: preset.value }}
                      />
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-surface">
              <button
                type="button"
                className="cowork-btn-secondary h-9 px-3.5"
                onClick={() => setStep(1)}
              >
                이전
              </button>
              <button
                type="button"
                className="h-9 px-4 rounded-[8px] bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[13px] font-medium transition-opacity"
                onClick={() => setStep(3)}
              >
                다음
              </button>
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">
                바이너리 경로 <span className="text-quiet font-normal">(비우면 PATH에서 자동 탐색)</span>
              </span>
              <TextField
                type="text"
                value={binaryPath}
                onChange={(e) => setBinaryPath(e.target.value)}
                placeholder={kind === "antigravity" ? "agy" : kind}
                className="font-mono"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">
                {kind === "claude"
                  ? "CLAUDE_CONFIG_DIR 경로 (선택)"
                  : kind === "codex"
                    ? "공유 CODEX_HOME 경로 (선택)"
                    : "격리 프로필 디렉토리 (선택)"}
              </span>
              <TextField
                type="text"
                value={homePath}
                onChange={(e) => setHomePath(e.target.value)}
                placeholder="비우면 기본 경로 사용"
                className="font-mono"
              />
            </label>

            {kind === "codex" ? (
              <label className="flex flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-normal">
                  Shadow Home 경로 <span className="text-quiet font-normal">(계정별 auth 분리용)</span>
                </span>
                <TextField
                  type="text"
                  value={shadowHomePath}
                  onChange={(e) => setShadowHomePath(e.target.value)}
                  placeholder="예: ~/.codex-work"
                  className="font-mono"
                />
              </label>
            ) : null}

            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">추가 실행 인수 (선택)</span>
              <TextField
                type="text"
                value={launchArgs}
                onChange={(e) => setLaunchArgs(e.target.value)}
                placeholder="예: --profile work"
                className="font-mono"
              />
            </label>

            <div className="flex items-center justify-between pt-2 border-t border-surface">
              <button
                type="button"
                className="cowork-btn-secondary h-9 px-3.5"
                onClick={() => setStep(2)}
                disabled={submitting}
              >
                이전
              </button>
              <button
                type="button"
                className="h-9 px-4 rounded-[8px] bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[13px] font-medium transition-opacity disabled:opacity-50"
                disabled={submitting}
                onClick={() => void submitCreate(false)}
              >
                {submitting ? "추가 중..." : "인스턴스 추가"}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </ResponsiveFormDialog>
  );
}

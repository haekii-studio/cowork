import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SegmentedControl, TextField, TimePicker, useToast } from "@haekii-studio/ui-react";
import {
  extractChatPrefs,
  extractNotifyPrefs,
  useMyPreferencesQuery,
  useSavePreferencesMutation,
  type AccountNotificationPrefs,
  type ClockFormat,
  type GlobalNotifyLevel,
  type MobilePushDelaySeconds,
} from "@/features/account";
import { PushDevicesSection } from "@/features/notifications";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";

export const Route = createFileRoute("/_app/account/notifications")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.myPreferences,
      queryFn: () => coworkApi.auth.getMyPreferences(),
      staleTime: 30_000,
    }),
  component: AccountNotificationsPage,
});

const GLOBAL_NOTIFY_OPTIONS: ReadonlyArray<{
  id: GlobalNotifyLevel;
  title: string;
  badge?: string;
  desc: string;
}> = [
  { id: "all", title: "모든 메시지", desc: "참여 채널 전체의 새 메시지를 알려요." },
  {
    id: "mentions",
    title: "@멘션 및 DM만",
    badge: "권장 기본값",
    desc: "나를 부른 멘션과 1:1 대화만 알림을 보내요.",
  },
  { id: "off", title: "끄기", desc: "알림을 띄우지 않고 받은함에만 조용히 기록해요." },
];

/**
 * S-2. 개인 설정 · 알림 · 방해 금지 (/account/notifications).
 */
function AccountNotificationsPage() {
  const prefsQuery = useMyPreferencesQuery();
  const saved = extractNotifyPrefs(prefsQuery.data);
  const { clockFormat } = extractChatPrefs(prefsQuery.data);
  return (
    <AccountNotificationsEditor
      key={prefsQuery.data?.updatedAt ?? "loading"}
      saved={saved}
      clockFormat={clockFormat}
    />
  );
}

function AccountNotificationsEditor({
  saved,
  clockFormat,
}: {
  saved: AccountNotificationPrefs;
  clockFormat: ClockFormat;
}) {
  const toast = useToast();
  const savePreferences = useSavePreferencesMutation();
  const [draft, setDraft] = useState<AccountNotificationPrefs>(saved);
  const [keywordInput, setKeywordInput] = useState("");

  const isDirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const handleSave = () => {
    void savePreferences({ notificationPrefs: draft })
      .then(() => toast.show({ title: "알림 설정을 저장했어요.", color: "success" }))
      .catch(() => toast.show({ title: "알림 설정을 저장하지 못했어요.", color: "danger" }));
  };

  const handleReset = () => {
    setDraft(saved);
    setKeywordInput("");
  };

  const addKeyword = () => {
    const trimmed = keywordInput.trim();
    if (!trimmed) return;
    if (draft.keywords.includes(trimmed)) {
      setKeywordInput("");
      return;
    }
    setDraft((prev) => ({ ...prev, keywords: [...prev.keywords, trimmed] }));
    setKeywordInput("");
  };

  const removeKeyword = (word: string) => {
    setDraft((prev) => ({
      ...prev,
      keywords: prev.keywords.filter((w) => w !== word),
    }));
  };

  return (
    <SettingsPageFrame
      title="알림 · 방해 금지"
      mobileTitle="알림 · 방해 금지"
      backTo="/account"
      description="전역 알림 기준과 방해 금지 시간대를 설정해요."
      footer={
        <DirtyActionBar dirty={isDirty} onReset={handleReset} onSave={handleSave} />
      }
    >
      {/* 1. 이 기기 푸시 · 브라우저 알림 */}
      <PushDevicesSection pushEnabled={draft.pushEnabled} />

      {/* 2. 전역 기본 알림 */}
      <section
        aria-label="전역 기본 알림"
        className="border-t border-surface pt-6 flex flex-col gap-2.5"
      >
        <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
          전역 기본 알림
        </h2>
        <div role="radiogroup" aria-label="전역 알림 수준" className="flex flex-col gap-1.5">
          {GLOBAL_NOTIFY_OPTIONS.map((opt) => {
            const selected = draft.globalLevel === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setDraft((prev) => ({ ...prev, globalLevel: opt.id }))}
                className={
                  selected
                    ? "w-full text-left px-4 py-3 rounded-field bg-brand-quiet flex items-center justify-between gap-3 transition-colors"
                    : "w-full text-left px-4 py-3 rounded-field hover:bg-surface-hover active:bg-surface-active flex items-center justify-between gap-3 transition-colors"
                }
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13.5px] font-medium text-normal">{opt.title}</span>
                    {opt.badge ? (
                      <span className="inline-flex items-center h-5 px-1.5 rounded-selector bg-surface-lowered text-[10.5px] font-medium text-quiet">
                        {opt.badge}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[12px] text-quiet">{opt.desc}</span>
                </div>
                <span
                  aria-hidden="true"
                  className={
                    selected
                      ? "w-[18px] h-[18px] rounded-full border-2 border-brand flex items-center justify-center shrink-0"
                      : "w-[18px] h-[18px] rounded-full border-2 border-quiet/35 flex items-center justify-center shrink-0"
                  }
                >
                  {selected ? <span className="w-2 h-2 rounded-full bg-brand" /> : null}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. 방해 금지 예약 */}
      <section aria-label="방해 금지 예약" className="border-t border-surface pt-6 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-6">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="text-[13.5px] font-medium text-normal">방해 금지 예약</h2>
            <p className="text-[12.5px] text-quiet">
              정한 시간 동안은 멘션과 메시지 알림을 조용히 모아 두어요.
            </p>
          </div>
          <CoworkToggle
            checked={draft.dndEnabled}
            ariaLabel="방해 금지 예약"
            onChange={(next) => setDraft((prev) => ({ ...prev, dndEnabled: next }))}
          />
        </div>

        {draft.dndEnabled ? (
          <div className="flex flex-col gap-3 pl-0 md:pl-1">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[13px] font-medium text-normal w-[108px] shrink-0">
                평일 무음 시간
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <TimePicker
                  value={draft.dndStart}
                  onValueChange={(next) => setDraft((prev) => ({ ...prev, dndStart: next }))}
                  hourCycle={clockFormat === "24h" ? "24" : "12"}
                  label="방해 금지 시작 시간"
                  className="w-[152px] shrink-0"
                />
                <span className="text-quiet text-[13px]">~</span>
                <TimePicker
                  value={draft.dndEnd}
                  onValueChange={(next) => setDraft((prev) => ({ ...prev, dndEnd: next }))}
                  hourCycle={clockFormat === "24h" ? "24" : "12"}
                  label="방해 금지 종료 시간"
                  className="w-[152px] shrink-0"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-6 py-1">
              <span className="text-[13px] font-medium text-normal">주말(토 · 일) 전체 무음</span>
              <CoworkToggle
                checked={draft.dndWeekends}
                ariaLabel="주말 전체 무음"
                onChange={(next) => setDraft((prev) => ({ ...prev, dndWeekends: next }))}
              />
            </div>
          </div>
        ) : null}
      </section>

      {/* 3. 수신 채널 · 우선순위 */}
      <section aria-label="수신 채널" className="border-t border-surface pt-6 flex flex-col divide-y divide-surface">
        <div className="py-3.5 flex items-center justify-between gap-6">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">데스크톱 · 모바일 푸시 알림</span>
            <span className="text-[12.5px] text-quiet">
              창이 닫혀 있을 때도 멘션과 DM을 받아요.
            </span>
          </div>
          <CoworkToggle
            checked={draft.pushEnabled}
            ariaLabel="데스크톱 및 모바일 푸시 알림"
            onChange={(next) => setDraft((prev) => ({ ...prev, pushEnabled: next }))}
          />
        </div>

        <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">PC 사용 중 모바일 알림 지연</span>
            <span className="text-[12.5px] text-quiet">
              PC를 활발히 쓰는 동안 다른 방 알림을 잠시 보류해요. 그 안에 확인하면 모바일 푸시를 생략해요.
            </span>
          </div>
          <SegmentedControl
            label="PC 사용 중 모바일 알림 지연"
            size="m"
            fit="content"
            value={String(draft.mobilePushDelaySeconds)}
            onValueChange={(next) =>
              setDraft((prev) => ({
                ...prev,
                mobilePushDelaySeconds: Number(next) as MobilePushDelaySeconds,
              }))
            }
            options={[
              { value: "0", label: "즉시(0초)" },
              { value: "15", label: "15초(권장)" },
              { value: "30", label: "30초" },
              { value: "60", label: "1분" },
            ]}
          />
        </div>

        <div className="py-3.5 flex items-center justify-between gap-6">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">오프라인 이메일 요약</span>
            <span className="text-[12.5px] text-quiet">
              30분 이상 읽지 않은 멘션만 메일로 모아서 보내요.
            </span>
          </div>
          <CoworkToggle
            checked={draft.emailDigestEnabled}
            ariaLabel="오프라인 이메일 요약"
            onChange={(next) => setDraft((prev) => ({ ...prev, emailDigestEnabled: next }))}
          />
        </div>

        <div className="py-3.5 flex items-center justify-between gap-6">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">에이전트 승인 요청 우선 알림</span>
            <span className="text-[12.5px] text-quiet">
              방해 금지 중에도 쓰기 승인 요청은 즉시 알려요.
            </span>
          </div>
          <CoworkToggle
            checked={draft.approvalPriorityEnabled}
            ariaLabel="에이전트 승인 요청 우선 알림"
            onChange={(next) => setDraft((prev) => ({ ...prev, approvalPriorityEnabled: next }))}
          />
        </div>

        <div className="py-3.5 flex items-center justify-between gap-6">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">알림음 재생</span>
            <span className="text-[12.5px] text-quiet">
              새 멘션이나 승인 요청이 도착할 때 짧은 효과음을 재생해요.
            </span>
          </div>
          <CoworkToggle
            checked={draft.soundEnabled}
            ariaLabel="알림음 재생"
            onChange={(next) => setDraft((prev) => ({ ...prev, soundEnabled: next }))}
          />
        </div>
      </section>

      {/* 5. 키워드 알림 */}
      <section aria-label="키워드 알림" className="border-t border-surface pt-6 flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
            키워드 알림
          </h2>
          <p className="text-[12.5px] text-quiet">
            이 단어가 포함된 메시지는 멘션이 없어도 바로 알려요.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {draft.keywords.map((word) => (
            <span
              key={word}
              className="inline-flex items-center gap-1 h-9 md:h-8 pl-3 pr-1.5 rounded-full bg-surface-lowered text-[13px] font-medium text-normal"
            >
              <span>{word}</span>
              <button
                type="button"
                aria-label={`${word} 키워드 삭제`}
                onClick={() => removeKeyword(word)}
                className="w-7 h-7 rounded-full text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active inline-flex items-center justify-center transition-colors"
              >
                <Icon name="close" size={13} />
              </button>
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2 max-w-[360px]">
          <TextField
            type="text"
            aria-label="새 키워드"
            value={keywordInput}
            onChange={(e) => setKeywordInput(e.target.value)}
            placeholder="새 키워드 입력"
            className="flex-1"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addKeyword();
              }
            }}
          />
          <button
            type="button"
            onClick={addKeyword}
            disabled={!keywordInput.trim()}
            className="cowork-btn-secondary px-3.5 shrink-0 disabled:opacity-50"
          >
            + 추가
          </button>
        </div>
      </section>
    </SettingsPageFrame>
  );
}

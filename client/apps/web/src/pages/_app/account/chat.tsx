import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useToast } from "@haekii-studio/ui-react";
import {
  extractChatPrefs,
  useMyPreferencesQuery,
  useSavePreferencesMutation,
  type AccountChatPrefs,
} from "@/features/account/account-prefs-adapter";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";

export const Route = createFileRoute("/_app/account/chat")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.myPreferences,
      queryFn: () => coworkApi.auth.getMyPreferences(),
      staleTime: 30_000,
    }),
  component: AccountChatAgentPage,
});

/**
 * S-3. 개인 설정 · 채팅 · 에이전트 (/account/chat).
 */
function AccountChatAgentPage() {
  const prefsQuery = useMyPreferencesQuery();
  const saved = extractChatPrefs(prefsQuery.data);
  return (
    <AccountChatAgentEditor
      key={prefsQuery.data?.updatedAt ?? "loading"}
      saved={saved}
    />
  );
}

function AccountChatAgentEditor({ saved }: { saved: AccountChatPrefs }) {
  const toast = useToast();
  const savePreferences = useSavePreferencesMutation();
  const [draft, setDraft] = useState<AccountChatPrefs>(saved);

  const isDirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const handleSave = () => {
    void savePreferences({ chatPrefs: draft })
      .then(() =>
        toast.show({ title: "채팅과 에이전트 표시 설정을 저장했어요.", color: "success" }),
      )
      .catch(() => toast.show({ title: "설정을 저장하지 못했어요.", color: "danger" }));
  };

  const handleReset = () => {
    setDraft(saved);
  };

  const revokeToolGrant = (id: string, toolName: string) => {
    const next = {
      ...draft,
      allowedTools: draft.allowedTools.filter((item) => item.id !== id),
    };
    setDraft(next);
    void savePreferences({ chatPrefs: next })
      .then(() => toast.show({ title: `${toolName} 자동 허용을 철회했어요.`, color: "neutral" }))
      .catch(() => toast.show({ title: "철회에 실패했어요.", color: "danger" }));
  };

  return (
    <SettingsPageFrame
      title="채팅 · 에이전트"
      mobileTitle="채팅 · 에이전트"
      backTo="/account"
      description="메시지 작성 방식과 에이전트 응답 표시 수준을 조절해요."
      footer={
        <DirtyActionBar dirty={isDirty} onReset={handleReset} onSave={handleSave} />
      }
    >
      {/* 1. 메시지 작성 · 타임라인 */}
      <section aria-label="메시지 작성 및 타임라인" className="flex flex-col divide-y divide-surface">
        <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">메시지 전송 키</span>
            <span className="text-[12.5px] text-quiet">
              긴 에이전트 지시문을 자주 쓴다면 Ctrl+Enter가 안전해요.
            </span>
          </div>
          <div className="inline-flex p-[3px] rounded-[9px] bg-surface-lowered gap-0.5 self-start sm:self-auto shrink-0">
            {(
              [
                { id: "enter", label: "Enter" },
                { id: "ctrl_enter", label: "Ctrl+Enter" },
              ] as const
            ).map((opt) => {
              const active = draft.sendKey === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDraft((prev) => ({ ...prev, sendKey: opt.id }))}
                  className={
                    active
                      ? "h-9 md:h-7 px-3.5 md:px-3 rounded-[6px] bg-surface text-normal text-[13px] md:text-[12.5px] font-medium border border-surface"
                      : "h-9 md:h-7 px-3.5 md:px-3 rounded-[6px] text-quiet hover:text-normal text-[13px] md:text-[12.5px] font-medium"
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">대화 타임라인 밀도</span>
            <span className="text-[12.5px] text-quiet">
              여백을 줄여 한 화면에 더 많은 대화를 보여 줘요.
            </span>
          </div>
          <div className="inline-flex p-[3px] rounded-[9px] bg-surface-lowered gap-0.5 self-start sm:self-auto shrink-0">
            {(
              [
                { id: "comfortable", label: "편안하게" },
                { id: "compact", label: "컴팩트" },
              ] as const
            ).map((opt) => {
              const active = draft.density === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDraft((prev) => ({ ...prev, density: opt.id }))}
                  className={
                    active
                      ? "h-9 md:h-7 px-3.5 md:px-3 rounded-[6px] bg-surface text-normal text-[13px] md:text-[12.5px] font-medium border border-surface"
                      : "h-9 md:h-7 px-3.5 md:px-3 rounded-[6px] text-quiet hover:text-normal text-[13px] md:text-[12.5px] font-medium"
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">시간 표기</span>
            <span className="text-[12.5px] text-quiet">메시지 타임스탬프 표시 형식을 골라요.</span>
          </div>
          <div className="inline-flex p-[3px] rounded-[9px] bg-surface-lowered gap-0.5 self-start sm:self-auto shrink-0">
            {(
              [
                { id: "24h", label: "24시간" },
                { id: "12h", label: "12시간" },
              ] as const
            ).map((opt) => {
              const active = draft.clockFormat === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDraft((prev) => ({ ...prev, clockFormat: opt.id }))}
                  className={
                    active
                      ? "h-9 md:h-7 px-3.5 md:px-3 rounded-[6px] bg-surface text-normal text-[13px] md:text-[12.5px] font-medium border border-surface"
                      : "h-9 md:h-7 px-3.5 md:px-3 rounded-[6px] text-quiet hover:text-normal text-[13px] md:text-[12.5px] font-medium"
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="py-3.5 flex items-center justify-between gap-6">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">링크 미리보기 · 코드 줄바꿈</span>
            <span className="text-[12.5px] text-quiet">
              공유한 링크 카드와 긴 코드 블록의 자동 줄바꿈을 표시해요.
            </span>
          </div>
          <CoworkToggle
            checked={draft.linkPreviews && draft.codeWrap}
            ariaLabel="링크 미리보기 및 코드 줄바꿈"
            onChange={(next) =>
              setDraft((prev) => ({ ...prev, linkPreviews: next, codeWrap: next }))
            }
          />
        </div>
      </section>

      {/* 2. 에이전트 표시 선호 */}
      <section
        aria-label="에이전트 표시 선호"
        className="border-t border-surface pt-6 flex flex-col gap-2"
      >
        <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
          에이전트 표시 선호
        </h2>
        <div className="flex flex-col divide-y divide-surface">
          <div className="py-3.5 flex items-center justify-between gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">생각 과정 기본 펼침</span>
              <span className="text-[12.5px] text-quiet">
                끄면 1줄 요약으로 접혀서 깔끔하게 보여요.
              </span>
            </div>
            <CoworkToggle
              checked={draft.expandThinking}
              ariaLabel="생각 과정 기본 펼침"
              onChange={(next) => setDraft((prev) => ({ ...prev, expandThinking: next }))}
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">도구 입출력 상세 표시</span>
              <span className="text-[12.5px] text-quiet">
                에이전트가 호출한 인자와 결과 미리보기를 표시해요.
              </span>
            </div>
            <CoworkToggle
              checked={draft.showToolPayload}
              ariaLabel="도구 입출력 상세 표시"
              onChange={(next) => setDraft((prev) => ({ ...prev, showToolPayload: next }))}
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13.5px] font-medium text-normal">모델 · 소요 시간 메타 표시</span>
              <span className="text-[12.5px] text-quiet">
                응답 하단에 사용한 모델 이름과 응답 시간을 함께 보여 줘요.
              </span>
            </div>
            <CoworkToggle
              checked={draft.showModelMeta}
              ariaLabel="모델 및 소요 시간 메타 표시"
              onChange={(next) => setDraft((prev) => ({ ...prev, showModelMeta: next }))}
            />
          </div>
        </div>
      </section>

      {/* 3. 내가 항상 허용한 도구 */}
      <section
        aria-label="내가 항상 허용한 도구"
        className="border-t border-surface pt-6 flex flex-col gap-3"
      >
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
            내가 항상 허용한 도구
          </h2>
          <p className="text-[12.5px] text-quiet">
            승인 카드에서 &apos;항상 허용&apos;을 선택한 도구 목록이에요. 언제든 철회할 수 있어요.
          </p>
        </div>

        {draft.allowedTools.length === 0 ? (
          <p className="text-[13px] text-quiet py-4 m-0">
            항상 허용으로 등록한 도구가 없어요.
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-surface">
            {draft.allowedTools.map((grant) => (
              <div key={grant.id} className="py-3 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[13.5px] font-mono font-medium text-normal truncate">
                    {grant.toolName}
                  </span>
                  <span className="text-[12px] text-quiet truncate">
                    {grant.scopeLabel} · {grant.grantedDate} 허용
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => revokeToolGrant(grant.id, grant.toolName)}
                  className="cowork-btn-secondary h-8 px-3 text-danger shrink-0"
                >
                  철회
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </SettingsPageFrame>
  );
}

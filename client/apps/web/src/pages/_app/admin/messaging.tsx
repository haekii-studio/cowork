import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Select, Spinner, useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { AdminMessagingPolicyView } from "@/shared/api/types";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";

export const Route = createFileRoute("/_app/admin/messaging")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.adminMessagingPolicy,
        queryFn: () => coworkApi.adminMessaging.getPolicy(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.messagingRooms,
        queryFn: () => coworkApi.messaging.listRooms(),
      }),
    ]),
  component: AdminMessagingPolicyPage,
});

const EDIT_WINDOW_OPTIONS = [
  { value: 1, label: "1시간 이내" },
  { value: 24, label: "24시간 이내" },
  { value: 168, label: "7일 이내" },
  { value: 0, label: "언제든 수정 가능" },
];

const ATTACHMENT_LIMIT_OPTIONS = [10, 25, 50, 100];

const ROLE_CANDIDATES = ["소유자", "관리자", "멤버"];

/**
 * S-5. 관리자 · 워크스페이스 · 메시징 (/admin/messaging).
 * 기본 입실 채널, 메시지 수정·보존, 첨부 제한, 에이전트 승인 및 예산 한도를 관리해요.
 */
function AdminMessagingPolicyPage() {
  const policyQuery = useQuery({
    queryKey: coworkQueryKeys.adminMessagingPolicy,
    queryFn: () => coworkApi.adminMessaging.getPolicy(),
  });

  if (policyQuery.isLoading || !policyQuery.data) {
    return (
      <SettingsPageFrame
        title="메시징 · 거버넌스"
        mobileTitle="메시징"
        backTo="/admin"
        description="기본 채널, 메시지 수정·보존, 첨부 제한, 에이전트 승인 및 예산 한도를 관리해요."
      >
        <div className="py-16 flex justify-center">
          <Spinner label="메시징 정책 불러오는 중" />
        </div>
      </SettingsPageFrame>
    );
  }

  return (
    <AdminMessagingPolicyEditor
      key={policyQuery.data.updatedAt}
      saved={policyQuery.data}
    />
  );
}

function AdminMessagingPolicyEditor({ saved }: { saved: AdminMessagingPolicyView }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<AdminMessagingPolicyView>(saved);
  const [addChannelId, setAddChannelId] = useState("");

  const saveMutation = useMutation({
    mutationFn: () =>
      coworkApi.adminMessaging.updatePolicy({
        defaultChannelIds: draft.defaultChannelIds,
        editWindowHours: draft.editWindowHours,
        maxAttachmentMb: draft.maxAttachmentMb,
        linkPreviewEnabled: draft.linkPreviewEnabled,
        approvalRoles: draft.approvalRoles,
        monthlyBudgetUsd: draft.monthlyBudgetUsd,
        allowModelOverride: draft.allowModelOverride,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(coworkQueryKeys.adminMessagingPolicy, updated);
      setDraft(updated);
      toast.show({ title: "메시징 정책을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "저장에 실패했어요.",
        color: "danger",
      });
    },
  });

  const roomsQuery = useQuery({
    queryKey: coworkQueryKeys.messagingRooms,
    queryFn: () => coworkApi.messaging.listRooms(),
    staleTime: 30_000,
  });

  const groupRooms = useMemo(
    () => (roomsQuery.data ?? []).filter((r) => r.kind === "group"),
    [roomsQuery.data],
  );

  const selectedChannels = useMemo(
    () =>
      draft.defaultChannelIds
        .map((id) => groupRooms.find((r) => r.id === id))
        .filter((r): r is NonNullable<typeof r> => Boolean(r)),
    [draft.defaultChannelIds, groupRooms],
  );

  const addableChannels = useMemo(
    () => groupRooms.filter((r) => !draft.defaultChannelIds.includes(r.id)),
    [groupRooms, draft.defaultChannelIds],
  );

  const isDirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const usagePercent =
    draft.monthlyBudgetUsd > 0
      ? Math.min(100, Math.round((draft.currentMonthUsageUsd / draft.monthlyBudgetUsd) * 100))
      : 0;

  const handleSave = () => {
    saveMutation.mutate();
  };

  const handleReset = () => {
    setDraft(saved);
    setAddChannelId("");
  };

  const toggleApprovalRole = (role: string) => {
    setDraft((prev) => {
      const exists = prev.approvalRoles.includes(role);
      const next = exists
        ? prev.approvalRoles.filter((r) => r !== role)
        : [...prev.approvalRoles, role];
      return { ...prev, approvalRoles: next };
    });
  };

  return (
    <SettingsPageFrame
      title="메시징 · 거버넌스"
      mobileTitle="메시징"
      backTo="/admin"
      description="기본 채널, 메시지 수정·보존, 첨부 제한, 에이전트 승인 및 예산 한도를 관리해요."
      footer={
        <DirtyActionBar dirty={isDirty} onReset={handleReset} onSave={handleSave} />
      }
    >
      {/* 1. 기본 채널 · 메시지 정책 */}
      <section aria-label="기본 채널 및 메시지 정책" className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-[13.5px] font-medium text-normal">신규 멤버 기본 입실 채널</h2>
            <p className="text-[12.5px] text-quiet">
              초대를 수락하면 자동으로 참여할 공개 채널이에요.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedChannels.length === 0 ? (
              <span className="text-[12.5px] text-quiet">아직 지정된 기본 채널이 없어요.</span>
            ) : (
              selectedChannels.map((room) => (
                <span
                  key={room.id}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-surface-lowered text-[13px] font-medium text-normal"
                >
                  <span># {room.title}</span>
                  <button
                    type="button"
                    aria-label={`${room.title} 채널 제거`}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        defaultChannelIds: prev.defaultChannelIds.filter((id) => id !== room.id),
                      }))
                    }
                    className="text-quiet hover:text-normal inline-flex items-center"
                  >
                    <Icon name="close" size={12} />
                  </button>
                </span>
              ))
            )}
          </div>
          {addableChannels.length > 0 ? (
            <div className="flex items-center gap-2 max-w-[360px] pt-1">
              <Select
                size="s"
                value={addChannelId}
                onChange={(e) => setAddChannelId(e.target.value)}
                className="flex-1"
                aria-label="추가할 채널 선택"
              >
                <option value="">채널 선택</option>
                {addableChannels.map((room) => (
                  <option key={room.id} value={room.id}>
                    # {room.title}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                disabled={!addChannelId}
                onClick={() => {
                  if (!addChannelId) return;
                  setDraft((prev) => ({
                    ...prev,
                    defaultChannelIds: [...prev.defaultChannelIds, addChannelId],
                  }));
                  setAddChannelId("");
                }}
                className="cowork-btn-secondary h-9 px-3.5 shrink-0 disabled:opacity-50"
              >
                + 채널 추가
              </button>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-4 pt-2 border-t border-surface">
          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">메시지 수정 허용 시간</span>
            <Select
              value={draft.editWindowHours}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  editWindowHours: Number(e.target.value),
                }))
              }
            >
              {EDIT_WINDOW_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </label>

          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">첨부 파일 최대 용량</span>
            <Select
              value={draft.maxAttachmentMb}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  maxAttachmentMb: Number(e.target.value),
                }))
              }
            >
              {ATTACHMENT_LIMIT_OPTIONS.map((mb) => (
                <option key={mb} value={mb}>
                  {mb} MB
                </option>
              ))}
            </Select>
          </label>
        </div>

        <div className="pt-2 border-t border-surface flex items-center justify-between gap-6">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">
              외부 URL 미리보기 (SSRF 보호 적용)
            </span>
            <span className="text-[12.5px] text-quiet">
              사설망 주소와 메타데이터 IP는 서버에서 항상 차단해요.
            </span>
          </div>
          <CoworkToggle
            checked={draft.linkPreviewEnabled}
            ariaLabel="외부 URL 미리보기"
            onChange={(next) => setDraft((prev) => ({ ...prev, linkPreviewEnabled: next }))}
          />
        </div>
      </section>

      {/* 2. 에이전트 도구 승인 · 토큰 예산 */}
      <section
        aria-label="에이전트 도구 승인 및 토큰 예산"
        className="border-t border-surface pt-6 flex flex-col gap-5"
      >
        <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
          에이전트 도구 승인 · 토큰 예산
        </h2>

        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-normal">쓰기 승인 가능 역할</span>
          <div className="flex flex-wrap items-center gap-2">
            {ROLE_CANDIDATES.map((role) => {
              const active = draft.approvalRoles.includes(role);
              return (
                <button
                  key={role}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleApprovalRole(role)}
                  className={
                    active
                      ? "h-9 md:h-8 px-3.5 rounded-full bg-brand text-brand-on-loud text-[12.5px] font-medium"
                      : "h-9 md:h-8 px-3.5 rounded-full bg-surface-lowered text-quiet hover:text-normal text-[12.5px] font-medium"
                  }
                >
                  {role}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-[13px] font-medium text-normal">월간 토큰 예산 상한</span>
              <span className="text-[12px] text-quiet">도달 시 관리자에게 경고 알림을 보내요.</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] text-quiet">$</span>
              <input
                type="number"
                min={10}
                max={10000}
                value={draft.monthlyBudgetUsd}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    monthlyBudgetUsd: Math.max(10, Number(e.target.value) || 0),
                  }))
                }
                className="cowork-input !h-10 md:!h-9 w-[120px] md:w-[110px] font-mono text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)]"
                aria-label="월간 토큰 예산 상한 (달러)"
              />
              <span className="text-[12.5px] text-quiet">/ 월</span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="text-quiet">이번 달 누적 사용량</span>
              <span className="font-mono font-medium text-normal">
                ${draft.currentMonthUsageUsd} / ${draft.monthlyBudgetUsd} ({usagePercent}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-surface-lowered overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  usagePercent >= 90
                    ? "bg-danger"
                    : usagePercent >= 75
                      ? "bg-warning"
                      : "bg-brand"
                }`}
                style={{ width: `${usagePercent}%` }}
              />
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-surface flex items-center justify-between gap-6">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13.5px] font-medium text-normal">
              대화 중 모델 · 추론 강도 임시 전환 허용
            </span>
            <span className="text-[12.5px] text-quiet">
              끄면 에이전트 상세에 지정된 기본 모델로만 실행해요.
            </span>
          </div>
          <CoworkToggle
            checked={draft.allowModelOverride}
            ariaLabel="대화 중 모델 및 추론 강도 임시 전환 허용"
            onChange={(next) => setDraft((prev) => ({ ...prev, allowModelOverride: next }))}
          />
        </div>
      </section>
    </SettingsPageFrame>
  );
}

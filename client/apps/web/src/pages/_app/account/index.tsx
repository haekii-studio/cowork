import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Select, Textarea, useToast } from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useCoworkTheme } from "@/app/providers/theme-store";
import {
  extractProfilePrefs,
  useMyPreferencesQuery,
  useSavePreferencesMutation,
  type AccountProfilePrefs,
  type StatusPresetItem,
} from "@/features/account/account-prefs-adapter";
import {
  PRESENCE_META,
  useMyPresence,
  useUpdateMyPresence,
} from "@/features/workspace/presence-adapter";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import { getRoleLabel, isAdminRole } from "@/shared/lib/permissions";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon } from "@/shared/ui/icon";
import { ACCOUNT_NAV_ITEMS, type DenNavPath } from "@/shared/ui/layout/nav";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";

export const Route = createFileRoute("/_app/account/")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.myPreferences,
      queryFn: () => coworkApi.auth.getMyPreferences(),
      staleTime: 30_000,
    }),
  component: AccountIndexPage,
});

const TIMEZONE_OPTIONS = [
  "Asia/Seoul (UTC+9)",
  "Asia/Tokyo (UTC+9)",
  "UTC (UTC+0)",
  "America/Los_Angeles (UTC-8)",
  "America/New_York (UTC-5)",
];

const CLEAR_LABEL_OPTIONS = ["30분", "1시간", "2시간", "오늘 하루", "직접 해제"];

/**
 * S-1 · S-0M. 개인 설정 진입점 (/account).
 * - 데스크톱: 내 프로필 · 상태 설정 화면
 * - 모바일: 하단 PhoneBar 없는 그룹 카드 메뉴 (AccountMenuMobile.html)
 */
function AccountIndexPage() {
  const isMobile = useIsMobile();
  if (isMobile) {
    return <AccountMobileMenu />;
  }
  return <AccountProfileStatusView />;
}

function AccountMobileMenu() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { crew } = useCoworkTheme();
  const myPresence = useMyPresence();
  const navigate = useNavigate();
  const isAdmin = isAdminRole(user.role);
  const avatarSrc = avatarPresetDataUri({ crew, seed: user.id });
  const roleLabel = user.roles?.[0]?.name ?? getRoleLabel(user.role);

  const mobileTarget = (path: DenNavPath): DenNavPath =>
    path === "/account" ? "/account/profile" : path;

  return (
    <div className="cowork-mobile-menu-page min-h-dvh bg-surface-lowered flex flex-col relative">
      <header className="cowork-mobile-bar" data-surface="lowered">
        <div className="cowork-mobile-bar-left">
          <h1 className="text-[20px] leading-[26px] tracking-[-0.025em] font-bold text-normal pl-1">
            내 설정
          </h1>
        </div>
        <div className="cowork-mobile-bar-right">
          <button
            type="button"
            aria-label="설정 닫기"
            onClick={() => void navigate({ to: "/messages" })}
            className="cowork-liquid-glass-btn shrink-0"
          >
            <Icon name="close" size={17} />
          </button>
        </div>
      </header>

      <div className="flex-1 pt-[68px] px-4 pb-10 flex flex-col gap-5">
        <div className="px-1.5 flex items-center gap-3">
          <span className="relative shrink-0">
            <img
              src={avatarSrc}
              alt=""
              className="w-11 h-11 rounded-full bg-surface border border-surface"
            />
            <span
              className="absolute bottom-0 right-0 w-[11px] h-[11px] rounded-full border-2 border-[var(--hkui-sys-color-surface-lowered)]"
              style={{ backgroundColor: PRESENCE_META[myPresence.status].color }}
              aria-hidden="true"
            />
          </span>
          <div className="flex flex-col min-w-0">
            <span className="text-[15.5px] leading-5 font-semibold tracking-[-0.02em] text-normal truncate">
              {user.displayName}
            </span>
            <span className="text-[12.5px] leading-4 text-quiet truncate">
              {(myPresence.message || PRESENCE_META[myPresence.status].label)} · {roleLabel}
            </span>
          </div>
        </div>

        <section aria-label="개인 설정 메뉴" className="cowork-settings-mobile-group">
          <div className="cowork-settings-mobile-card">
            {ACCOUNT_NAV_ITEMS.filter((item) => !item.desktopOnly || isDesktopRuntime()).map((item) => (
              <Link
                key={item.id ?? item.to}
                to={mobileTarget(item.to)}
                className="cowork-settings-mobile-row active:bg-surface-raised transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon name={item.icon} variant="linear" size={19} className="text-quiet shrink-0" />
                  <span className="text-[15px] leading-5 font-medium text-normal truncate">
                    {item.label}
                  </span>
                </div>
                <span className="cowork-settings-mobile-row-end" aria-hidden="true">
                  <Icon name="chevron-right" size={16} />
                </span>
              </Link>
            ))}
          </div>
        </section>

        {isAdmin ? (
          <section aria-label="워크스페이스 관리" className="cowork-settings-mobile-group">
            <div className="cowork-settings-mobile-card">
              <Link
                to="/admin"
                className="cowork-settings-mobile-row active:bg-surface-raised transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon name="settings" variant="linear" size={19} className="text-quiet shrink-0" />
                  <span className="text-[15px] leading-5 font-medium text-normal truncate">
                    워크스페이스 관리
                  </span>
                </div>
                <span className="cowork-settings-mobile-row-end" aria-hidden="true">
                  <Icon name="chevron-right" size={16} />
                </span>
              </Link>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

/**
 * S-1. 내 프로필 · 상태 설정 공용 본문 (데스크톱 /account · 모바일 /account/profile).
 */
export function AccountProfileStatusView() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const prefsQuery = useMyPreferencesQuery();
  const savedPrefs = extractProfilePrefs(prefsQuery.data);
  return (
    <AccountProfileStatusEditor
      key={`${user.id}-${prefsQuery.data?.updatedAt ?? "loading"}`}
      user={user}
      savedPrefs={savedPrefs}
    />
  );
}

function AccountProfileStatusEditor({
  user,
  savedPrefs,
}: {
  user: ReturnType<typeof useSuspenseQuery<Awaited<ReturnType<typeof coworkApi.auth.me>>>>["data"];
  savedPrefs: AccountProfilePrefs;
}) {
  const { crew } = useCoworkTheme();
  const queryClient = useQueryClient();
  const toast = useToast();
  const myPresence = useMyPresence();
  const updateMyPresence = useUpdateMyPresence();
  const savePreferences = useSavePreferencesMutation();

  const [title, setTitle] = useState(user.title ?? "");
  const [draftPrefs, setDraftPrefs] = useState<AccountProfilePrefs>(savedPrefs);
  const [newPresetLabel, setNewPresetLabel] = useState("");
  const [newPresetClear, setNewPresetClear] = useState("1시간");

  const avatarSrc = avatarPresetDataUri({ crew, seed: user.id });
  const roleLabel = user.roles?.[0]?.name ?? getRoleLabel(user.role);

  const isDirty =
    title !== (user.title ?? "") ||
    JSON.stringify(draftPrefs) !== JSON.stringify(savedPrefs);

  const saveTitleMutation = useMutation({
    mutationFn: (nextTitle: string) => coworkApi.auth.updateMe({ title: nextTitle }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.me });
    },
  });

  const handleSave = async () => {
    try {
      if (title !== (user.title ?? "")) {
        await saveTitleMutation.mutateAsync(title.trim());
      }
      await savePreferences({
        bio: draftPrefs.bio,
        timezone: draftPrefs.timezone,
        statusPresets: draftPrefs.statusPresets,
      });
      toast.show({ title: "프로필과 상태 프리셋을 저장했어요.", color: "success" });
    } catch (err) {
      toast.show({
        title:
          err instanceof ProblemDetailsError
            ? err.message
            : "설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
    }
  };

  const handleReset = () => {
    setTitle(user.title ?? "");
    setDraftPrefs(savedPrefs);
  };

  const handleAddPreset = () => {
    const label = newPresetLabel.trim();
    if (!label) return;
    const item: StatusPresetItem = {
      id: `preset-${Date.now()}`,
      label,
      clearLabel: newPresetClear,
    };
    setDraftPrefs((prev) => ({
      ...prev,
      statusPresets: [...prev.statusPresets, item],
    }));
    setNewPresetLabel("");
  };

  const handleRemovePreset = (id: string) => {
    setDraftPrefs((prev) => ({
      ...prev,
      statusPresets: prev.statusPresets.filter((p) => p.id !== id),
    }));
  };

  const applyPresetNow = (preset: StatusPresetItem) => {
    updateMyPresence({ message: preset.label, clearLabel: preset.clearLabel });
    toast.show({ title: `상태를 '${preset.label}'으로 바꿨어요.`, color: "success" });
  };

  return (
    <SettingsPageFrame
      title="내 프로필 · 상태"
      mobileTitle="프로필 · 상태"
      backTo="/account"
      description="워크스페이스에 표시되는 프로필과 기본 상태 프리셋을 관리해요."
      footer={
        <DirtyActionBar
          dirty={isDirty}
          saving={saveTitleMutation.isPending}
          onReset={handleReset}
          onSave={() => void handleSave()}
        />
      }
    >
      {/* 프로필 요약 */}
      <section aria-label="기본 프로필" className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4 flex-wrap pb-5 border-b border-surface">
          <div className="flex items-center gap-4 min-w-0">
            <span className="relative shrink-0">
              <img
                src={avatarSrc}
                alt=""
                className="w-16 h-16 rounded-full bg-surface-lowered border border-surface"
              />
              <span
                className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full border-2 border-surface"
                style={{ backgroundColor: PRESENCE_META[myPresence.status].color }}
                aria-hidden="true"
              />
            </span>
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[16px] font-semibold tracking-[-0.02em] text-normal truncate">
                {user.displayName}
              </span>
              <span className="text-[13px] text-quiet truncate">
                {user.email} · {roleLabel}
              </span>
              {myPresence.message ? (
                <span className="text-[12px] text-quiet truncate mt-0.5">
                  현재 상태: {myPresence.message}
                </span>
              ) : null}
            </div>
          </div>
          <Link to="/account/display" className="cowork-btn-secondary h-9 px-3.5 shrink-0">
            아바타 스타일 변경
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-4">
          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">표시 이름</span>
            <input
              type="text"
              value={user.displayName}
              disabled
              className="cowork-input opacity-70"
            />
            <span className="text-[11.5px] text-quiet">
              표시 이름 변경은 관리자 멤버 메뉴에서 처리해요.
            </span>
          </label>

          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">직함 · 역할</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="예: 프로덕트 엔지니어"
              className="cowork-input"
            />
          </label>

          <label className="md:col-span-2 flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">소개</span>
            <Textarea
              rows={2}
              resize="none"
              value={draftPrefs.bio}
              onChange={(e) => setDraftPrefs((prev) => ({ ...prev, bio: e.target.value }))}
              placeholder="담당 영역이나 협업하기 편한 시간대를 짧게 적어 주세요."
            />
          </label>

          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">시간대</span>
            <Select
              value={draftPrefs.timezone}
              onChange={(e) => setDraftPrefs((prev) => ({ ...prev, timezone: e.target.value }))}
            >
              {TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </Select>
          </label>

          <div className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">소속 팀</span>
            <div className="min-h-10 flex items-center flex-wrap gap-1.5">
              {user.teams && user.teams.length > 0 ? (
                user.teams.map((t) => (
                  <span
                    key={t.id}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] bg-surface-lowered text-[12.5px] font-medium text-normal"
                  >
                    {t.name}
                    {t.isPrimary ? (
                      <span className="text-[11px] text-quiet">(대표)</span>
                    ) : null}
                  </span>
                ))
              ) : (
                <span className="text-[13px] text-quiet">아직 배정된 팀이 없어요.</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 상태 프리셋 */}
      <section aria-label="상태 프리셋" className="border-t border-surface pt-6 flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
            상태 프리셋
          </h2>
          <p className="text-[12.5px] leading-4 text-quiet">
            하단 유저 독에서 한 번에 선택할 수 있는 상태 문구예요.
          </p>
        </div>

        <div className="flex flex-col divide-y divide-surface">
          {draftPrefs.statusPresets.map((preset) => (
            <div key={preset.id} className="py-3 flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => applyPresetNow(preset)}
                className="flex flex-col items-start gap-0.5 text-left min-w-0 flex-1 group"
              >
                <span className="text-[13.5px] font-medium text-normal group-hover:underline">
                  {preset.label}
                </span>
                <span className="text-[12px] text-quiet">자동 해제: {preset.clearLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => handleRemovePreset(preset.id)}
                className="inline-flex items-center justify-center min-h-9 px-2.5 text-[12px] text-quiet hover:text-danger shrink-0 rounded-[6px]"
                aria-label={`${preset.label} 프리셋 삭제`}
              >
                삭제
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2">
          <input
            type="text"
            value={newPresetLabel}
            onChange={(e) => setNewPresetLabel(e.target.value)}
            placeholder="새 상태 문구 추가 (예: 고객 미팅 중)"
            className="cowork-input sm:flex-1"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddPreset();
              }
            }}
          />
          <Select
            value={newPresetClear}
            onChange={(e) => setNewPresetClear(e.target.value)}
            className="sm:w-[130px]"
            aria-label="자동 해제 시간"
          >
            {CLEAR_LABEL_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </Select>
          <button
            type="button"
            onClick={handleAddPreset}
            disabled={!newPresetLabel.trim()}
            className="cowork-btn-secondary h-10 px-4 shrink-0 disabled:opacity-50"
          >
            추가
          </button>
        </div>
      </section>
    </SettingsPageFrame>
  );
}

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Switch,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { AppSummaryView } from "@/shared/api/types";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";

function sortByEffectiveOrder(apps: readonly AppSummaryView[]): AppSummaryView[] {
  return [...apps]
    .filter((app) => app.approvalStatus !== "pending_install")
    .sort((a, b) => {
      const oa = a.effectiveSidebarOrder ?? a.teamSidebarOrder ?? 100;
      const ob = b.effectiveSidebarOrder ?? b.teamSidebarOrder ?? 100;
      if (oa !== ob) return oa - ob;
      return a.title.localeCompare(b.title, "ko");
    });
}

function sortByTeamOrder(apps: readonly AppSummaryView[]): AppSummaryView[] {
  return [...apps]
    .filter((app) => app.approvalStatus !== "pending_install")
    .sort((a, b) => {
      const oa = a.teamSidebarOrder ?? 100;
      const ob = b.teamSidebarOrder ?? 100;
      if (oa !== ob) return oa - ob;
      return a.title.localeCompare(b.title, "ko");
    });
}

function AppMiniIcon({ app }: { app: AppSummaryView }) {
  return (
    <span className="w-6 h-6 rounded-[6px] bg-surface-lowered border border-surface inline-flex items-center justify-center overflow-hidden shrink-0">
      {app.iconUrl ? (
        <img
          src={resolveHostAssetUrl(app.iconUrl)}
          alt=""
          className="w-4 h-4 object-contain"
        />
      ) : (
        <span className="text-[11px] font-semibold leading-none text-normal select-none">
          {app.title.slice(0, 1).toUpperCase()}
        </span>
      )}
    </span>
  );
}

export interface PersonalSidebarPrefsDialogProps {
  readonly open: boolean;
  readonly apps: readonly AppSummaryView[];
  readonly onClose: () => void;
}

/**
 * 멤버 각자의 사이드바 플러그인 숨김·순서 덮어쓰기 모달입니다 (ADR-0021).
 * 강제 잠금 없이 모든 멤버가 자유롭게 숨기거나 순서를 바꿀 수 있습니다.
 */
export function PersonalSidebarPrefsDialog({
  open,
  apps,
  onClose,
}: PersonalSidebarPrefsDialogProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const initialOrdered = useMemo(() => sortByEffectiveOrder(apps), [apps]);
  const [orderedSlugs, setOrderedSlugs] = useState<string[] | null>(null);
  const [hiddenDraft, setHiddenDraft] = useState<Record<string, boolean>>({});

  const rows = useMemo(() => {
    const map = new Map(initialOrdered.map((app) => [app.slug, app]));
    if (!orderedSlugs) return initialOrdered;
    const picked = orderedSlugs
      .map((slug) => map.get(slug))
      .filter((app): app is AppSummaryView => Boolean(app));
    for (const app of initialOrdered) {
      if (!orderedSlugs.includes(app.slug)) picked.push(app);
    }
    return picked;
  }, [initialOrdered, orderedSlugs]);

  const isVisible = (app: AppSummaryView): boolean => {
    if (app.slug in hiddenDraft) return !hiddenDraft[app.slug];
    return app.effectiveSidebarVisible !== false;
  };

  const resetLocalAndClose = () => {
    setOrderedSlugs(null);
    setHiddenDraft({});
    onClose();
  };

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
    ]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const items = rows
        .map((app, index) => {
          const hidden: boolean | null =
            app.slug in hiddenDraft
              ? hiddenDraft[app.slug]!
              : (app.sidebarHiddenByUser ?? null);
          const position: number | null =
            orderedSlugs !== null
              ? (index + 1) * 10
              : (app.sidebarPositionByUser ?? null);
          return { slug: app.slug, hidden, position };
        })
        .filter((item) => item.hidden !== null || item.position !== null);
      if (items.length === 0) {
        return Promise.resolve({ updatedCount: 0 });
      }
      return coworkApi.plugins.saveSidebarPrefs(items);
    },
    onSuccess: () => {
      void invalidate();
      toast.show({ title: "내 사이드바 설정을 저장했어요.", color: "success" });
      resetLocalAndClose();
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "사이드바 설정을 저장하지 못했어요.",
        color: "danger",
      });
    },
  });

  const resetAllMutation = useMutation({
    mutationFn: () => coworkApi.plugins.resetAllSidebarPrefs(),
    onSuccess: () => {
      void invalidate();
      toast.show({ title: "팀 기본 노출·순서로 초기화했어요.", color: "neutral" });
      resetLocalAndClose();
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "초기화에 실패했어요.",
        color: "danger",
      });
    },
  });

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= rows.length) return;
    const next = rows.map((r) => r.slug);
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    setOrderedSlugs(next);
  };

  const hasPersonalOverrides = apps.some(
    (app) => app.sidebarHiddenByUser !== null && app.sidebarHiddenByUser !== undefined
      || (app.sidebarPositionByUser !== null && app.sidebarPositionByUser !== undefined),
  );

  return (
    <ResponsiveFormDialog
      id="personal-sidebar-prefs-dialog"
      open={open}
      onClose={resetLocalAndClose}
      label="내 사이드바 정리"
      size="m"
    >
      <div className="flex flex-col gap-1 mb-4">
        <h2 className="text-[17px] font-semibold text-normal m-0">내 사이드바 정리</h2>
        <p className="text-[12.5px] text-quiet m-0">
          나에게만 적용되는 플러그인 표시 여부와 순서를 조정합니다. 언제든 팀 기본값으로 되돌릴 수 있어요.
        </p>
      </div>
      <div className="flex flex-col gap-4">
        {rows.length === 0 ? (
          <CoworkEmptyState
            size="s"
            kind="empty"
            title="표시할 UI 플러그인이 없어요"
            description="설치된 화면 플러그인이 추가되면 이곳에서 순서를 정리할 수 있어요."
          />
        ) : (
          <div className="divide-y divide-[var(--hkui-sys-color-surface-border)] border-t border-b border-surface max-h-[50dvh] overflow-y-auto">
            {rows.map((app, index) => {
              const visible = isVisible(app);
              const teamHidden = app.teamSidebarVisible === false;
              const isOverridden =
                app.slug in hiddenDraft ||
                (app.sidebarHiddenByUser !== null && app.sidebarHiddenByUser !== undefined);
              return (
                <div
                  key={app.slug}
                  className="py-2.5 flex items-center justify-between gap-3 min-w-0"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <AppMiniIcon app={app} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`text-[13px] font-medium truncate ${
                            visible ? "text-normal" : "text-quiet"
                          }`}
                        >
                          {app.title}
                        </span>
                        {teamHidden ? (
                          <Badge color="neutral" variant="filled" size="xs">
                            팀 숨김
                          </Badge>
                        ) : null}
                        {isOverridden ? (
                          <Badge color="info" variant="outlined" size="xs">
                            개인 설정
                          </Badge>
                        ) : null}
                      </div>
                      <span className="text-[11.5px] font-mono text-quiet truncate block">
                        {app.slug}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="plain"
                      size="xs"
                      aria-label={`${app.title} 위로 이동`}
                      disabled={index === 0}
                      className="!w-7 !h-7 !p-0"
                      onClick={() => move(index, -1)}
                    >
                      <Icon name="chevron-up" size={14} />
                    </Button>
                    <Button
                      variant="plain"
                      size="xs"
                      aria-label={`${app.title} 아래로 이동`}
                      disabled={index === rows.length - 1}
                      className="!w-7 !h-7 !p-0"
                      onClick={() => move(index, 1)}
                    >
                      <Icon name="chevron-down" size={14} />
                    </Button>
                    <Switch
                      aria-label={`${app.title} 사이드바 표시`}
                      checked={visible}
                      onChange={(e) =>
                        setHiddenDraft((prev) => ({ ...prev, [app.slug]: !e.target.checked }))
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button
            variant="plain"
            size="s"
            disabled={resetAllMutation.isPending || (!hasPersonalOverrides && !orderedSlugs && Object.keys(hiddenDraft).length === 0)}
            loading={resetAllMutation.isPending}
            onClick={() => resetAllMutation.mutate()}
          >
            팀 기본값으로 초기화
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="outlined"
              size="m"
              disabled={saveMutation.isPending}
              onClick={resetLocalAndClose}
            >
              취소
            </Button>
            <Button
              color="brand"
              size="m"
              disabled={rows.length === 0}
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              저장
            </Button>
          </div>
        </div>
      </div>
    </ResponsiveFormDialog>
  );
}

export interface TeamSidebarDefaultsDialogProps {
  readonly open: boolean;
  readonly apps: readonly AppSummaryView[];
  readonly onClose: () => void;
}

/**
 * 관리자 전용(`apps.approve`) 팀 사이드바 기본 노출·기본 순서 설정 모달입니다 (ADR-0021).
 * 개별 멤버는 이후 언제든 자기 사이드바에서 숨기거나 순서를 바꿀 수 있습니다.
 */
export function TeamSidebarDefaultsDialog({
  open,
  apps,
  onClose,
}: TeamSidebarDefaultsDialogProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const initialOrdered = useMemo(() => sortByTeamOrder(apps), [apps]);
  const [orderedSlugs, setOrderedSlugs] = useState<string[] | null>(null);
  const [visibleDraft, setVisibleDraft] = useState<Record<string, boolean>>({});

  const rows = useMemo(() => {
    const map = new Map(initialOrdered.map((app) => [app.slug, app]));
    if (!orderedSlugs) return initialOrdered;
    const picked = orderedSlugs
      .map((slug) => map.get(slug))
      .filter((app): app is AppSummaryView => Boolean(app));
    for (const app of initialOrdered) {
      if (!orderedSlugs.includes(app.slug)) picked.push(app);
    }
    return picked;
  }, [initialOrdered, orderedSlugs]);

  const isTeamVisible = (app: AppSummaryView): boolean => {
    const drafted = visibleDraft[app.slug];
    if (typeof drafted === "boolean") return drafted;
    return app.teamSidebarVisible !== false;
  };

  const resetLocalAndClose = () => {
    setOrderedSlugs(null);
    setVisibleDraft({});
    onClose();
  };

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
    ]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const items = rows.map((app, index) => ({
        slug: app.slug,
        visible: isTeamVisible(app),
        order: (index + 1) * 10,
      }));
      return coworkApi.plugins.reorderSidebarDefaults(items);
    },
    onSuccess: () => {
      void invalidate();
      toast.show({ title: "팀 사이드바 기본 노출·순서를 저장했어요.", color: "success" });
      resetLocalAndClose();
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "팀 기본 설정을 저장하지 못했어요.",
        color: "danger",
      });
    },
  });

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= rows.length) return;
    const next = rows.map((r) => r.slug);
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    setOrderedSlugs(next);
  };

  return (
    <ResponsiveFormDialog
      id="team-sidebar-defaults-dialog"
      open={open}
      onClose={resetLocalAndClose}
      label="팀 사이드바 기본 설정"
      size="m"
    >
      <div className="flex flex-col gap-1 mb-4">
        <h2 className="text-[17px] font-semibold text-normal m-0">팀 사이드바 기본 설정</h2>
        <p className="text-[12.5px] text-quiet m-0">
          모든 멤버에게 기본 적용되는 사이드바 노출 여부와 순서를 정합니다.
        </p>
      </div>
      <div className="flex flex-col gap-4">
        <Callout color="info" size="s">
          <p className="m-0 text-[12px]">
            여기서 정한 값은 기본값일 뿐이며, 멤버는 개인 사이드바 설정에서 자유롭게 숨기거나 순서를 바꿀 수 있어요.
          </p>
        </Callout>

        {rows.length === 0 ? (
          <CoworkEmptyState
            size="s"
            kind="empty"
            title="설치된 UI 플러그인이 없어요"
            description="승인·설치된 화면 플러그인이 있으면 기본 순서를 조정할 수 있어요."
          />
        ) : (
          <div className="divide-y divide-[var(--hkui-sys-color-surface-border)] border-t border-b border-surface max-h-[48dvh] overflow-y-auto">
            {rows.map((app, index) => {
              const visible = isTeamVisible(app);
              return (
                <div
                  key={app.slug}
                  className="py-2.5 flex items-center justify-between gap-3 min-w-0"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="w-5 text-[11.5px] font-mono text-quiet text-right tabular-nums shrink-0">
                      {index + 1}
                    </span>
                    <AppMiniIcon app={app} />
                    <div className="min-w-0 flex-1">
                      <span
                        className={`text-[13px] font-medium truncate block ${
                          visible ? "text-normal" : "text-quiet"
                        }`}
                      >
                        {app.title}
                      </span>
                      <span className="text-[11.5px] font-mono text-quiet truncate block">
                        {app.slug}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="plain"
                      size="xs"
                      aria-label={`${app.title} 위로 이동`}
                      disabled={index === 0}
                      className="!w-7 !h-7 !p-0"
                      onClick={() => move(index, -1)}
                    >
                      <Icon name="chevron-up" size={14} />
                    </Button>
                    <Button
                      variant="plain"
                      size="xs"
                      aria-label={`${app.title} 아래로 이동`}
                      disabled={index === rows.length - 1}
                      className="!w-7 !h-7 !p-0"
                      onClick={() => move(index, 1)}
                    >
                      <Icon name="chevron-down" size={14} />
                    </Button>
                    <Switch
                      aria-label={`${app.title} 팀 기본 표시`}
                      checked={visible}
                      onChange={(e) =>
                        setVisibleDraft((prev) => ({ ...prev, [app.slug]: e.target.checked }))
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="pt-1 flex items-center justify-end gap-2">
          <Button
            variant="outlined"
            size="m"
            disabled={saveMutation.isPending}
            onClick={resetLocalAndClose}
          >
            취소
          </Button>
          <Button
            color="brand"
            size="m"
            disabled={rows.length === 0}
            loading={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            팀 기본값 저장
          </Button>
        </div>
      </div>
    </ResponsiveFormDialog>
  );
}

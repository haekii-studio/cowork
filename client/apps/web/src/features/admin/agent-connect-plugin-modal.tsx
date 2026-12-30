import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  BottomSheet,
  Button,
  Checkbox,
  ModalDialog,
  Select,
  Spinner,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { PLUGIN_PERMISSION_OPTIONS, PluginIconTile } from "@/features/plugins";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AgentContextBudgetView,
  ContextBudgetStatus,
  PluginPermissionMode,
  PluginSummaryView,
} from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon } from "@/shared/ui/icon";

type ModalFilter = "all" | "skill" | "mcp";

export interface AgentConnectPluginModalProps {
  readonly open: boolean;
  readonly botId: string;
  readonly equippedKeys: readonly string[];
  readonly budget: AgentContextBudgetView | undefined;
  readonly onClose: () => void;
}

function formatNumber(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString("en-US");
}

function resolveStatus(percent: number): {
  status: ContextBudgetStatus;
  label: string;
  badgeColor: "success" | "warning" | "danger";
  dotClass: string;
  textClass: string;
} {
  if (percent > 100) {
    return {
      status: "overflow",
      label: "초과",
      badgeColor: "danger",
      dotClass: "bg-danger",
      textClass: "text-danger-on-quiet",
    };
  }
  if (percent >= 75) {
    return {
      status: "warning",
      label: "주의",
      badgeColor: "warning",
      dotClass: "bg-warning",
      textClass: "text-warning-on-quiet",
    };
  }
  return {
    status: "ok",
    label: "정상",
    badgeColor: "success",
    dotClass: "bg-success",
    textClass: "text-normal",
  };
}

function isPluginConnectable(plugin: PluginSummaryView): boolean {
  if (typeof plugin.agentConnectable === "boolean") {
    return plugin.agentConnectable;
  }
  return (
    resolvePluginSkillCount(plugin) > 0 ||
    (plugin.mcpServers?.length ?? 0) > 0 ||
    plugin.hasSkill ||
    plugin.hasMcp
  );
}

function resolvePluginPreloadTokens(plugin: PluginSummaryView): number {
  if (typeof plugin.preloadTokenEstimate === "number") {
    return plugin.preloadTokenEstimate;
  }
  return plugin.contextTokenEstimate ?? 0;
}

function resolvePluginSkillCount(plugin: PluginSummaryView): number {
  if (typeof plugin.skillCount === "number") {
    return plugin.skillCount;
  }
  if (Array.isArray(plugin.skills)) {
    return plugin.skills.length;
  }
  return plugin.hasSkill ? 1 : 0;
}

function resolvePluginMcpToolCount(plugin: PluginSummaryView): number {
  if (typeof plugin.mcpToolCount === "number") {
    return plugin.mcpToolCount;
  }
  if (Array.isArray(plugin.mcpServers)) {
    return plugin.mcpServers.reduce((sum, s) => sum + s.cachedToolCount, 0);
  }
  return 0;
}

function defaultPermissionForPlugin(plugin: PluginSummaryView): PluginPermissionMode {
  return plugin.hasMcp ? "ask_write" : "read_only";
}

/**
 * 4-I2B-Modal. 에이전트 상세 · 연결 탭의 다중 플러그인 연결 모달입니다.
 * 검색, 스킬/MCP 필터, 권한 모드 선택, 스킬·MCP 미등록 플러그인 비활성, 하단 실시간 예산 미리보기를 제공합니다.
 */
export function AgentConnectPluginModal({
  open,
  botId,
  equippedKeys,
  budget,
  onClose,
}: AgentConnectPluginModalProps) {
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const toast = useToast();
  const modalRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ModalFilter>("all");
  const [selected, setSelected] = useState<Record<string, PluginPermissionMode>>({});

  useEffect(() => {
    const dialog = isMobile ? sheetRef.current : modalRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, isMobile]);

  const pluginsQuery = useQuery({
    queryKey: coworkQueryKeys.plugins({ tab: "browse", forConnectModal: true }),
    queryFn: () => coworkApi.plugins.list({ tab: "browse" }),
    enabled: open,
  });

  const handleClose = () => {
    setQuery("");
    setFilter("all");
    setSelected({});
    onClose();
  };

  const equippedSet = useMemo(() => new Set(equippedKeys), [equippedKeys]);

  const allPlugins = useMemo(() => pluginsQuery.data?.items ?? [], [pluginsQuery.data]);

  const filteredPlugins = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return allPlugins.filter((plugin) => {
      const hasSkill = resolvePluginSkillCount(plugin) > 0 || plugin.hasSkill;
      const hasMcp = (plugin.mcpServers?.length ?? 0) > 0 || plugin.hasMcp;
      if (filter === "skill" && !hasSkill) return false;
      if (filter === "mcp" && !hasMcp) return false;
      if (!needle) return true;
      const skillText = (plugin.skills ?? []).map((s) => `${s.slug} ${s.title}`).join(" ");
      return `${plugin.title} ${plugin.slug} ${plugin.description} ${skillText}`
        .toLowerCase()
        .includes(needle);
    });
  }, [allPlugins, filter, query]);

  const selectedList = useMemo(
    () =>
      allPlugins
        .filter((p) => p.canonicalKey in selected && !equippedSet.has(p.canonicalKey))
        .map((plugin) => ({
          plugin,
          permissionMode: selected[plugin.canonicalKey] ?? defaultPermissionForPlugin(plugin),
          tokens: resolvePluginPreloadTokens(plugin),
        })),
    [allPlugins, equippedSet, selected],
  );

  const addedTokens = useMemo(
    () => selectedList.reduce((sum, entry) => sum + entry.tokens, 0),
    [selectedList],
  );

  const baseSkillsTokens = budget?.groups.skills.totalTokens ?? 0;
  const baseMcpTokens = budget?.groups.mcpTools.totalTokens ?? 0;
  const baseTotalTokens = baseSkillsTokens + baseMcpTokens;
  const track2Budget = Math.max(1, budget?.track2.budgetTokens ?? 24_000);
  const nextTotalTokens = baseTotalTokens + addedTokens;
  const baseSkillsPct = (baseSkillsTokens / track2Budget) * 100;
  const baseMcpPct = (baseMcpTokens / track2Budget) * 100;
  const addedPct = (addedTokens / track2Budget) * 100;
  const nextPct = (nextTotalTokens / track2Budget) * 100;
  const previewStatus = resolveStatus(nextPct);

  const connectMutation = useMutation({
    mutationFn: async () => {
      const failures: string[] = [];
      let succeeded = 0;
      for (const entry of selectedList) {
        try {
          await coworkApi.assistant.equipBot(botId, {
            itemType: entry.plugin.itemType,
            slug: entry.plugin.slug,
            permissionMode: entry.permissionMode,
          });
          succeeded += 1;
        } catch (err) {
          const reason = err instanceof ProblemDetailsError ? err.message : "연결 실패";
          failures.push(`${entry.plugin.title}: ${reason}`);
        }
      }
      return { succeeded, failures };
    },
    onSuccess: ({ succeeded, failures }) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBot(botId) }),
        queryClient.invalidateQueries({
          queryKey: coworkQueryKeys.assistantBotContextBudget(botId),
        }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      ]);
      if (failures.length === 0) {
        toast.show({ title: `${succeeded}개 플러그인을 연결했어요.`, color: "success" });
        handleClose();
      } else {
        toast.show({
          title:
            succeeded > 0
              ? `${succeeded}개 연결 · ${failures.length}개 실패`
              : "플러그인을 연결하지 못했어요.",
          description: failures.join(" · "),
          color: "danger",
        });
      }
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "플러그인 연결에 실패했어요.",
        color: "danger",
      });
    },
  });

  const togglePlugin = (plugin: PluginSummaryView, checked: boolean) => {
    setSelected((prev) => {
      const next = { ...prev };
      if (checked) {
        next[plugin.canonicalKey] = prev[plugin.canonicalKey] ?? defaultPermissionForPlugin(plugin);
      } else {
        delete next[plugin.canonicalKey];
      }
      return next;
    });
  };

  const setPermission = (canonicalKey: string, mode: PluginPermissionMode) => {
    setSelected((prev) => ({ ...prev, [canonicalKey]: mode }));
  };

  const filterOptions: ReadonlyArray<{ id: ModalFilter; label: string }> = [
    { id: "all", label: "전체" },
    { id: "skill", label: "스킬 포함" },
    { id: "mcp", label: "MCP 포함" },
  ];

  const body = (
    <div className="flex flex-col min-w-0">
      {/* 모달 헤더 */}
      <div className="pb-4 flex items-start justify-between gap-4 border-b border-surface">
        <div className="flex flex-col min-w-0">
          <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal m-0">
            플러그인 연결
          </h2>
          <p className="mt-0.5 text-[12px] leading-[1.45] text-quiet m-0">
            이 에이전트에 연결할 플러그인을 선택해요. 스킬 설명과 MCP 도구만 기본 컨텍스트에
            추가돼요.
          </p>
        </div>
        <Button
          variant="plain"
          size="xs"
          aria-label="모달 닫기"
          className="!w-7 !h-7 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
          onClick={handleClose}
        >
          <Icon name="close" size={15} />
        </Button>
      </div>

      {/* 검색 & 필터 칩 */}
      <div className="pt-4 pb-3 flex flex-col gap-2.5 border-b border-surface">
        <TextField
          type="search"
          variant="filled"
          size="m"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="플러그인 이름이나 스킬 검색..."
          aria-label="플러그인 이름이나 스킬 검색"
          start={<Icon name="search" size={15} className="text-quiet" aria-hidden="true" />}
          end={
            query ? (
              <Button
                variant="plain"
                size="xs"
                aria-label="검색어 지우기"
                className="!w-6 !h-6 !p-0"
                onClick={() => setQuery("")}
              >
                <Icon name="close" size={12} />
              </Button>
            ) : undefined
          }
        />

        <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="플러그인 유형 필터">
          {filterOptions.map((opt) => {
            const active = filter === opt.id;
            return (
              <Button
                key={opt.id}
                variant={active ? "filled" : "plain"}
                color={active ? "brand" : "neutral"}
                size="xs"
                className={`rounded-full ${
                  active ? "" : "bg-surface-lowered text-quiet hover:text-normal"
                }`}
                onClick={() => setFilter(opt.id)}
              >
                {opt.label}
              </Button>
            );
          })}
        </div>
      </div>

      {/* 플러그인 목록 */}
      <div className="max-h-[320px] overflow-y-auto divide-y divide-surface/70 min-w-0">
        {pluginsQuery.isLoading ? (
          <div className="py-10 flex justify-center">
            <Spinner label="플러그인 목록 불러오는 중" />
          </div>
        ) : filteredPlugins.length === 0 ? (
          <p className="py-10 text-center text-[12.5px] text-quiet m-0">
            조건에 맞는 플러그인이 없어요.
          </p>
        ) : (
          filteredPlugins.map((plugin) => {
            const alreadyEquipped = equippedSet.has(plugin.canonicalKey);
            const connectable = isPluginConnectable(plugin);
            const checked = alreadyEquipped || plugin.canonicalKey in selected;
            const skillCount = resolvePluginSkillCount(plugin);
            const mcpToolCount = resolvePluginMcpToolCount(plugin);
            const hasMcp = (plugin.mcpServers?.length ?? 0) > 0 || plugin.hasMcp;
            const preloadTokens = resolvePluginPreloadTokens(plugin);
            const rowPermission =
              selected[plugin.canonicalKey] ?? defaultPermissionForPlugin(plugin);

            return (
              <div
                key={plugin.canonicalKey}
                className={`py-3 flex items-center justify-between gap-3 min-w-0 ${
                  !connectable && !alreadyEquipped ? "opacity-60" : ""
                }`}
              >
                <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                  <Checkbox
                    size="s"
                    checked={checked}
                    disabled={alreadyEquipped || !connectable || connectMutation.isPending}
                    aria-label={
                      alreadyEquipped
                        ? `${plugin.title} 이미 연결됨`
                        : !connectable
                          ? `${plugin.title} 연결 불가`
                          : `${plugin.title} 선택`
                    }
                    onChange={(e) => togglePlugin(plugin, e.target.checked)}
                  />
                  <PluginIconTile
                    slug={plugin.slug}
                    title={plugin.title}
                    itemType={plugin.itemType}
                    iconUrl={plugin.iconUrl}
                    capabilities={plugin.capabilities}
                    tags={plugin.tags}
                    size="sm"
                  />
                  <div className="flex flex-col min-w-0 gap-0.5 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span className="text-[13.5px] leading-5 font-medium text-normal truncate">
                        {plugin.title}
                      </span>
                      {alreadyEquipped ? (
                        <Badge color="neutral" variant="filled" size="xs" shape="rounded">
                          연결됨
                        </Badge>
                      ) : !connectable ? (
                        <Badge color="neutral" variant="filled" size="xs" shape="rounded">
                          스킬 · MCP 없음
                        </Badge>
                      ) : null}
                    </div>
                    {!connectable && !alreadyEquipped ? (
                      <span className="text-[11.5px] leading-4 text-quiet truncate">
                        등록된 스킬이나 MCP가 아직 없어요.
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {plugin.hasUi ? (
                          <Badge color="neutral" variant="filled" size="xs" shape="rounded">
                            화면
                          </Badge>
                        ) : null}
                        {skillCount > 0 ? (
                          <Badge
                            color="neutral"
                            variant="filled"
                            size="xs"
                            shape="rounded"
                            className="tabular-nums"
                          >
                            스킬 {skillCount}개
                          </Badge>
                        ) : null}
                        {hasMcp ? (
                          <Badge
                            color="neutral"
                            variant="filled"
                            size="xs"
                            shape="rounded"
                            className="tabular-nums"
                          >
                            {mcpToolCount > 0 ? `MCP 도구 ${mcpToolCount}개` : "MCP"}
                          </Badge>
                        ) : null}
                      </div>
                    )}
                  </div>
                </label>

                {alreadyEquipped ? (
                  <span className="font-mono text-[12px] leading-4 text-quiet tabular-nums whitespace-nowrap shrink-0">
                    {formatNumber(preloadTokens)} 토큰
                  </span>
                ) : connectable ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="hidden sm:inline font-mono text-[12px] leading-4 font-medium text-normal tabular-nums whitespace-nowrap">
                      +{formatNumber(preloadTokens)} 토큰
                    </span>
                    <div className="w-[112px]">
                      <Select
                        variant="outlined"
                        size="s"
                        aria-label={`${plugin.title} 권한 설정`}
                        value={rowPermission}
                        disabled={!checked || connectMutation.isPending}
                        onChange={(e) => {
                          if (!checked) togglePlugin(plugin, true);
                          setPermission(
                            plugin.canonicalKey,
                            e.target.value as PluginPermissionMode,
                          );
                        }}
                      >
                        {PLUGIN_PERMISSION_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {/* 하단 실시간 예산 미리보기 박스 */}
      <div className="pt-3.5 pb-3.5 border-t border-surface">
        <div className="rounded-[10px] border border-surface bg-surface-raised p-3.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[12px] leading-4 font-medium text-normal">
                연결 후 플러그인 선로드 예상
              </span>
              {budget?.contextWindowLabel ? (
                <Badge color="neutral" variant="filled" size="xs" shape="rounded" className="font-mono">
                  {budget.contextWindowLabel} 기준
                </Badge>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              <span className={`font-mono text-[12px] leading-4 font-medium tabular-nums ${previewStatus.textClass}`}>
                {formatNumber(baseTotalTokens)} → {formatNumber(nextTotalTokens)} /{" "}
                {formatNumber(track2Budget)} 토큰 ({nextPct.toFixed(1)}%)
              </span>
              <Badge
                color={previewStatus.badgeColor}
                variant="filled-outlined"
                size="xs"
                shape="rounded"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${previewStatus.dotClass}`}
                  aria-hidden="true"
                />
                <span>{previewStatus.label}</span>
              </Badge>
            </div>
          </div>

          <div className="h-2 w-full rounded-full bg-surface-lowered overflow-hidden flex">
            <div
              className="h-full bg-success transition-all duration-150 ease-out"
              style={{ width: `${Math.min(100, baseSkillsPct)}%` }}
            />
            <div
              className="h-full bg-info transition-all duration-150 ease-out"
              style={{
                width: `${Math.min(
                  Math.max(0, 100 - Math.min(100, baseSkillsPct)),
                  baseMcpPct,
                )}%`,
              }}
            />
            <div
              className="h-full bg-brand transition-all duration-150 ease-out"
              style={{
                width: `${Math.min(
                  Math.max(0, 100 - Math.min(100, baseSkillsPct + baseMcpPct)),
                  addedPct,
                )}%`,
              }}
            />
          </div>

          <div className="flex items-center gap-4 flex-wrap text-[11.5px] leading-4 text-quiet tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-success shrink-0" aria-hidden="true" />
              <span>기존 스킬 {formatNumber(baseSkillsTokens)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-info shrink-0" aria-hidden="true" />
              <span>기존 MCP {formatNumber(baseMcpTokens)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-normal font-medium">
              <span className="w-2 h-2 rounded-full bg-brand shrink-0" aria-hidden="true" />
              <span>
                {addedTokens > 0 ? `추가 예정 +${formatNumber(addedTokens)}` : "추가 예정 0"}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* 푸터 */}
      <div className="pt-3 border-t border-surface flex items-center justify-end gap-2">
        <Button variant="outlined" size="m" disabled={connectMutation.isPending} onClick={handleClose}>
          취소
        </Button>
        <Button
          variant="filled"
          color="brand"
          size="m"
          loading={connectMutation.isPending}
          disabled={selectedList.length === 0}
          onClick={() => connectMutation.mutate()}
        >
          {selectedList.length > 0
            ? `${selectedList.length}개 플러그인 연결`
            : "플러그인 연결"}
        </Button>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <BottomSheet
        id="cowork-connect-plugin-sheet"
        ref={sheetRef}
        label="플러그인 연결"
        onClose={handleClose}
      >
        {body}
      </BottomSheet>
    );
  }

  return (
    <ModalDialog
      id="cowork-connect-plugin-modal"
      ref={modalRef}
      size="m"
      label="플러그인 연결"
      onClose={handleClose}
    >
      {body}
    </ModalDialog>
  );
}

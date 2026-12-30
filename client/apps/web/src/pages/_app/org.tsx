import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Spinner, Table, useToast } from "@haekii-studio/ui-react";
import { UserAvatar } from "@/shared/ui/user-avatar";
import { AGENT_ENGINE_META, resolveAgentExtras } from "@/features/admin";
import { resolveTeamColorStyle, resolveTeamExtras } from "@/features/admin";
import { ProfileCard } from "@/features/profile-card";
import { PRESENCE_META, useMyPresence } from "@/features/workspace/presence-adapter";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { ChatRoomKind, DirectoryBotSummary, TeamView, UserView } from "@/shared/api/types";
import { getRoleLabel, hasPermission } from "@/shared/lib/permissions";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

type OrgTab = "members" | "agents" | "teams";
type MemberSortKey = "name" | "team" | "role" | "status";
type SortDir = "asc" | "desc" | "none";

export const Route = createFileRoute("/_app/org")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.messagingDirectory,
        queryFn: () => coworkApi.messaging.directory(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.teams,
        queryFn: () => coworkApi.teams.list(),
      }),
    ]),
  component: OrgDirectoryPage,
});

function SortIndicator({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active || dir === "none") {
    return (
      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" className="text-quiet/75" aria-hidden="true">
        <path d="M4 4.5L6 2.5L8 4.5M4 7.5L6 9.5L8 7.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" className="text-normal" aria-hidden="true">
      {dir === "asc" ? (
        <path d="M4 6.5L6 4L8 6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M4 5.5L6 8L8 5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

/**
 * W-2 · W-2M. 워크스페이스 멤버 디렉토리 (/org).
 * 일반 멤버도 멤버 · 에이전트 · 팀 구조를 둘러보고 바로 대화를 시작할 수 있습니다.
 */
function OrgDirectoryPage() {
  const { data: me } = useSuspenseQuery(meQueryOptions());
  const isMobile = useIsMobile();
  const myPresence = useMyPresence();
  const { openNewRoom } = useWorkspaceShell();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<OrgTab>("members");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<MemberSortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("none");

  const canReadDirectory = hasPermission(me, "directory.read");

  const directoryQuery = useQuery({
    queryKey: coworkQueryKeys.messagingDirectory,
    queryFn: () => coworkApi.messaging.directory(),
    staleTime: 30_000,
  });

  const teamsQuery = useQuery({
    queryKey: coworkQueryKeys.teams,
    queryFn: () => coworkApi.teams.list(),
    staleTime: 30_000,
  });

  const usersDetailQuery = useQuery({
    queryKey: coworkQueryKeys.users,
    queryFn: () => coworkApi.auth.listUsers(),
    enabled: canReadDirectory,
    staleTime: 30_000,
  });

  const roomsQuery = useQuery({
    queryKey: coworkQueryKeys.messagingRooms,
    queryFn: () => coworkApi.messaging.listRooms(),
    staleTime: 15_000,
  });

  const startChatMutation = useMutation({
    mutationFn: (payload: { kind: ChatRoomKind; targetUserId?: string; targetBotId?: string }) =>
      coworkApi.messaging.createOrOpenRoom(payload),
    onSuccess: async (room) => {
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
      await navigate({ to: "/messages/$roomId", params: { roomId: room.id } });
    },
    onError: (err) => {
      toast.show({
        title: "대화를 열지 못했어요",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const teams = useMemo<TeamView[]>(() => teamsQuery.data?.items ?? [], [teamsQuery.data]);
  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const userDetailMap = useMemo(() => {
    const map = new Map<string, UserView>();
    for (const u of usersDetailQuery.data ?? []) {
      map.set(u.id, u);
    }
    return map;
  }, [usersDetailQuery.data]);

  const userTeamMap = useMemo(() => {
    const map = new Map<string, TeamView>();
    for (const t of teams) {
      for (const m of t.members) {
        if (m.isPrimary || !map.has(m.userId)) {
          map.set(m.userId, t);
        }
      }
    }
    return map;
  }, [teams]);

  const agents = useMemo<DirectoryBotSummary[]>(
    () => (directoryQuery.data?.bots ?? []).filter((b) => b.scope === "org" || !b.isDefault),
    [directoryQuery.data],
  );
  // 워크스페이스에 조직 에이전트가 아직 없으면 전체 에이전트 목록을 안전하게 보여줍니다(단, 개인 용어는 미표시).
  const displayAgents = useMemo(
    () => (agents.length > 0 ? agents : directoryQuery.data?.bots ?? []),
    [agents, directoryQuery.data],
  );

  const memberRows = useMemo(() => {
    const dirUsers = directoryQuery.data?.users ?? [];
    const list = dirUsers.map((u) => {
      const detail = userDetailMap.get(u.id);
      const primaryTeam =
        (detail?.primaryTeamId ? teamById.get(detail.primaryTeamId) : undefined) ??
        userTeamMap.get(u.id) ??
        null;
      const roleLabel = detail?.roles?.[0]?.name ?? getRoleLabel(u.role);
      const status =
        u.id === me.id
          ? myPresence.status
          : (u.presenceStatus ?? detail?.presenceStatus ?? "offline");
      const statusLabel = PRESENCE_META[status].label;
      return {
        id: u.id,
        displayName: u.displayName,
        email: u.email,
        avatarMember: u.avatarMember ?? detail?.avatarMember ?? null,
        avatarStyle: u.avatarStyle ?? detail?.avatarStyle ?? "3d",
        avatarBgColor: u.avatarBgColor ?? detail?.avatarBgColor ?? null,
        avatarUrl: u.avatarUrl ?? detail?.avatarUrl ?? null,
        avatarDominantColor: u.avatarDominantColor ?? detail?.avatarDominantColor ?? null,
        roleLabel,
        team: primaryTeam,
        status,
        statusLabel,
      };
    });

    const q = search.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (row) =>
            row.displayName.toLowerCase().includes(q) ||
            row.email.toLowerCase().includes(q) ||
            row.roleLabel.toLowerCase().includes(q) ||
            (row.team?.name.toLowerCase().includes(q) ?? false) ||
            (row.team?.slug.toLowerCase().includes(q) ?? false),
        )
      : list;

    if (!sortKey || sortDir === "none") return filtered;
    const factor = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av =
        sortKey === "name"
          ? a.displayName
          : sortKey === "team"
            ? (a.team?.name ?? "")
            : sortKey === "role"
              ? a.roleLabel
              : a.statusLabel;
      const bv =
        sortKey === "name"
          ? b.displayName
          : sortKey === "team"
            ? (b.team?.name ?? "")
            : sortKey === "role"
              ? b.roleLabel
              : b.statusLabel;
      return av.localeCompare(bv, "ko") * factor;
    });
  }, [directoryQuery.data, userDetailMap, teamById, userTeamMap, me.id, myPresence.status, search, sortKey, sortDir]);

  const filteredAgents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return displayAgents;
    return displayAgents.filter((bot) => {
      const extras = resolveAgentExtras(bot);
      return (
        bot.name.toLowerCase().includes(q) ||
        bot.description.toLowerCase().includes(q) ||
        extras.handle.toLowerCase().includes(q) ||
        AGENT_ENGINE_META[extras.engine].label.toLowerCase().includes(q)
      );
    });
  }, [displayAgents, search]);

  const filteredTeams = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q),
    );
  }, [teams, search]);

  const handleSort = (key: MemberSortKey) => {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir("asc");
    } else if (sortDir === "asc") {
      setSortDir("desc");
    } else {
      setSortKey(null);
      setSortDir("none");
    }
  };

  const rooms = useMemo(() => roomsQuery.data ?? [], [roomsQuery.data]);
  const openTeamRoom = (team: TeamView) => {
    const matched = rooms.find(
      (r) =>
        r.kind === "group" &&
        (r.title.toLowerCase().includes(team.name.toLowerCase()) ||
          r.title.toLowerCase().includes(team.slug.toLowerCase())),
    );
    if (matched) {
      void navigate({ to: "/messages/$roomId", params: { roomId: matched.id } });
      return;
    }
    openNewRoom("channel");
    toast.show({
      title: `${team.name} 채널이 아직 없어요. 새 채널을 만들어 보세요.`,
      color: "neutral",
    });
  };

  const isLoading = directoryQuery.isLoading || teamsQuery.isLoading;

  if (isMobile) {
    return (
      <div className="min-h-dvh bg-surface flex flex-col">
        <header className="cowork-mobile-bar">
          <div className="cowork-mobile-bar-left gap-2">
            <Link
              to="/"
              className="cowork-liquid-glass-btn shrink-0"
              aria-label="홈으로 돌아가기"
            >
              <Icon name="arrow-left" size={17} />
            </Link>
            <h1 className="text-[20px] font-semibold tracking-[-0.025em] text-normal m-0">
              멤버
            </h1>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto pt-[calc(62px+env(safe-area-inset-top,0px))] pb-[calc(96px+env(safe-area-inset-bottom,0px))]">
          <div className="px-5 pt-2 pb-3 flex flex-col gap-3">
            <div className="relative">
              <Icon
                name="search"
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-quiet"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="이름, @핸들, 팀 검색"
                className="cowork-input pl-9"
              />
            </div>

            <div className="flex items-center gap-1.5" role="tablist" aria-label="멤버 구분">
              {(
                [
                  { id: "members", label: `멤버 ${memberRows.length}` },
                  { id: "agents", label: `에이전트 ${filteredAgents.length}` },
                  { id: "teams", label: `팀 ${filteredTeams.length}` },
                ] as const
              ).map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`h-9 px-4 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-brand text-brand-on-loud"
                        : "bg-surface-lowered text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active"
                    }`}
                    onClick={() => setTab(item.id)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {isLoading ? (
            <div className="py-16 flex justify-center">
              <Spinner size="s" label="조직 정보 불러오는 중" />
            </div>
          ) : tab === "members" ? (
            memberRows.length === 0 ? (
              <div className="px-5 py-10">
                <CoworkEmptyState
                  size="m"
                  kind={search.trim() ? "search" : "empty"}
                  title="일치하는 멤버가 없어요"
                  description="다른 이름이나 팀으로 검색해 보세요."
                />
              </div>
            ) : (
              <div className="flex flex-col">
                {memberRows.map((row, idx) => (
                  <div key={row.id}>
                    {idx > 0 ? <div className="h-px bg-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_80%,transparent)] ml-[72px] mr-5" /> : null}
                    <div className="px-5 py-3 flex items-center gap-3.5">
                      <ProfileCard
                        triggerClassName="flex-1 min-w-0 gap-3.5"
                        profile={{
                          kind: "member",
                          id: row.id,
                          name: row.displayName,
                          email: row.email,
                          roleLabel: row.roleLabel,
                          teamLabel: row.team?.name,
                          teamSlug: row.team?.slug,
                          status: row.status,
                          statusLabel: row.statusLabel,
                          isSelf: row.id === me.id,
                          avatarShape: row.avatarMember,
                          avatarColor: row.avatarBgColor,
                          avatarStyle: row.avatarStyle,
                          avatarUrl: row.avatarUrl,
                          avatarDominantColor: row.avatarDominantColor,
                        }}
                        onMessage={
                          row.id !== me.id
                            ? () =>
                                startChatMutation.mutate({ kind: "dm", targetUserId: row.id })
                            : undefined
                        }
                        messageLoading={startChatMutation.isPending}
                      >
                        <UserAvatar
                          seed={row.id}
                          member={row.avatarMember}
                          avatarStyle={row.avatarStyle}
                          bgColor={row.avatarBgColor}
                          avatarUrl={row.avatarUrl}
                          dominantColor={row.avatarDominantColor}
                          size={38}
                          presenceColor={PRESENCE_META[row.status].color}
                          presenceBorderColor="var(--hkui-sys-color-surface-default)"
                        />
                        <div className="flex flex-col min-w-0 flex-1">
                          <span className="text-[14.5px] font-medium text-normal truncate">
                            {row.displayName}
                          </span>
                          <span className="text-[12.5px] text-quiet truncate">
                            {row.team ? `${row.team.name} · ${row.roleLabel}` : row.roleLabel}
                          </span>
                        </div>
                      </ProfileCard>
                      {row.id !== me.id ? (
                        <button
                          type="button"
                          className="w-9 h-9 rounded-full bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-normal inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          aria-label={`${row.displayName}님과 대화 시작`}
                          onClick={() =>
                            startChatMutation.mutate({ kind: "dm", targetUserId: row.id })
                          }
                        >
                          <Icon name="chat-round" size={17} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : tab === "agents" ? (
            filteredAgents.length === 0 ? (
              <div className="px-5 py-10">
                <CoworkEmptyState
                  size="m"
                  kind={search.trim() ? "search" : "empty"}
                  title="일치하는 에이전트가 없어요"
                  description="워크스페이스에 등록된 에이전트가 여기 표시돼요."
                />
              </div>
            ) : (
              <div className="flex flex-col">
                {filteredAgents.map((bot, idx) => {
                  const extras = resolveAgentExtras(bot);
                  const engineLabel = AGENT_ENGINE_META[extras.engine].label;
                  return (
                    <div key={bot.id}>
                      {idx > 0 ? <div className="h-px bg-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_80%,transparent)] ml-[72px] mr-5" /> : null}
                      <div className="px-5 py-3 flex items-center gap-3.5">
                        <ProfileCard
                          triggerClassName="flex-1 min-w-0 gap-3.5"
                          profile={{
                            kind: "agent",
                            id: bot.id,
                            name: bot.name,
                            handle: extras.handle,
                            roleLabel: "에이전트",
                            teamLabel: engineLabel,
                            description: bot.description || undefined,
                            status: "active",
                            avatarShape: bot.avatarShape,
                            avatarColor: bot.avatarColor,
                            avatarStyle: bot.avatarStyle,
                            avatarUrl: bot.avatarUrl,
                            avatarDominantColor: bot.avatarDominantColor,
                          }}
                          onMessage={() =>
                            startChatMutation.mutate({ kind: "bot_dm", targetBotId: bot.id })
                          }
                          messageLoading={startChatMutation.isPending}
                        >
                          <span className="w-[38px] h-[38px] rounded-[9px] bg-surface-lowered border border-surface/80 inline-flex items-center justify-center shrink-0">
                            <BotAvatar
                              shape={bot.avatarShape}
                              color={bot.avatarColor}
                              avatarUrl={bot.avatarUrl}
                              size="s"
                              className="!w-[30px] !h-[30px]"
                            />
                          </span>
                          <div className="flex flex-col min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[14.5px] font-medium text-normal truncate">
                                {bot.name}
                              </span>
                              <span className="cowork-ai-tag" aria-label="에이전트">
                                AI
                              </span>
                            </div>
                            <span className="text-[12px] text-quiet truncate">
                              {extras.handle} · {engineLabel}
                            </span>
                          </div>
                        </ProfileCard>
                        <button
                          type="button"
                          className="w-9 h-9 rounded-full bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-normal inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          aria-label={`${bot.name} 에이전트와 대화 시작`}
                          onClick={() =>
                            startChatMutation.mutate({ kind: "bot_dm", targetBotId: bot.id })
                          }
                        >
                          <Icon name="chat-round" size={17} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : filteredTeams.length === 0 ? (
            <div className="px-5 py-10">
              <CoworkEmptyState
                size="m"
                kind={search.trim() ? "search" : "empty"}
                title="등록된 팀이 없어요"
                description="관리자 설정에서 팀을 추가하면 이곳에 나타나요."
              />
            </div>
          ) : (
            <div className="flex flex-col">
              {filteredTeams.map((team, idx) => {
                const extras = resolveTeamExtras(team);
                const palette = resolveTeamColorStyle(extras.colorHex);
                return (
                  <div key={team.id}>
                    {idx > 0 ? <div className="h-px bg-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_80%,transparent)] ml-[72px] mr-5" /> : null}
                    <div className="px-5 py-3 flex items-center gap-3.5">
                      <span
                        className="w-[38px] h-[38px] rounded-[9px] inline-flex items-center justify-center shrink-0"
                        style={{ backgroundColor: palette.bg, color: palette.fg }}
                      >
                        <Icon name={extras.icon ?? "layers"} variant="duotone" size={19} />
                      </span>
                      <div className="flex flex-col min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[14.5px] font-medium text-normal truncate">
                            {team.name}
                          </span>
                          <span className="text-[11.5px]" style={{ color: palette.fg }}>
                            @{team.slug}
                          </span>
                        </div>
                        <span className="text-[12.5px] text-quiet truncate">
                          멤버 {team.memberCount}명
                        </span>
                      </div>
                      <button
                        type="button"
                        className="w-9 h-9 rounded-full bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-normal inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                        aria-label={`${team.name} 채널 열기`}
                        onClick={() => openTeamRoom(team)}
                      >
                        <Icon name="hashtag" size={16} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-surface">
      <div className="max-w-[960px] mx-auto px-6 lg:px-10 pt-9 pb-16">
        <header className="mb-6">
          <h1 className="text-[22px] leading-[28px] font-semibold tracking-[-0.025em] text-normal m-0">
            멤버
          </h1>
          <p className="text-[13.5px] text-quiet m-0 mt-1.5">
            워크스페이스의 멤버, 에이전트, 팀을 둘러보고 바로 대화를 시작해요.
          </p>
        </header>

        <div className="flex items-end justify-between gap-4 border-b border-surface mb-5">
          <div className="flex items-center gap-6" role="tablist" aria-label="멤버 구분">
            {(
              [
                { id: "members", label: "멤버", icon: "sticker-smile-square", count: memberRows.length },
                { id: "agents", label: "에이전트", icon: "bot", count: filteredAgents.length },
                { id: "teams", label: "팀", icon: "cat", count: filteredTeams.length },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`pb-2.5 text-[13.5px] font-medium border-b-2 inline-flex items-center gap-1.5 -mb-px transition-colors ${
                    active
                      ? "text-normal border-brand"
                      : "text-quiet border-transparent hover:text-normal"
                  }`}
                  onClick={() => setTab(item.id)}
                >
                  <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={15} />
                  <span>{item.label}</span>
                  <span className="text-[12px] text-quiet tabular-nums">{item.count}</span>
                </button>
              );
            })}
          </div>

          <div className="relative w-[260px] mb-2">
            <Icon
              name="search"
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-quiet pointer-events-none"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="이름, @핸들, 팀 검색"
              className="w-full h-9 pl-9 pr-3 rounded-[8px] bg-surface-raised border border-surface/85 text-[13px] text-normal placeholder:text-quiet/70 focus:bg-surface focus:border-brand focus:outline-none"
            />
          </div>
        </div>

        {isLoading ? (
          <div className="py-20 flex justify-center">
            <Spinner size="s" label="조직 정보 불러오는 중" />
          </div>
        ) : tab === "members" ? (
          memberRows.length === 0 ? (
            <CoworkEmptyState
              stage
              kind={search.trim() ? "search" : "empty"}
              title={search.trim() ? "조건에 맞는 멤버가 없어요" : "표시할 멤버가 없어요"}
              description={
                search.trim()
                  ? "검색어를 바꾸거나 지워서 전체 멤버를 확인해 보세요."
                  : "멤버를 초대하면 이곳에서 바로 대화를 시작할 수 있어요."
              }
              actions={
                search.trim() ? (
                  <button
                    type="button"
                    className="cowork-btn-secondary"
                    onClick={() => setSearch("")}
                  >
                    검색 초기화
                  </button>
                ) : undefined
              }
            />
          ) : (
            <Table className="cowork-table" size="m" data-layout="fixed" aria-label="멤버 목록">
              <thead>
                <tr>
                  <th>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 hover:text-normal"
                      onClick={() => handleSort("name")}
                    >
                      <span>이름</span>
                      <SortIndicator active={sortKey === "name"} dir={sortDir} />
                    </button>
                  </th>
                  <th className="w-[180px]">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 hover:text-normal"
                      onClick={() => handleSort("team")}
                    >
                      <span>소속 팀</span>
                      <SortIndicator active={sortKey === "team"} dir={sortDir} />
                    </button>
                  </th>
                  <th className="w-[96px]">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 hover:text-normal"
                      onClick={() => handleSort("role")}
                    >
                      <span>역할</span>
                      <SortIndicator active={sortKey === "role"} dir={sortDir} />
                    </button>
                  </th>
                  <th className="w-[84px]">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 hover:text-normal"
                      onClick={() => handleSort("status")}
                    >
                      <span>상태</span>
                      <SortIndicator active={sortKey === "status"} dir={sortDir} />
                    </button>
                  </th>
                  <th className="w-[124px] text-right">대화</th>
                </tr>
              </thead>
              <tbody>
                {memberRows.map((row) => {
                  const extras = row.team ? resolveTeamExtras(row.team) : null;
                  const palette = extras ? resolveTeamColorStyle(extras.colorHex) : null;
                  return (
                    <tr key={row.id}>
                      <td>
                        <ProfileCard
                          placement="bottom"
                          triggerClassName="max-w-full gap-3 min-w-0 hover:opacity-85 transition-opacity"
                          profile={{
                            kind: "member",
                            id: row.id,
                            name: row.displayName,
                            email: row.email,
                            roleLabel: row.roleLabel,
                            teamLabel: row.team?.name,
                            teamSlug: row.team?.slug,
                            status: row.status,
                            statusLabel: row.statusLabel,
                            isSelf: row.id === me.id,
                            avatarShape: row.avatarMember,
                            avatarColor: row.avatarBgColor,
                            avatarStyle: row.avatarStyle,
                            avatarUrl: row.avatarUrl,
                            avatarDominantColor: row.avatarDominantColor,
                          }}
                          onMessage={
                            row.id !== me.id
                              ? () =>
                                  startChatMutation.mutate({ kind: "dm", targetUserId: row.id })
                              : undefined
                          }
                          messageLoading={startChatMutation.isPending}
                        >
                          <UserAvatar
                            seed={row.id}
                            member={row.avatarMember}
                            avatarStyle={row.avatarStyle}
                            bgColor={row.avatarBgColor}
                            avatarUrl={row.avatarUrl}
                            dominantColor={row.avatarDominantColor}
                            size={34}
                            presenceColor={PRESENCE_META[row.status].color}
                            presenceBorderColor="var(--hkui-sys-color-surface-default)"
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="text-[14px] font-medium text-normal truncate">
                              {row.displayName}
                            </span>
                            <span className="text-[12px] text-quiet truncate">
                              {row.email}
                            </span>
                          </div>
                        </ProfileCard>
                      </td>
                      <td>
                        {row.team && palette ? (
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="text-[13px] text-normal truncate"
                              title={row.team.name}
                            >
                              {row.team.name}
                            </span>
                            <span
                              className="px-1.5 py-[1px] rounded-[5px] text-[11px] shrink-0 whitespace-nowrap"
                              style={{ backgroundColor: palette.bg, color: palette.fg }}
                            >
                              @{row.team.slug}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[12.5px] text-quiet/75">미배정</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="inline-flex px-2 py-0.5 rounded-[6px] bg-brand-quiet text-normal text-[11.5px] font-medium whitespace-nowrap">
                          {row.roleLabel}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-[12.5px] text-normal whitespace-nowrap">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: PRESENCE_META[row.status].color }}
                          />
                          {row.statusLabel}
                        </span>
                      </td>
                      <td className="text-right whitespace-nowrap">
                        {row.id === me.id ? (
                          <span className="text-[12px] text-quiet">나</span>
                        ) : (
                          <button
                            type="button"
                            className="cowork-btn-secondary h-8 px-3"
                            disabled={startChatMutation.isPending}
                            onClick={() =>
                              startChatMutation.mutate({ kind: "dm", targetUserId: row.id })
                            }
                          >
                            <Icon name="chat-round" size={14} className="text-quiet" />
                            <span>대화 시작</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )
        ) : tab === "agents" ? (
          filteredAgents.length === 0 ? (
            <CoworkEmptyState
              stage
              kind={search.trim() ? "search" : "empty"}
              title={search.trim() ? "일치하는 에이전트가 없어요" : "등록된 에이전트가 없어요"}
              description="워크스페이스 에이전트가 등록되면 이곳에서 바로 대화를 시작할 수 있어요."
            />
          ) : (
            <Table className="cowork-table" size="m" data-layout="fixed" aria-label="에이전트 목록">
              <thead>
                <tr>
                  <th>에이전트</th>
                  <th className="w-[220px]">실행 엔진</th>
                  <th className="w-[84px]">상태</th>
                  <th className="w-[124px] text-right">대화</th>
                </tr>
              </thead>
              <tbody>
                {filteredAgents.map((bot) => {
                  const extras = resolveAgentExtras(bot);
                  const engineLabel = AGENT_ENGINE_META[extras.engine].label;
                  return (
                    <tr key={bot.id}>
                      <td>
                        <ProfileCard
                          placement="bottom"
                          triggerClassName="max-w-full gap-3 min-w-0 hover:opacity-85 transition-opacity"
                          profile={{
                            kind: "agent",
                            id: bot.id,
                            name: bot.name,
                            handle: extras.handle,
                            roleLabel: "에이전트",
                            teamLabel: engineLabel,
                            description: bot.description || undefined,
                            status: "active",
                            avatarShape: bot.avatarShape,
                            avatarColor: bot.avatarColor,
                            avatarStyle: bot.avatarStyle,
                            avatarUrl: bot.avatarUrl,
                            avatarDominantColor: bot.avatarDominantColor,
                          }}
                          onMessage={() =>
                            startChatMutation.mutate({ kind: "bot_dm", targetBotId: bot.id })
                          }
                          messageLoading={startChatMutation.isPending}
                        >
                          <span className="w-[34px] h-[34px] rounded-[8px] bg-surface-lowered border border-surface/80 inline-flex items-center justify-center shrink-0">
                            <BotAvatar
                              shape={bot.avatarShape}
                              color={bot.avatarColor}
                              avatarUrl={bot.avatarUrl}
                              size="xs"
                              className="!w-[27px] !h-[27px]"
                            />
                          </span>
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[14px] font-medium text-normal truncate">
                                {bot.name}
                              </span>
                              <span className="cowork-ai-tag" aria-label="에이전트">
                                AI
                              </span>
                            </div>
                            <span className="text-[12px] text-quiet truncate">
                              {extras.handle}
                            </span>
                          </div>
                        </ProfileCard>
                      </td>
                      <td>
                        <div className="flex flex-col min-w-0">
                          <span className="text-[13px] text-normal truncate" title={engineLabel}>
                            {engineLabel}
                          </span>
                          {bot.description ? (
                            <span
                              className="text-[11.5px] text-quiet truncate"
                              title={bot.description}
                            >
                              {bot.description}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-[12.5px] text-normal whitespace-nowrap">
                          <span className="w-1.5 h-1.5 rounded-full bg-success shrink-0" />
                          활성
                        </span>
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          type="button"
                          className="cowork-btn-secondary h-8 px-3"
                          disabled={startChatMutation.isPending}
                          onClick={() =>
                            startChatMutation.mutate({ kind: "bot_dm", targetBotId: bot.id })
                          }
                        >
                          <Icon name="chat-round" size={14} className="text-quiet" />
                          <span>대화 시작</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )
        ) : filteredTeams.length === 0 ? (
          <CoworkEmptyState
            stage
            kind={search.trim() ? "search" : "empty"}
            title={search.trim() ? "일치하는 팀이 없어요" : "등록된 팀이 없어요"}
            description="관리자 설정에서 팀을 만들면 이곳에서 구성을 확인할 수 있어요."
          />
        ) : (
          <Table className="cowork-table" size="m" data-layout="fixed" aria-label="팀 목록">
            <thead>
              <tr>
                <th className="w-[220px]">팀</th>
                <th>소개</th>
                <th className="w-[96px]">구성</th>
                <th className="w-[148px] text-right">채널</th>
              </tr>
            </thead>
            <tbody>
              {filteredTeams.map((team) => {
                const extras = resolveTeamExtras(team);
                const palette = resolveTeamColorStyle(extras.colorHex);
                return (
                  <tr key={team.id}>
                    <td>
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-9 h-9 rounded-[9px] inline-flex items-center justify-center shrink-0"
                          style={{ backgroundColor: palette.bg, color: palette.fg }}
                        >
                          <Icon name={extras.icon ?? "layers"} variant="duotone" size={18} />
                        </span>
                        <div className="flex flex-col min-w-0">
                          <span
                            className="text-[14px] font-medium text-normal truncate"
                            title={team.name}
                          >
                            {team.name}
                          </span>
                          <span
                            className="text-[12px] truncate"
                            style={{ color: palette.fg }}
                          >
                            @{team.slug}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span
                        className="block text-[13px] text-quiet truncate"
                        title={team.description || undefined}
                      >
                        {team.description || "설명이 아직 없어요."}
                      </span>
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="text-[12.5px] text-normal whitespace-nowrap">
                        멤버 {team.memberCount}명
                      </span>
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <button
                        type="button"
                        className="cowork-btn-secondary h-8 px-3 max-w-full"
                        onClick={() => openTeamRoom(team)}
                      >
                        <Icon name="hashtag" size={13} className="text-quiet shrink-0" />
                        <span className="truncate">{team.name}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </div>
    </div>
  );
}

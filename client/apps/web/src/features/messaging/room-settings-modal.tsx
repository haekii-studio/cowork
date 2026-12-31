import { useMemo, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Field,
  SegmentedControl,
  Select,
  Switch,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import {
  useRemoveMessageBookmark,
  useSavedBookmarks,
} from "@/features/workspace";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import type {
  ChatRoomDetailView,
  DirectoryBotSummary,
  DirectoryUserSummary,
} from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { hasPermission } from "@/shared/lib/permissions";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { Icon, type IconName } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { formatFileSize } from "@/shared/ui/rich-editor/file-utils";
import { UserAvatar } from "@/shared/ui/user-avatar";
import {
  resolveRoomPref,
  type AgentApprovalPolicy,
  type RoomNotifyMode,
} from "./room-prefs-adapter";

interface RoomSettingsModalProps {
  open: boolean;
  room: ChatRoomDetailView;
  currentUserId: string;
  directoryUsers: ReadonlyArray<DirectoryUserSummary>;
  directoryBots: ReadonlyArray<DirectoryBotSummary>;
  onClose: () => void;
  onLeftRoom?: () => void;
}

const NOTIFY_OPTIONS: ReadonlyArray<{
  id: RoomNotifyMode;
  label: string;
  shortDesc: string;
  desc: string;
}> = [
  { id: "all", label: "모든 메시지", shortDesc: "새 글마다 알림", desc: "새 글이 올라올 때마다 알려요." },
  {
    id: "mentions",
    label: "@멘션만",
    shortDesc: "권장 기본값",
    desc: "나를 부른 메시지와 답글만 알려요.",
  },
  { id: "mute", label: "음소거", shortDesc: "모든 알림 끄기", desc: "배지와 알림을 모두 꺼요." },
];

const APPROVAL_OPTIONS: ReadonlyArray<{
  id: AgentApprovalPolicy;
  label: string;
  desc: string;
}> = [
  {
    id: "read_auto",
    label: "읽기 전용 도구 자동 허용",
    desc: "검색과 조회 도구는 묻지 않고 바로 실행해요.",
  },
  {
    id: "ask_all",
    label: "모든 도구 실행 전 승인 요청",
    desc: "실행하기 전에 항상 확인 카드를 띄워요.",
  },
  {
    id: "trusted_read",
    label: "쓰기 작업만 승인 요청",
    desc: "파일·정책 변경 전 diff 승인 카드를 띄워요.",
  },
];

interface SettingsTabDef {
  id: string;
  label: string;
  icon: IconName;
}

/**
 * C-4 / C-5 / C-6 / C-7. 대화방 유형별 설정 모달 (Stitch V2 1:1 2단 구조).
 * - 채널 설정 (channel_public / channel_private)
 * - 그룹 대화 설정 (group)
 * - 멤버 1:1 DM 설정 (dm)
 * - 에이전트 1:1 DM 설정 (bot_dm)
 */
export function RoomSettingsModal(props: RoomSettingsModalProps) {
  return (
    <RoomSettingsModalInner
      key={props.open ? `open-${props.room.id}` : `closed-${props.room.id}`}
      {...props}
    />
  );
}

function RoomSettingsModalInner({
  open,
  room,
  currentUserId,
  directoryUsers,
  directoryBots,
  onClose,
  onLeftRoom,
}: RoomSettingsModalProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: me } = useQuery(meQueryOptions());
  const canManageAgents = hasPermission(me, "agents.manage");
  const pref = resolveRoomPref(room);
  const bookmarks = useSavedBookmarks();
  const removeMessageBookmark = useRemoveMessageBookmark();

  const roomBookmarks = useMemo(
    () => bookmarks.filter((b) => b.roomId === room.id),
    [bookmarks, room.id],
  );

  const modalKind: "channel" | "group" | "dm" | "agent_dm" =
    room.kind === "bot_dm"
      ? "agent_dm"
      : room.kind === "dm"
        ? "dm"
        : pref.roomType === "group"
          ? "group"
          : "channel";

  const tabs = useMemo<SettingsTabDef[]>(() => {
    if (modalKind === "channel") {
      return [
        { id: "overview", label: "개요", icon: "sliders" },
        { id: "notify", label: "알림", icon: "bell" },
        { id: "members", label: `참여자 · ${room.members.length}`, icon: "users" },
        { id: "agents", label: `에이전트 · ${room.botCount}`, icon: "bot" },
        { id: "bookmarks", label: `북마크 · ${roomBookmarks.length}`, icon: "bookmark" },
      ];
    }
    if (modalKind === "group") {
      return [
        { id: "overview", label: "개요", icon: "sliders" },
        { id: "members", label: `참여자 · ${room.members.length}`, icon: "users" },
        { id: "notify", label: "알림 · 고정", icon: "bell" },
        { id: "convert", label: "채널 전환", icon: "lock" },
      ];
    }
    if (modalKind === "dm") {
      return [
        { id: "profile", label: "프로필 · 정보", icon: "user-id" },
        { id: "notify", label: "알림 · 고정", icon: "bell" },
        { id: "files", label: "공유 파일", icon: "file-text" },
      ];
    }
    return [
      { id: "model", label: "모델 · 추론", icon: "cpu-bolt" },
      { id: "approval", label: "도구 승인 예외", icon: "shield-lock" },
      { id: "context", label: "문맥 · 예약", icon: "refresh" },
      { id: "notify", label: "알림 · 고정", icon: "bell" },
    ];
  }, [modalKind, room.members.length, room.botCount, roomBookmarks.length]);

  const [activeTab, setActiveTab] = useState(tabs[0]?.id ?? "overview");
  const [name, setName] = useState(room.title);
  const [description, setDescription] = useState(room.description);
  const [pinned, setPinned] = useState(room.pinned);
  const [isPrivate, setIsPrivate] = useState(pref.roomType === "channel_private");
  const [notifyMode, setNotifyMode] = useState<RoomNotifyMode>(
    pref.notifyMode ?? (room.muted ? "mute" : "mentions"),
  );
  const [overrideModel, setOverrideModel] = useState(pref.overrideModel ?? "");
  const [overrideThinking, setOverrideThinking] = useState<"꺼짐" | "낮음" | "보통" | "높음">(
    pref.overrideThinking ?? "보통",
  );
  const [approvalPolicy, setApprovalPolicy] = useState<AgentApprovalPolicy>(
    pref.approvalPolicy ?? "read_auto",
  );
  const [inviteUserId, setInviteUserId] = useState("");
  const [inviteBotId, setInviteBotId] = useState("");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const filesQuery = useQuery({
    queryKey: coworkQueryKeys.messagingAttachments(room.id),
    queryFn: () => coworkApi.messaging.listAttachments(room.id, 30),
    enabled: open && modalKind === "dm" && activeTab === "files",
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (modalKind === "channel" || modalKind === "group") {
        await coworkApi.messaging.updateRoom(room.id, {
          name: name.trim() || room.title,
          description: description.trim(),
          pinned,
          muted: notifyMode === "mute",
          notifyMode,
          roomType:
            modalKind === "channel"
              ? isPrivate
                ? "channel_private"
                : "channel_public"
              : "group",
        });
      } else {
        await coworkApi.messaging.updateRoom(room.id, {
          pinned,
          muted: notifyMode === "mute",
          notifyMode,
          ...(modalKind === "agent_dm"
            ? {
                overrideModel: overrideModel.trim() || null,
                overrideThinking,
                approvalPolicy,
              }
            : {}),
        });
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) }),
      ]);
      toast.show({ title: "설정을 저장했어요.", color: "success" });
      onClose();
    },
    onError: (err) => {
      toast.show({
        title: "설정을 저장하지 못했어요",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const addMembersMutation = useMutation({
    mutationFn: (payload: { userIds?: string[]; botIds?: string[] }) =>
      coworkApi.messaging.addMembers(room.id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
      setInviteUserId("");
      setInviteBotId("");
      toast.show({ title: "초대를 완료했어요.", color: "success" });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (memberId: string) => coworkApi.messaging.removeMember(room.id, memberId),
    onSuccess: (_res, memberId) => {
      const removedMe = room.members.find((m) => m.id === memberId)?.userId === currentUserId;
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) });
      if (removedMe) {
        toast.show({ title: "대화방에서 나왔어요.", color: "neutral" });
        onClose();
        onLeftRoom?.();
      } else {
        toast.show({ title: "참여자를 정리했어요.", color: "neutral" });
      }
    },
  });

  const resetContextMutation = useMutation({
    mutationFn: () => coworkApi.messaging.resetContext(room.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingMessages(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) });
      toast.show({ title: "대화 문맥을 초기화했어요.", color: "neutral" });
    },
  });

  const deleteRoomMutation = useMutation({
    mutationFn: () => coworkApi.messaging.deleteRoom(room.id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) });
      queryClient.removeQueries({ queryKey: coworkQueryKeys.messagingMessages(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
      setDeleteConfirmOpen(false);
      toast.show({ title: "에이전트 대화를 완전히 삭제했어요.", color: "neutral" });
      onClose();
      onLeftRoom?.();
    },
    onError: (err) => {
      toast.show({
        title: "대화를 삭제하지 못했어요",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const handleArchiveChannel = () => {
    void coworkApi.messaging
      .updateRoom(room.id, { archived: true })
      .then(async () => {
        await queryClient.invalidateQueries({
          queryKey: coworkQueryKeys.messagingRooms,
        });
        toast.show({ title: "채널을 보관했어요.", color: "neutral" });
        onClose();
        onLeftRoom?.();
      })
      .catch(() => {
        toast.show({ title: "채널을 보관하지 못했어요.", color: "danger" });
      });
  };

  const existingUserIds = new Set(room.members.map((m) => m.userId).filter(Boolean));
  const existingBotIds = new Set(room.members.map((m) => m.botId).filter(Boolean));
  const invitableUsers = directoryUsers.filter((u) => !existingUserIds.has(u.id));
  const invitableBots = directoryBots.filter((b) => !existingBotIds.has(b.id));
  const myMemberRow = room.members.find((m) => m.userId === currentUserId);
  const agentMembers = room.members.filter((m) => m.memberType === "bot");
  const humanMembers = room.members.filter((m) => m.memberType === "user");

  const modalTitle =
    modalKind === "channel"
      ? "채널 설정"
      : modalKind === "group"
        ? "그룹 대화 설정"
        : modalKind === "agent_dm"
          ? "에이전트 대화 설정"
          : "1:1 대화 설정";

  const displayRoomTitle = modalKind === "channel" ? `# ${room.title}` : room.title;

  const headerSubtitle =
    modalKind === "channel"
      ? "채널 정보, 알림 3단계, 기본 참여 에이전트, 북마크를 관리해요."
      : modalKind === "group"
        ? "그룹 정보, 참여자, 알림 설정과 채널 전환을 관리해요."
        : modalKind === "agent_dm"
          ? "모델 오버라이드, 도구 승인 정책, 문맥 초기화를 관리해요."
          : "프로필 정보, 알림 설정, 공유 파일을 확인해요.";

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate();
  };

  return (
    <>
    <ResponsiveFormDialog
      id="cowork-room-settings-dialog"
      open={open}
      label={displayRoomTitle}
      size="l"
      className="cowork-flush-dialog md:!w-[760px] md:!max-w-[calc(100vw-32px)]"
      onClose={onClose}
    >
      <form
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col md:flex-row max-h-[85dvh] md:h-[620px] md:max-h-[85dvh] overflow-hidden"
      >
        {/* 좌측 184px 레일 (Stitch C-4 1:1 · 상단 h-[76px] 수평 칼정렬) */}
        <nav
          className="md:w-[184px] shrink-0 bg-surface-lowered md:border-r border-b md:border-b-0 border-surface flex flex-col"
          aria-label="설정 항목"
        >
          <div className="hidden md:flex h-[76px] px-5 border-b border-surface flex-col justify-center shrink-0">
            <div className="text-[10.5px] font-semibold tracking-[0.02em] text-quiet mb-0.5">
              {modalTitle}
            </div>
            <div className="text-[14px] font-semibold text-normal truncate">
              {displayRoomTitle}
            </div>
          </div>

          <div className="p-2.5 flex md:flex-col gap-0.5 overflow-x-auto">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  className={`h-8 px-2.5 rounded-[7px] flex items-center gap-2 text-[12.5px] font-medium text-left whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                    active
                      ? "bg-neutral-quiet text-normal"
                      : "text-quiet hover:bg-surface-hover active:bg-surface-active hover:text-normal"
                  }`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon
                    name={tab.icon}
                    variant={active ? "duotone" : "linear"}
                    size={15}
                    className="shrink-0"
                  />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* 우측 본문 */}
        <div className="flex-1 min-w-0 flex flex-col bg-surface min-h-0">
          <header className="h-[68px] md:h-[76px] px-5 md:px-6 border-b border-surface flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <h2 className="text-[16px] md:text-[17px] font-semibold tracking-[-0.02em] text-normal m-0 truncate">
                {displayRoomTitle}
              </h2>
              <p className="text-[12px] md:text-[12.5px] text-quiet m-0 mt-0.5 truncate">
                {headerSubtitle}
              </p>
            </div>
            <Button
              variant="plain"
              size="s"
              className="rounded-[6px] bg-surface-lowered text-quiet hover:text-normal shrink-0"
              aria-label="닫기"
              onClick={onClose}
            >
              <Icon name="close" size={14} />
            </Button>
          </header>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 md:px-6 py-5 flex flex-col gap-5">
            {/* 채널 · 그룹 개요 (Stitch C-4 1:1) */}
            {activeTab === "overview" && (modalKind === "channel" || modalKind === "group") ? (
              <>
                <div
                  className={
                    modalKind === "channel"
                      ? "grid grid-cols-1 sm:grid-cols-2 gap-3 items-end"
                      : "flex flex-col gap-3"
                  }
                >
                  <Field
                    label={modalKind === "channel" ? "채널 이름" : "그룹 이름"}
                    htmlFor="cowork-room-edit-name"
                  >
                    <TextField
                      id="cowork-room-edit-name"
                      type="text"
                      variant="filled"
                      size="m"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </Field>

                  {modalKind === "channel" ? (
                    <label className="flex items-center justify-between px-3 rounded-[8px] bg-surface-raised border border-surface h-10 cursor-pointer">
                      <span className="text-[12.5px] font-medium text-normal inline-flex items-center gap-1.5">
                        <Icon name="lock" size={14} className="text-quiet" />
                        <span>비공개 채널</span>
                      </span>
                      <Switch
                        size="s"
                        aria-label="비공개 채널"
                        checked={isPrivate}
                        onChange={(e) => setIsPrivate(e.target.checked)}
                      />
                    </label>
                  ) : null}
                </div>

                <Field
                  label={modalKind === "channel" ? "채널 주제" : "설명"}
                  htmlFor="cowork-room-edit-desc"
                >
                  <TextField
                    id="cowork-room-edit-desc"
                    type="text"
                    variant="filled"
                    size="m"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="대화방 주제"
                  />
                </Field>

                {/* 내 알림 설정: 3열 토널 라디오 카드 */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-normal">내 알림 설정</span>
                    <span className="text-[11px] text-quiet">스레드 알림 별도 수신 켜짐</span>
                  </div>
                  <div
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                    role="radiogroup"
                    aria-label="내 알림 설정"
                  >
                    {NOTIFY_OPTIONS.map((opt) => {
                      const selected = notifyMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setNotifyMode(opt.id)}
                          className={`p-3 rounded-[10px] flex items-start gap-2.5 text-left transition-colors cursor-pointer ${
                            selected
                              ? "bg-neutral-quiet"
                              : "bg-surface-raised hover:bg-surface-hover"
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 mt-0.5 rounded-full bg-surface shrink-0 ${
                              selected
                                ? "border-[4.5px] border-brand"
                                : "border border-[var(--hkui-sys-color-neutral-border-normal)]"
                            }`}
                          />
                          <div className="min-w-0">
                            <div
                              className={`text-[12.5px] text-normal ${
                                selected ? "font-semibold" : "font-medium"
                              }`}
                            >
                              {opt.label}
                            </div>
                            <div className="text-[11px] text-quiet mt-0.5">{opt.shortDesc}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 기본 참여 에이전트 */}
                {modalKind === "channel" ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[12.5px] font-semibold text-normal">
                      기본 참여 에이전트
                    </span>
                    {agentMembers.length === 0 ? (
                      <div className="py-3 border-t border-b border-surface text-[12.5px] text-quiet">
                        참여 중인 에이전트가 아직 없어요. 에이전트 탭에서 추가할 수 있어요.
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                        {agentMembers.map((m) => (
                          <div
                            key={m.id}
                            className="py-2.5 flex items-center justify-between gap-3 text-[12.5px]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <BotAvatar
                                shape={m.avatarShape}
                                color={m.avatarColor}
                                avatarStyle={m.avatarStyle}
                                avatarUrl={m.avatarUrl}
                                dominantColor={m.avatarDominantColor}
                                size="xs"
                                className="!w-[26px] !h-[26px] !rounded-[6px] shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="font-medium text-normal flex items-center gap-1.5">
                                  <span className="truncate">{m.displayName}</span>
                                  <span className="cowork-ai-tag-compact" aria-label="에이전트">
                                    AI
                                  </span>
                                </div>
                                <div className="text-[11px] text-quiet truncate">
                                  @멘션 시 응답해요
                                </div>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-[5px] bg-surface-lowered text-[11px] text-quiet shrink-0">
                              @멘션만
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </>
            ) : null}

            {/* 알림 · 고정 */}
            {activeTab === "notify" ? (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between pb-3 border-b border-surface">
                  <div>
                    <div className="text-[13px] font-medium text-normal">사이드바 상단 고정</div>
                    <div className="text-[12px] text-quiet">
                      자주 찾는 대화를 목록 위쪽에 고정해요.
                    </div>
                  </div>
                  <Switch
                    size="s"
                    aria-label="사이드바 상단 고정"
                    checked={pinned}
                    onChange={(e) => setPinned(e.target.checked)}
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <div className="text-[12.5px] font-medium text-normal">알림 수준</div>
                  <div className="flex flex-col divide-y divide-surface/75">
                    {NOTIFY_OPTIONS.map((opt) => {
                      const selected = notifyMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className="py-2.5 px-2 -mx-2 rounded-[7px] flex items-center justify-between text-left hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer"
                          onClick={() => setNotifyMode(opt.id)}
                        >
                          <div>
                            <div className="text-[13px] font-medium text-normal">{opt.label}</div>
                            <div className="text-[12px] text-quiet">{opt.desc}</div>
                          </div>
                          <span
                            className={`w-4 h-4 rounded-full bg-surface shrink-0 ${
                              selected
                                ? "border-[4.5px] border-brand"
                                : "border border-[var(--hkui-sys-color-neutral-border-normal)]"
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            {/* 참여자 */}
            {activeTab === "members" ? (
              <div className="flex flex-col gap-4">
                {invitableUsers.length > 0 ? (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <Select
                        variant="filled"
                        size="m"
                        value={inviteUserId}
                        onChange={(e) => setInviteUserId(e.target.value)}
                        aria-label="초대할 멤버 선택"
                      >
                        <option value="">초대할 멤버 선택</option>
                        {invitableUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.displayName} ({u.email})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <Button
                      variant="outlined"
                      size="m"
                      disabled={!inviteUserId}
                      loading={addMembersMutation.isPending}
                      onClick={() => addMembersMutation.mutate({ userIds: [inviteUserId] })}
                    >
                      초대
                    </Button>
                  </div>
                ) : null}

                <div className="flex flex-col divide-y divide-surface/70">
                  {humanMembers.map((m) => (
                    <div key={m.id} className="py-2.5 flex items-center gap-3">
                      <UserAvatar
                        seed={m.userId ?? m.displayName}
                        member={m.avatarShape}
                        avatarStyle={m.avatarStyle}
                        bgColor={m.avatarColor}
                        avatarUrl={m.avatarUrl}
                        dominantColor={m.avatarDominantColor}
                        size={32}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] font-medium text-normal truncate">
                          {m.displayName}
                          {m.userId === currentUserId ? " (나)" : ""}
                        </div>
                        <div className="text-[12px] text-quiet truncate">
                          {m.email ?? (m.role === "owner" ? "방장" : "참여자")}
                        </div>
                      </div>
                      {m.userId !== currentUserId ? (
                        <Button
                          variant="plain"
                          size="xs"
                          className="text-quiet hover:text-danger-on-quiet"
                          onClick={() => removeMemberMutation.mutate(m.id)}
                        >
                          제외
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* 에이전트 (채널 설정) */}
            {activeTab === "agents" ? (
              <div className="flex flex-col gap-4">
                {invitableBots.length > 0 ? (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <Select
                        variant="filled"
                        size="m"
                        value={inviteBotId}
                        onChange={(e) => setInviteBotId(e.target.value)}
                        aria-label="참여시킬 에이전트 선택"
                      >
                        <option value="">에이전트 선택</option>
                        {invitableBots.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <Button
                      variant="outlined"
                      size="m"
                      disabled={!inviteBotId}
                      loading={addMembersMutation.isPending}
                      onClick={() => addMembersMutation.mutate({ botIds: [inviteBotId] })}
                    >
                      추가
                    </Button>
                  </div>
                ) : null}

                {agentMembers.length === 0 ? (
                  <p className="text-[13px] text-quiet m-0 py-6 text-center">
                    참여 중인 에이전트가 아직 없어요.
                  </p>
                ) : (
                  <div className="flex flex-col divide-y divide-surface/70">
                    {agentMembers.map((m) => (
                      <div key={m.id} className="py-2.5 flex items-center gap-3">
                        <BotAvatar
                          shape={m.avatarShape}
                          color={m.avatarColor}
                          avatarStyle={m.avatarStyle}
                          avatarUrl={m.avatarUrl}
                          dominantColor={m.avatarDominantColor}
                          size="s"
                          className="!w-8 !h-8 !rounded-[9px]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[13.5px] font-medium text-normal truncate">
                              {m.displayName}
                            </span>
                            <span className="cowork-ai-tag" aria-label="에이전트">
                              AI
                            </span>
                          </div>
                          <div className="text-[12px] text-quiet">@멘션 시 응답해요</div>
                        </div>
                        <Button
                          variant="plain"
                          size="xs"
                          className="text-quiet hover:text-danger-on-quiet"
                          onClick={() => removeMemberMutation.mutate(m.id)}
                        >
                          제외
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {/* 북마크 */}
            {activeTab === "bookmarks" ? (
              roomBookmarks.length === 0 ? (
                <p className="text-[13px] text-quiet m-0 py-8 text-center">
                  이 채널에 저장된 북마크가 아직 없어요.
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-surface/70">
                  {roomBookmarks.map((bm) => (
                    <div key={bm.messageId} className="py-2.5 flex items-start gap-2">
                      <Icon
                        name="bookmark"
                        variant="duotone"
                        size={15}
                        className="text-normal mt-0.5 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-medium text-normal">{bm.senderName}</div>
                        <div className="text-[12.5px] text-quiet truncate">{bm.bodyText}</div>
                      </div>
                      <Button
                        variant="plain"
                        size="xs"
                        className="text-quiet hover:text-normal"
                        onClick={() => removeMessageBookmark(bm.messageId)}
                      >
                        해제
                      </Button>
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {/* 그룹 -> 채널 전환 */}
            {activeTab === "convert" ? (
              <div className="flex flex-col gap-4">
                <div className="p-4 rounded-[10px] bg-surface-raised border border-surface/80 flex flex-col gap-2">
                  <div className="text-[13.5px] font-semibold text-normal">비공개 채널로 전환</div>
                  <p className="text-[12.5px] text-quiet m-0">
                    기존 대화를 유지한 채 주제, 북마크, 참여자 권한을 갖춘 정식 비공개 채널로 전환해요.
                  </p>
                  <div className="pt-1">
                    <Button
                      variant="outlined"
                      size="s"
                      onClick={() => {
                        void coworkApi.messaging
                          .updateRoom(room.id, { roomType: "channel_private" })
                          .then(async () => {
                            await Promise.all([
                              queryClient.invalidateQueries({
                                queryKey: coworkQueryKeys.messagingRooms,
                              }),
                              queryClient.invalidateQueries({
                                queryKey: coworkQueryKeys.messagingRoom(room.id),
                              }),
                            ]);
                            toast.show({ title: "비공개 채널로 전환했어요.", color: "success" });
                            onClose();
                          })
                          .catch(() => {
                            toast.show({ title: "채널 전환에 실패했어요.", color: "danger" });
                          });
                      }}
                    >
                      채널로 전환
                    </Button>
                  </div>
                </div>

                {myMemberRow ? (
                  <div className="pt-3 border-t border-surface flex items-center justify-between">
                    <div>
                      <div className="text-[13px] font-medium text-normal">그룹 나가기</div>
                      <div className="text-[12px] text-quiet">
                        다시 참여하려면 다른 멤버의 초대가 필요해요.
                      </div>
                    </div>
                    <Button
                      variant="plain"
                      color="danger"
                      size="s"
                      onClick={() => removeMemberMutation.mutate(myMemberRow.id)}
                    >
                      나가기
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* 멤버 DM 프로필 */}
            {activeTab === "profile" && modalKind === "dm" ? (
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-3.5 pb-4 border-b border-surface">
                  <UserAvatar
                    seed={room.peerUserId ?? room.title}
                    member={room.avatarShape}
                    avatarStyle={room.avatarStyle}
                    bgColor={room.avatarColor}
                    avatarUrl={room.avatarUrl}
                    dominantColor={room.avatarDominantColor}
                    size={48}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold text-normal">{room.title}</div>
                    <div className="text-[12.5px] text-quiet">온라인 · 1:1 대화</div>
                  </div>
                  <Button
                    variant="outlined"
                    size="s"
                    render={<Link to="/org" onClick={onClose} />}
                  >
                    멤버에서 보기
                  </Button>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[13px] font-medium text-normal">목록에서 숨기기</div>
                    <div className="text-[12px] text-quiet">
                      대화 기록은 유지되며 새 메시지가 오면 다시 보여요.
                    </div>
                  </div>
                  <Button
                    variant="outlined"
                    size="s"
                    onClick={() => {
                      void coworkApi.messaging
                        .updateRoom(room.id, { hidden: true })
                        .then(async () => {
                          await queryClient.invalidateQueries({
                            queryKey: coworkQueryKeys.messagingRooms,
                          });
                          toast.show({ title: "사이드바 목록에서 숨겼어요.", color: "neutral" });
                          onClose();
                          onLeftRoom?.();
                        })
                        .catch(() => {
                          toast.show({ title: "목록에서 숨기지 못했어요.", color: "danger" });
                        });
                    }}
                  >
                    숨기기
                  </Button>
                </div>
              </div>
            ) : null}

            {/* 멤버 DM 공유 파일 */}
            {activeTab === "files" ? (
              filesQuery.isLoading ? (
                <p className="text-[13px] text-quiet m-0 py-6 text-center">불러오는 중...</p>
              ) : (filesQuery.data ?? []).length === 0 ? (
                <p className="text-[13px] text-quiet m-0 py-6 text-center">
                  공유된 파일이 아직 없어요.
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-surface/70">
                  {(filesQuery.data ?? []).map((f) => (
                    <a
                      key={f.id}
                      href={f.url}
                      download={f.fileName}
                      className="py-2.5 flex items-center gap-3 hover:bg-surface-hover active:bg-surface-active rounded-[6px] px-1 -mx-1"
                    >
                      <Icon name="file-text" size={16} className="text-quiet shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium text-normal truncate">
                          {f.fileName}
                        </div>
                        <div className="text-[11.5px] text-quiet">
                          {formatFileSize(f.sizeBytes)} · {formatRelativeDate(f.createdAt)}
                        </div>
                      </div>
                    </a>
                  ))}
                </div>
              )
            ) : null}

            {/* 에이전트 DM 모델 · 추론 */}
            {activeTab === "model" && modalKind === "agent_dm" ? (
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-3 p-3 rounded-[10px] bg-surface-raised border border-surface/80">
                  <BotAvatar
                    shape={room.avatarShape}
                    color={room.avatarColor}
                    avatarStyle={room.avatarStyle}
                    avatarUrl={room.avatarUrl}
                    dominantColor={room.avatarDominantColor}
                    size="s"
                    className="!w-10 !h-10 !rounded-[11px]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[14px] font-semibold text-normal">{room.title}</span>
                      <span className="cowork-ai-tag" aria-label="에이전트">
                        AI
                      </span>
                    </div>
                    <div className="text-[12px] text-quiet truncate">
                      {room.description || "워크스페이스 에이전트"}
                    </div>
                  </div>
                  {room.primaryBotId && canManageAgents ? (
                    <Button
                      variant="outlined"
                      size="s"
                      render={
                        <Link
                          to="/admin/agents/$botId"
                          params={{ botId: room.primaryBotId }}
                          onClick={onClose}
                        />
                      }
                    >
                      스튜디오 편집
                    </Button>
                  ) : null}
                </div>

                <Field
                  label="이 대화의 기본 모델 오버라이드 (선택)"
                  htmlFor="cowork-agent-override-model"
                >
                  <TextField
                    id="cowork-agent-override-model"
                    type="text"
                    variant="filled"
                    size="m"
                    value={overrideModel}
                    onChange={(e) => setOverrideModel(e.target.value)}
                    placeholder="비워 두면 에이전트 기본 모델 사용"
                  />
                </Field>

                <div className="flex flex-col gap-1.5">
                  <div className="text-[12.5px] font-medium text-normal">추론 강도</div>
                  <SegmentedControl
                    label="추론 강도"
                    size="m"
                    fit="equal"
                    className="w-full"
                    value={overrideThinking}
                    onValueChange={(next) =>
                      setOverrideThinking(next as "꺼짐" | "낮음" | "보통" | "높음")
                    }
                    options={[
                      { value: "꺼짐", label: "꺼짐" },
                      { value: "낮음", label: "낮음" },
                      { value: "보통", label: "보통" },
                      { value: "높음", label: "높음" },
                    ]}
                  />
                </div>
              </div>
            ) : null}

            {/* 에이전트 도구 승인 예외 */}
            {activeTab === "approval" ? (
              <div className="flex flex-col divide-y divide-surface/75">
                {APPROVAL_OPTIONS.map((opt) => {
                  const selected = approvalPolicy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className="py-3 px-2 -mx-2 rounded-[7px] flex items-center justify-between text-left hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer"
                      onClick={() => setApprovalPolicy(opt.id)}
                    >
                      <div>
                        <div className="text-[13px] font-medium text-normal">{opt.label}</div>
                        <div className="text-[12px] text-quiet">{opt.desc}</div>
                      </div>
                      <span
                        className={`w-4 h-4 rounded-full bg-surface shrink-0 ${
                          selected
                            ? "border-[4.5px] border-brand"
                            : "border border-[var(--hkui-sys-color-neutral-border-normal)]"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* 에이전트 문맥 · 예약 */}
            {activeTab === "context" ? (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between pb-3 border-b border-surface">
                  <div>
                    <div className="text-[13px] font-medium text-normal">대화 문맥 초기화</div>
                    <div className="text-[12px] text-quiet">
                      이전 기록은 화면에 남기고 다음 질문부터 새 문맥으로 답해요.
                    </div>
                  </div>
                  <Button
                    variant="outlined"
                    size="s"
                    loading={resetContextMutation.isPending}
                    onClick={() => resetContextMutation.mutate()}
                  >
                    초기화
                  </Button>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[13px] font-medium text-normal">등록된 예약 작업</div>
                    <div className="text-[12px] text-quiet">
                      현재 {room.scheduleCount}건의 예약 작업이 있어요. 대화창 우측 패널에서 관리해요.
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* 하단 푸터 (Stitch C-4 1:1) */}
          <footer className="px-5 md:px-6 py-3.5 border-t border-surface bg-surface flex items-center justify-between gap-3 shrink-0">
            <div>
              {modalKind === "channel" && !room.isDefaultChannel ? (
                <Button
                  variant="plain"
                  color="danger"
                  size="m"
                  start={<Icon name="inbox" size={14} />}
                  onClick={handleArchiveChannel}
                  className="-ml-2"
                >
                  채널 보관
                </Button>
              ) : modalKind === "agent_dm" ? (
                <Button
                  type="button"
                  variant="plain"
                  color="danger"
                  size="m"
                  start={<Icon name="trash" size={14} />}
                  onClick={() => setDeleteConfirmOpen(true)}
                  className="-ml-2"
                >
                  대화 삭제
                </Button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outlined" size="m" onClick={onClose}>
                {modalKind === "dm" && activeTab === "profile" ? "닫기" : "취소"}
              </Button>
              <Button
                type="submit"
                color="brand"
                size="m"
                loading={saveMutation.isPending}
              >
                저장
              </Button>
            </div>
          </footer>
        </div>
      </form>
    </ResponsiveFormDialog>

    <DestructiveConfirmDialog
      open={deleteConfirmOpen}
      title="에이전트 대화를 완전히 삭제할까요?"
      summary={
        <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center gap-3">
          <BotAvatar
            shape={room.avatarShape}
            color={room.avatarColor}
            avatarStyle={room.avatarStyle}
            avatarUrl={room.avatarUrl}
            dominantColor={room.avatarDominantColor}
            size="s"
          />
          <div className="flex flex-col min-w-0">
            <span className="text-[14px] font-medium text-normal truncate">
              {room.title}
            </span>
            <span className="text-[12px] text-quiet truncate">
              1:1 에이전트 다이렉트 메시지
            </span>
          </div>
        </div>
      }
      description="삭제하면 이 에이전트와의 메시지, 첨부 파일, 방 공유 기억, 예약 작업이 모두 영구 삭제되며 되돌릴 수 없어요. 에이전트 자체는 유지되며 새 대화로 다시 시작할 수 있어요."
      confirmWord="삭제"
      confirmLabel="영구 삭제"
      busy={deleteRoomMutation.isPending}
      onConfirm={() => deleteRoomMutation.mutate()}
      onClose={() => setDeleteConfirmOpen(false)}
    />
    </>
  );
}

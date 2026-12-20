import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Avatar,
  Badge,
  Button,
  Divider,
  Field,
  SegmentedControl,
  Select,
  Spinner,
  Tabs,
  TabsList,
  TabsTab,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type {
  BotScheduleKind,
  ChatAttachmentView,
  ChatRoomDetailView,
  DirectoryBotSummary,
  DirectoryUserSummary,
} from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";
import { formatFileSize } from "@/shared/ui/rich-editor/editor-utils";

type InspectorTab = "members" | "files" | "schedules";

const CRON_PRESETS = [
  { label: "평일 오전 9시 (월~금)", value: "0 9 * * 1-5" },
  { label: "매일 오전 9시", value: "0 9 * * *" },
  { label: "매일 오후 6시", value: "0 18 * * *" },
  { label: "매주 월요일 오전 9시", value: "0 9 * * 1" },
  { label: "매시간 정각", value: "0 * * * *" },
];

interface RoomInspectorPaneProps {
  room: ChatRoomDetailView;
  currentUserId: string;
  directoryUsers: ReadonlyArray<DirectoryUserSummary>;
  directoryBots: ReadonlyArray<DirectoryBotSummary>;
  onClose: () => void;
  onPreviewImage: (att: ChatAttachmentView) => void;
}

export function RoomInspectorPane({
  room,
  currentUserId,
  directoryUsers,
  directoryBots,
  onClose,
  onPreviewImage,
}: RoomInspectorPaneProps) {
  const { avatarStyle } = useDenTheme();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<InspectorTab>("members");

  // 초대 상태
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteUserId, setInviteUserId] = useState("");
  const [inviteBotId, setInviteBotId] = useState("");

  // 일정 등록 상태
  const [schedFormOpen, setSchedFormOpen] = useState(false);
  const [schedTitle, setSchedTitle] = useState("");
  const [schedPrompt, setSchedPrompt] = useState("");
  const [schedKind, setSchedKind] = useState<BotScheduleKind>("cron");
  const [schedCron, setSchedCron] = useState("0 9 * * 1-5");
  const [schedRunAt, setSchedRunAt] = useState("");

  const roomBotMembers = room.members.filter((m) => m.memberType === "bot" && m.botId);
  const existingUserIds = new Set(room.members.map((m) => m.userId).filter(Boolean));
  const existingBotIds = new Set(room.members.map((m) => m.botId).filter(Boolean));

  const invitableUsers = directoryUsers.filter((u) => !existingUserIds.has(u.id));
  const invitableBots = directoryBots.filter((b) => !existingBotIds.has(b.id));

  const filesQuery = useQuery({
    queryKey: denQueryKeys.messagingAttachments(room.id),
    queryFn: () => denApi.messaging.listAttachments(room.id, 50),
    enabled: tab === "files",
  });

  const schedulesQuery = useQuery({
    queryKey: denQueryKeys.messagingSchedules(room.id),
    queryFn: () => denApi.messaging.listSchedules(room.id),
    enabled: tab === "schedules",
  });

  const addMembersMutation = useMutation({
    mutationFn: (payload: { userIds?: string[]; botIds?: string[] }) =>
      denApi.messaging.addMembers(room.id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRoom(room.id) });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
      setInviteUserId("");
      setInviteBotId("");
      setInviteOpen(false);
      toast.show({ title: "대화방에 초대했습니다.", color: "success" });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (memberId: string) => denApi.messaging.removeMember(room.id, memberId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRoom(room.id) });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
      toast.show({ title: "참여자를 정리했습니다.", color: "neutral" });
    },
  });

  const createScheduleMutation = useMutation({
    mutationFn: () =>
      denApi.messaging.createSchedule(room.id, {
        botId: roomBotMembers[0]?.botId ?? undefined,
        title: schedTitle.trim(),
        prompt: schedPrompt.trim(),
        scheduleKind: schedKind,
        cronExpr: schedKind === "cron" ? schedCron.trim() : null,
        runAt: schedKind === "once" && schedRunAt ? new Date(schedRunAt).toISOString() : null,
        timezone: "Asia/Seoul",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingSchedules(room.id) });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRoom(room.id) });
      setSchedTitle("");
      setSchedPrompt("");
      setSchedFormOpen(false);
      toast.show({ title: "봇 자율 일정을 등록했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "일정 등록 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const toggleScheduleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      denApi.messaging.updateSchedule(room.id, id, { enabled }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingSchedules(room.id) });
    },
  });

  const deleteScheduleMutation = useMutation({
    mutationFn: (id: string) => denApi.messaging.deleteSchedule(room.id, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingSchedules(room.id) });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRoom(room.id) });
      toast.show({ title: "예약 일정을 삭제했습니다.", color: "neutral" });
    },
  });

  const runScheduleNowMutation = useMutation({
    mutationFn: (id: string) => denApi.messaging.runScheduleNow(room.id, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingSchedules(room.id) });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingMessages(room.id) });
      toast.show({ title: "봇 일정 실행을 완료했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "실행 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const handleScheduleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!schedTitle.trim() || !schedPrompt.trim()) return;
    createScheduleMutation.mutate();
  };

  return (
    <aside className="den-msg-inspector" aria-label="대화방 정보 및 일정">
      <div className="den-msg-pane-head">
        <strong className="den-msg-inspector-title">대화방 정보</strong>
        <Button
          variant="plain"
          size="s"
          className="den-header-icon-btn"
          aria-label="정보 패널 닫기"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </Button>
      </div>

      <div className="den-msg-inspector-tabs">
        <Tabs
          label="정보 탭"
          variant="plain"
          size="s"
          value={tab}
          onValueChange={(v) => setTab(v as InspectorTab)}
        >
          <TabsList>
            <TabsTab value="members">참여자 ({room.members.length})</TabsTab>
            <TabsTab value="files">파일</TabsTab>
            <TabsTab value="schedules">일정 ({room.scheduleCount})</TabsTab>
          </TabsList>
        </Tabs>
      </div>

      <div className="den-msg-inspector-scroll">
        {tab === "members" ? (
          <div className="den-stack-m">
            {room.description ? <p className="den-muted" style={{ margin: 0 }}>{room.description}</p> : null}

            {room.kind === "bot_dm" ? (
              <div className="den-inspector-tip-box">
                <span className="den-muted">
                  이 봇의 지침·장착 스킬·장기 기억은 봇 설정에서 자유롭게 바꿀 수 있습니다.
                </span>
                <Button
                  variant="outlined"
                  size="xs"
                  start={<Icon name="wand" size={13} />}
                  render={<Link to="/account/bot" />}
                >
                  내 봇 설정 열기
                </Button>
              </div>
            ) : null}

            {room.kind === "group" ? (
              <div className="den-stack-xs">
                <Button
                  variant="outlined"
                  size="s"
                  start={<Icon name="plus" size={14} />}
                  onClick={() => setInviteOpen((v) => !v)}
                >
                  팀원 · 봇 초대
                </Button>

                {inviteOpen ? (
                  <div className="den-inspector-form-box">
                    {invitableUsers.length > 0 ? (
                      <div className="den-row" style={{ gap: "6px" }}>
                        <Select
                          variant="filled"
                          size="s"
                          value={inviteUserId}
                          onChange={(e) => setInviteUserId(e.target.value)}
                          aria-label="초대할 팀원"
                        >
                          <option value="">팀원 선택...</option>
                          {invitableUsers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.displayName}
                            </option>
                          ))}
                        </Select>
                        <Button
                          size="s"
                          variant="accent"
                          color="brand"
                          disabled={!inviteUserId}
                          loading={addMembersMutation.isPending}
                          onClick={() => addMembersMutation.mutate({ userIds: [inviteUserId] })}
                        >
                          초대
                        </Button>
                      </div>
                    ) : null}

                    {invitableBots.length > 0 ? (
                      <div className="den-row" style={{ gap: "6px" }}>
                        <Select
                          variant="filled"
                          size="s"
                          value={inviteBotId}
                          onChange={(e) => setInviteBotId(e.target.value)}
                          aria-label="초대할 봇"
                        >
                          <option value="">봇 선택...</option>
                          {invitableBots.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.scope === "org" ? "조직" : "개인"})
                            </option>
                          ))}
                        </Select>
                        <Button
                          size="s"
                          variant="accent"
                          color="brand"
                          disabled={!inviteBotId}
                          loading={addMembersMutation.isPending}
                          onClick={() => addMembersMutation.mutate({ botIds: [inviteBotId] })}
                        >
                          초대
                        </Button>
                      </div>
                    ) : null}

                    {invitableUsers.length === 0 && invitableBots.length === 0 ? (
                      <span className="den-muted">초대 가능한 팀원이나 봇이 모두 참여 중입니다.</span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="den-stack-xs">
              {room.members.map((m) => (
                <div key={m.id} className="den-inspector-member-row">
                  {m.memberType === "bot" ? (
                    <BotAvatar
                      shape={m.avatarShape ?? "cat"}
                      color={m.avatarColor ?? "emerald"}
                      avatarUrl={m.avatarUrl}
                      size="xs"
                    />
                  ) : (
                    <Avatar
                      src={avatarPresetDataUri({
                        style: avatarStyle,
                        seed: m.email ?? m.userId ?? m.displayName,
                      })}
                      name={m.displayName}
                      size="xs"
                      color="brand"
                    />
                  )}
                  <div className="den-inspector-member-meta">
                    <span className="den-inspector-member-name">
                      {m.displayName}
                      {m.userId === currentUserId ? " (나)" : ""}
                    </span>
                    <span className="den-inspector-member-sub">
                      {m.memberType === "bot"
                        ? m.botScope === "org"
                          ? "조직 봇 · @멘션 응답"
                          : "개인 봇"
                        : m.role === "owner"
                          ? "방장"
                          : "참여자"}
                    </span>
                  </div>
                  {room.kind === "group" &&
                  (m.userId === currentUserId ||
                    room.members.some(
                      (me) => me.userId === currentUserId && me.role === "owner",
                    )) ? (
                    <Button
                      variant="plain"
                      size="xs"
                      aria-label={`${m.displayName} 제외`}
                      onClick={() => removeMemberMutation.mutate(m.id)}
                    >
                      <Icon name="close" size={13} />
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {tab === "files" ? (
          filesQuery.isLoading ? (
            <div className="den-inbox-center-state">
              <Spinner size="s" label="첨부 파일 불러오는 중" />
            </div>
          ) : (filesQuery.data ?? []).length === 0 ? (
            <p className="den-muted" style={{ textAlign: "center", padding: "24px 8px" }}>
              이 대화방에 공유된 파일이 아직 없습니다.
            </p>
          ) : (
            <div className="den-stack-xs">
              {(filesQuery.data ?? []).map((file) => (
                <div key={file.id} className="den-inspector-file-row">
                  {file.isImage ? (
                    <button
                      type="button"
                      className="den-inspector-file-thumb"
                      onClick={() => onPreviewImage(file)}
                    >
                      <img src={file.url} alt={file.fileName} />
                    </button>
                  ) : (
                    <span className="den-inspector-file-icon" aria-hidden="true">
                      <Icon name="file-text" size={16} />
                    </span>
                  )}
                  <div className="den-inspector-member-meta">
                    <a
                      href={file.url}
                      download={file.fileName}
                      className="den-inspector-member-name"
                    >
                      {file.fileName}
                    </a>
                    <span className="den-inspector-member-sub">
                      {formatFileSize(file.sizeBytes)} · {formatRelativeDate(file.createdAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : null}

        {tab === "schedules" ? (
          <div className="den-stack-m">
            {roomBotMembers.length === 0 ? (
              <p className="den-muted" style={{ margin: 0 }}>
                자율 일정을 예약하려면 먼저 이 대화방에 봇을 초대해 주세요.
              </p>
            ) : (
              <>
                <Button
                  variant="outlined"
                  size="s"
                  start={<Icon name="clock" size={14} />}
                  onClick={() => setSchedFormOpen((v) => !v)}
                >
                  {schedFormOpen ? "일정 입력 닫기" : "새 자율 일정 등록"}
                </Button>

                {schedFormOpen ? (
                  <form className="den-inspector-form-box den-stack-s" onSubmit={handleScheduleSubmit}>
                    <Field label="일정 제목" required>
                      <TextField
                        variant="filled"
                        size="s"
                        placeholder="예: 평일 아침 온톨로지 브리핑"
                        value={schedTitle}
                        onChange={(e) => setSchedTitle(e.target.value)}
                      />
                    </Field>

                    <SegmentedControl
                      label="반복 방식"
                      size="s"
                      fit="equal"
                      value={schedKind}
                      onValueChange={(v) => setSchedKind(v as BotScheduleKind)}
                      options={[
                        { value: "cron", label: "반복 (Cron)" },
                        { value: "once", label: "1회 예약" },
                      ]}
                    />

                    {schedKind === "cron" ? (
                      <div className="den-stack-xs">
                        <Select
                          variant="filled"
                          size="s"
                          aria-label="자주 쓰는 반복 주기"
                          value={
                            CRON_PRESETS.some((p) => p.value === schedCron) ? schedCron : "__custom"
                          }
                          onChange={(e) => {
                            if (e.target.value !== "__custom") {
                              setSchedCron(e.target.value);
                            }
                          }}
                        >
                          {CRON_PRESETS.map((p) => (
                            <option key={p.value} value={p.value}>
                              {p.label}
                            </option>
                          ))}
                          <option value="__custom">직접 입력</option>
                        </Select>
                        <TextField
                          variant="filled"
                          size="s"
                          aria-label="5필드 Cron 표현식"
                          placeholder="0 9 * * 1-5"
                          value={schedCron}
                          onChange={(e) => setSchedCron(e.target.value)}
                        />
                      </div>
                    ) : (
                      <Field label="실행 시각 (Asia/Seoul)" required>
                        <input
                          type="datetime-local"
                          className="den-native-datetime"
                          value={schedRunAt}
                          onChange={(e) => setSchedRunAt(e.target.value)}
                        />
                      </Field>
                    )}

                    <Field label="봇에게 맡길 작업" required>
                      <Textarea
                        variant="filled"
                        rows={3}
                        placeholder="예: 검토 대기 중인 온톨로지 항목을 요약해서 보고해 줘"
                        value={schedPrompt}
                        onChange={(e) => setSchedPrompt(e.target.value)}
                      />
                    </Field>

                    <Button
                      type="submit"
                      color="brand"
                      variant="accent"
                      size="s"
                      loading={createScheduleMutation.isPending}
                      disabled={!schedTitle.trim() || !schedPrompt.trim()}
                    >
                      일정 저장
                    </Button>
                  </form>
                ) : null}
              </>
            )}

            <Divider decorative />

            {schedulesQuery.isLoading ? (
              <div className="den-inbox-center-state">
                <Spinner size="s" label="일정 불러오는 중" />
              </div>
            ) : (schedulesQuery.data ?? []).length === 0 ? (
              <p className="den-muted" style={{ textAlign: "center", padding: "12px 4px", margin: 0 }}>
                등록된 자율 일정이 없습니다. 채팅에서 봇에게 "매일 오전 9시에 알려 줘"라고 말해도
                자동으로 등록됩니다.
              </p>
            ) : (
              <div className="den-stack-s">
                {(schedulesQuery.data ?? []).map((sched) => (
                  <div key={sched.id} className="den-schedule-card" data-disabled={!sched.enabled ? "" : undefined}>
                    <div className="den-schedule-head">
                      <strong className="den-schedule-title">{sched.title}</strong>
                      <Badge
                        size="xs"
                        variant={sched.enabled ? "filled" : "outlined"}
                        color={sched.enabled ? "brand" : "neutral"}
                      >
                        {sched.enabled ? "활성" : "중지"}
                      </Badge>
                    </div>
                    <div className="den-schedule-meta">
                      <span className="den-mono">
                        {sched.scheduleKind === "cron"
                          ? sched.cronExpr
                          : sched.runAt
                            ? formatFullDateTime(sched.runAt)
                            : "1회"}
                      </span>
                      {sched.nextRunAt ? (
                        <span>다음 실행: {formatFullDateTime(sched.nextRunAt)}</span>
                      ) : null}
                    </div>
                    <p className="den-schedule-prompt">{sched.prompt}</p>
                    <div className="den-schedule-actions">
                      <Button
                        variant="outlined"
                        size="xs"
                        start={<Icon name="play" size={12} />}
                        loading={
                          runScheduleNowMutation.isPending &&
                          runScheduleNowMutation.variables === sched.id
                        }
                        onClick={() => runScheduleNowMutation.mutate(sched.id)}
                      >
                        지금 실행
                      </Button>
                      <Button
                        variant="plain"
                        size="xs"
                        onClick={() =>
                          toggleScheduleMutation.mutate({
                            id: sched.id,
                            enabled: !sched.enabled,
                          })
                        }
                      >
                        {sched.enabled ? "일시중지" : "다시 켜기"}
                      </Button>
                      <Button
                        variant="plain"
                        size="xs"
                        color="danger"
                        aria-label="일정 삭제"
                        onClick={() => deleteScheduleMutation.mutate(sched.id)}
                      >
                        <Icon name="trash" size={13} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

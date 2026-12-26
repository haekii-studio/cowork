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
import { useCoworkTheme } from "@/app/providers/theme-store";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type {
  AssistantMemoryCategory,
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

type InspectorTab = "members" | "files" | "schedules" | "memories";

const ROOM_MEMORY_CATEGORY_LABELS: Record<AssistantMemoryCategory, string> = {
  fact: "결정 · 사실",
  project: "프로젝트",
  workflow: "업무 규칙",
  preference: "협업 방식",
};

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
  const { crew } = useCoworkTheme();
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

  // 방 공유 기억 상태 (그룹 채팅방 전용 · 개인 기억과 격리)
  const [memFormOpen, setMemFormOpen] = useState(false);
  const [memCategory, setMemCategory] = useState<AssistantMemoryCategory>("fact");
  const [memContent, setMemContent] = useState("");
  const [memImportance, setMemImportance] = useState(3);

  const roomBotMembers = room.members.filter((m) => m.memberType === "bot" && m.botId);
  const existingUserIds = new Set(room.members.map((m) => m.userId).filter(Boolean));
  const existingBotIds = new Set(room.members.map((m) => m.botId).filter(Boolean));

  const invitableUsers = directoryUsers.filter((u) => !existingUserIds.has(u.id));
  const invitableBots = directoryBots.filter((b) => !existingBotIds.has(b.id));

  const filesQuery = useQuery({
    queryKey: coworkQueryKeys.messagingAttachments(room.id),
    queryFn: () => coworkApi.messaging.listAttachments(room.id, 50),
    enabled: tab === "files",
  });

  const schedulesQuery = useQuery({
    queryKey: coworkQueryKeys.messagingSchedules(room.id),
    queryFn: () => coworkApi.messaging.listSchedules(room.id),
    enabled: tab === "schedules",
  });

  const roomMemoriesQuery = useQuery({
    queryKey: coworkQueryKeys.messagingRoomMemories(room.id),
    queryFn: () => coworkApi.messaging.listRoomMemories(room.id),
    enabled: room.kind === "group" && tab === "memories",
  });

  const createRoomMemoryMutation = useMutation({
    mutationFn: () =>
      coworkApi.messaging.createRoomMemory(room.id, {
        category: memCategory,
        content: memContent.trim(),
        importance: memImportance,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoomMemories(room.id) });
      setMemContent("");
      setMemImportance(3);
      setMemFormOpen(false);
      toast.show({ title: "방 공유 기억을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "공유 기억 저장 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const deleteRoomMemoryMutation = useMutation({
    mutationFn: (memoryId: string) => coworkApi.messaging.deleteRoomMemory(room.id, memoryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoomMemories(room.id) });
      toast.show({ title: "방 공유 기억을 삭제했어요.", color: "neutral" });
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
      setInviteOpen(false);
      toast.show({ title: "대화방에 초대했습니다.", color: "success" });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (memberId: string) => coworkApi.messaging.removeMember(room.id, memberId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
      toast.show({ title: "참여자를 정리했습니다.", color: "neutral" });
    },
  });

  const createScheduleMutation = useMutation({
    mutationFn: () =>
      coworkApi.messaging.createSchedule(room.id, {
        botId: roomBotMembers[0]?.botId ?? undefined,
        title: schedTitle.trim(),
        prompt: schedPrompt.trim(),
        scheduleKind: schedKind,
        cronExpr: schedKind === "cron" ? schedCron.trim() : null,
        runAt: schedKind === "once" && schedRunAt ? new Date(schedRunAt).toISOString() : null,
        timezone: "Asia/Seoul",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingSchedules(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) });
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
      coworkApi.messaging.updateSchedule(room.id, id, { enabled }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingSchedules(room.id) });
    },
  });

  const deleteScheduleMutation = useMutation({
    mutationFn: (id: string) => coworkApi.messaging.deleteSchedule(room.id, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingSchedules(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) });
      toast.show({ title: "예약 일정을 삭제했습니다.", color: "neutral" });
    },
  });

  const runScheduleNowMutation = useMutation({
    mutationFn: (id: string) => coworkApi.messaging.runScheduleNow(room.id, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingSchedules(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingMessages(room.id) });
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
    <aside className="cowork-msg-inspector" aria-label="대화방 정보 및 일정">
      <div className="cowork-msg-pane-head">
        <strong className="cowork-msg-inspector-title">대화방 정보</strong>
        <Button
          variant="plain"
          size="s"
          className="cowork-header-icon-btn"
          aria-label="정보 패널 닫기"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </Button>
      </div>

      <div className="cowork-msg-inspector-tabs">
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
            {room.kind === "group" ? <TabsTab value="memories">공유 기억</TabsTab> : null}
          </TabsList>
        </Tabs>
      </div>

      <div className="cowork-msg-inspector-scroll">
        {tab === "members" ? (
          <div className="cowork-stack-m">
            {room.description ? <p className="cowork-muted" style={{ margin: 0 }}>{room.description}</p> : null}

            {room.kind === "bot_dm" ? (
              <div className="cowork-inspector-tip-box">
                <span className="cowork-muted">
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
              <div className="cowork-stack-xs">
                <Button
                  variant="outlined"
                  size="s"
                  start={<Icon name="plus" size={14} />}
                  onClick={() => setInviteOpen((v) => !v)}
                >
                  팀원 · 봇 초대
                </Button>

                {inviteOpen ? (
                  <div className="cowork-inspector-form-box">
                    {invitableUsers.length > 0 ? (
                      <div className="cowork-row" style={{ gap: "6px" }}>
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
                      <div className="cowork-row" style={{ gap: "6px" }}>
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
                      <span className="cowork-muted">초대 가능한 팀원이나 봇이 모두 참여 중입니다.</span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="cowork-stack-xs">
              {room.members.map((m) => (
                <div key={m.id} className="cowork-inspector-member-row">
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
                        crew,
                        seed: m.email ?? m.userId ?? m.displayName,
                      })}
                      name={m.displayName}
                      size="xs"
                      color="brand"
                    />
                  )}
                  <div className="cowork-inspector-member-meta">
                    <span className="cowork-inspector-member-name">
                      {m.displayName}
                      {m.userId === currentUserId ? " (나)" : ""}
                    </span>
                    <span className="cowork-inspector-member-sub">
                      {m.memberType === "bot"
                        ? m.botHandle
                          ? `${m.botHandle} · ${m.botScope === "org" ? "조직 에이전트" : "개인 에이전트"}`
                          : m.botScope === "org"
                            ? "조직 에이전트 · @멘션 응답"
                            : "개인 에이전트"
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
            <div className="cowork-inbox-center-state">
              <Spinner size="s" label="첨부 파일 불러오는 중" />
            </div>
          ) : (filesQuery.data ?? []).length === 0 ? (
            <p className="cowork-muted" style={{ textAlign: "center", padding: "24px 8px" }}>
              이 대화방에 공유된 파일이 아직 없습니다.
            </p>
          ) : (
            <div className="cowork-stack-xs">
              {(filesQuery.data ?? []).map((file) => (
                <div key={file.id} className="cowork-inspector-file-row">
                  {file.isImage ? (
                    <button
                      type="button"
                      className="cowork-inspector-file-thumb"
                      onClick={() => onPreviewImage(file)}
                    >
                      <img src={file.url} alt={file.fileName} />
                    </button>
                  ) : (
                    <span className="cowork-inspector-file-icon" aria-hidden="true">
                      <Icon name="file-text" size={16} />
                    </span>
                  )}
                  <div className="cowork-inspector-member-meta">
                    <a
                      href={file.url}
                      download={file.fileName}
                      className="cowork-inspector-member-name"
                    >
                      {file.fileName}
                    </a>
                    <span className="cowork-inspector-member-sub">
                      {formatFileSize(file.sizeBytes)} · {formatRelativeDate(file.createdAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : null}

        {tab === "schedules" ? (
          <div className="cowork-stack-m">
            {roomBotMembers.length === 0 ? (
              <p className="cowork-muted" style={{ margin: 0 }}>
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
                  <form className="cowork-inspector-form-box cowork-stack-s" onSubmit={handleScheduleSubmit}>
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
                      <div className="cowork-stack-xs">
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
                          className="cowork-native-datetime"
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
              <div className="cowork-inbox-center-state">
                <Spinner size="s" label="일정 불러오는 중" />
              </div>
            ) : (schedulesQuery.data ?? []).length === 0 ? (
              <p className="cowork-muted" style={{ textAlign: "center", padding: "12px 4px", margin: 0 }}>
                등록된 자율 일정이 없습니다. 채팅에서 봇에게 "매일 오전 9시에 알려 줘"라고 말해도
                자동으로 등록됩니다.
              </p>
            ) : (
              <div className="cowork-stack-s">
                {(schedulesQuery.data ?? []).map((sched) => (
                  <div key={sched.id} className="cowork-schedule-card" data-disabled={!sched.enabled ? "" : undefined}>
                    <div className="cowork-schedule-head">
                      <strong className="cowork-schedule-title">{sched.title}</strong>
                      <Badge
                        size="xs"
                        variant={sched.enabled ? "filled" : "outlined"}
                        color={sched.enabled ? "brand" : "neutral"}
                      >
                        {sched.enabled ? "활성" : "중지"}
                      </Badge>
                    </div>
                    <div className="cowork-schedule-meta">
                      <span className="cowork-mono">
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
                    <p className="cowork-schedule-prompt">{sched.prompt}</p>
                    <div className="cowork-schedule-actions">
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

        {room.kind === "group" && tab === "memories" ? (
          <div className="cowork-stack-m">
            <div className="cowork-inspector-tip-box">
              <span className="cowork-muted">
                이 기억은 현재 그룹 대화방의 에이전트만 참고하며, 각 팀원의 개인 에이전트 기억과는 완전히 격리돼요.
              </span>
            </div>

            <Button
              variant="outlined"
              size="s"
              start={<Icon name="plus" size={14} />}
              onClick={() => setMemFormOpen((v) => !v)}
            >
              {memFormOpen ? "입력 닫기" : "방 공유 기억 추가"}
            </Button>

            {memFormOpen ? (
              <form
                className="cowork-inspector-form-box cowork-stack-s"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!memContent.trim()) return;
                  createRoomMemoryMutation.mutate();
                }}
              >
                <Field label="분류">
                  <Select
                    variant="filled"
                    size="s"
                    value={memCategory}
                    onChange={(e) => setMemCategory(e.target.value as AssistantMemoryCategory)}
                    aria-label="공유 기억 분류"
                  >
                    <option value="fact">결정 · 사실</option>
                    <option value="project">프로젝트</option>
                    <option value="workflow">업무 규칙</option>
                    <option value="preference">협업 방식</option>
                  </Select>
                </Field>
                <Field label="중요도">
                  <Select
                    variant="filled"
                    size="s"
                    value={String(memImportance)}
                    onChange={(e) => setMemImportance(Number(e.target.value))}
                    aria-label="공유 기억 중요도"
                  >
                    <option value="5">5 (최우선)</option>
                    <option value="4">4 (높음)</option>
                    <option value="3">3 (보통)</option>
                    <option value="2">2 (낮음)</option>
                    <option value="1">1 (참고)</option>
                  </Select>
                </Field>
                <Field label="기억 내용" required>
                  <Textarea
                    variant="filled"
                    rows={3}
                    placeholder="예: 이 채널의 배포 공지는 매주 목요일 오후 4시에 정리해요."
                    value={memContent}
                    onChange={(e) => setMemContent(e.target.value)}
                  />
                </Field>
                <Button
                  type="submit"
                  color="brand"
                  variant="accent"
                  size="s"
                  loading={createRoomMemoryMutation.isPending}
                  disabled={!memContent.trim()}
                >
                  저장하기
                </Button>
              </form>
            ) : null}

            <Divider decorative />

            {roomMemoriesQuery.isLoading ? (
              <div className="cowork-inbox-center-state">
                <Spinner size="s" label="공유 기억 불러오는 중" />
              </div>
            ) : (roomMemoriesQuery.data ?? []).length === 0 ? (
              <p className="cowork-muted" style={{ textAlign: "center", padding: "12px 4px", margin: 0 }}>
                아직 저장된 방 공유 기억이 없어요. 위 버튼으로 추가하거나 채팅에서 &ldquo;/기억&rdquo; 명령으로 에이전트에게 저장을 요청해 보세요.
              </p>
            ) : (
              <div className="cowork-stack-s">
                {(roomMemoriesQuery.data ?? []).map((mem) => (
                  <div key={mem.id} className="cowork-schedule-card">
                    <div className="cowork-schedule-head">
                      <Badge size="xs" variant="outlined" color="neutral">
                        {ROOM_MEMORY_CATEGORY_LABELS[mem.category]}
                      </Badge>
                      <span className="cowork-muted" style={{ fontSize: "11px" }}>
                        중요도 {mem.importance}
                      </span>
                    </div>
                    <p className="cowork-schedule-prompt">{mem.content}</p>
                    <div className="cowork-schedule-actions">
                      <span className="cowork-muted" style={{ fontSize: "11px", marginRight: "auto" }}>
                        {formatRelativeDate(mem.updatedAt)}
                      </span>
                      <Button
                        variant="plain"
                        size="xs"
                        color="danger"
                        aria-label="공유 기억 삭제"
                        loading={
                          deleteRoomMemoryMutation.isPending &&
                          deleteRoomMemoryMutation.variables === mem.id
                        }
                        onClick={() => deleteRoomMemoryMutation.mutate(mem.id)}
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

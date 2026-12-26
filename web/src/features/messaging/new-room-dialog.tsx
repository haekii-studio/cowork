import { useMemo, useState, type FormEvent } from "react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import type {
  ChatRoomKind,
  DirectoryBotSummary,
  DirectoryUserSummary,
} from "@/shared/api/types";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";

interface NewRoomDialogProps {
  open: boolean;
  initialMode?: "channel" | "group" | "dm";
  currentUserId: string;
  users: ReadonlyArray<DirectoryUserSummary>;
  bots: ReadonlyArray<DirectoryBotSummary>;
  busy?: boolean;
  onClose: () => void;
  onCreate: (payload: {
    kind: ChatRoomKind;
    targetUserId?: string;
    targetBotId?: string;
    name?: string;
    description?: string;
    memberUserIds?: string[];
    memberBotIds?: string[];
  }) => void;
}

type ModalMode = "dm" | "agent_dm" | "channel" | "group";

export function NewRoomDialog({
  open,
  initialMode = "dm",
  currentUserId,
  users,
  bots,
  busy = false,
  onClose,
  onCreate,
}: NewRoomDialogProps) {
  return (
    <NewRoomDialogInner
      key={open ? `open-${initialMode}` : "closed"}
      open={open}
      initialMode={initialMode}
      currentUserId={currentUserId}
      users={users}
      bots={bots}
      busy={busy}
      onClose={onClose}
      onCreate={onCreate}
    />
  );
}

function NewRoomDialogInner({
  open,
  initialMode = "dm",
  currentUserId,
  users,
  bots,
  busy = false,
  onClose,
  onCreate,
}: NewRoomDialogProps) {
  const { crew } = useDenTheme();
  const [mode, setMode] = useState<ModalMode>(initialMode);
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isPrivateChannel, setIsPrivateChannel] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [selectedBotIds, setSelectedBotIds] = useState<string[]>([]);

  const otherUsers = useMemo(
    () => users.filter((u) => u.id !== currentUserId),
    [users, currentUserId],
  );

  const q = search.trim().toLowerCase();
  const filteredUsers = useMemo(
    () =>
      q
        ? otherUsers.filter(
            (u) =>
              u.displayName.toLowerCase().includes(q) ||
              u.email.toLowerCase().includes(q),
          )
        : otherUsers,
    [otherUsers, q],
  );

  const filteredBots = useMemo(
    () =>
      q
        ? bots.filter(
            (b) =>
              b.name.toLowerCase().includes(q) ||
              b.description.toLowerCase().includes(q),
          )
        : bots,
    [bots, q],
  );

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleGroupSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const roomType =
      mode === "channel"
        ? isPrivateChannel
          ? "channel_private"
          : "channel_public"
        : "group";
    // 새로 만든 방 ID를 알기 전이므로 생성 성공 시 콜백이 처리하도록 임시 힌트를 description에 섞지 않고
    // 기본값으로 저장하거나 onCreate 직후 목록에서 구분할 수 있게 합니다.
    try {
      window.sessionStorage.setItem("coop:last-created-room-type", roomType);
    } catch {
      // 무시
    }
    onCreate({
      kind: "group",
      name: trimmed,
      description: description.trim() || undefined,
      memberUserIds: selectedUserIds,
      memberBotIds: selectedBotIds,
    });
  };

  const modes: Array<{ id: ModalMode; label: string }> = [
    { id: "dm", label: "멤버 DM" },
    { id: "agent_dm", label: "에이전트" },
    { id: "channel", label: "채널" },
    { id: "group", label: "그룹" },
  ];

  const isFormMode = mode === "channel" || mode === "group";

  return (
    <ResponsiveFormDialog
      id="coop-new-room-dialog"
      open={open}
      label={mode === "channel" ? "새 채널 만들기" : mode === "group" ? "새 그룹 대화" : "새 대화 시작"}
      size="m"
      onClose={onClose}
    >
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-normal m-0">
            {mode === "channel"
              ? "새 채널 만들기"
              : mode === "group"
                ? "새 그룹 대화"
                : "새 대화 시작"}
          </h2>
          <button
            type="button"
            className="w-7 h-7 rounded-[6px] bg-surface-lowered hover:bg-neutral-quiet text-quiet inline-flex items-center justify-center"
            aria-label="닫기"
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        <div className="inline-flex items-center p-[3px] rounded-[9px] bg-surface-lowered gap-0.5 w-full">
          {modes.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                className={`flex-1 h-7 rounded-[6px] text-[12px] font-medium transition-colors ${
                  active
                    ? "bg-surface text-normal border border-surface/80"
                    : "text-quiet hover:text-normal"
                }`}
                onClick={() => setMode(m.id)}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {mode === "dm" ? (
          <div className="flex flex-col gap-3">
            <div className="relative">
              <Icon
                name="search"
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-quiet"
              />
              <input
                type="search"
                className="coop-input pl-9"
                placeholder="멤버 이름 또는 이메일 검색"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-col max-h-[300px] overflow-y-auto divide-y divide-surface/60">
              {filteredUsers.length === 0 ? (
                <div className="py-8 text-center text-[13px] text-quiet">
                  대화할 수 있는 다른 멤버가 아직 없어요.
                </div>
              ) : (
                filteredUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    disabled={busy}
                    className="py-2.5 px-2 -mx-2 rounded-[8px] hover:bg-surface-raised flex items-center gap-3 text-left transition-colors"
                    onClick={() => onCreate({ kind: "dm", targetUserId: u.id })}
                  >
                    <img
                      src={avatarPresetDataUri({ crew, seed: u.id })}
                      alt=""
                      className="w-8 h-8 rounded-full bg-surface-lowered shrink-0"
                    />
                    <span className="flex flex-col min-w-0 flex-1">
                      <span className="text-[13.5px] font-medium text-normal truncate">
                        {u.displayName}
                      </span>
                      <span className="text-[12px] text-quiet truncate">
                        {u.email}
                      </span>
                    </span>
                    <Icon name="chevron-right" size={14} className="text-quiet/75" />
                  </button>
                ))
              )}
            </div>
          </div>
        ) : null}

        {mode === "agent_dm" ? (
          <div className="flex flex-col gap-3">
            <div className="relative">
              <Icon
                name="search"
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-quiet"
              />
              <input
                type="search"
                className="coop-input pl-9"
                placeholder="에이전트 이름 검색"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-col max-h-[300px] overflow-y-auto divide-y divide-surface/60">
              {filteredBots.length === 0 ? (
                <div className="py-8 text-center text-[13px] text-quiet">
                  표시할 에이전트가 없어요.
                </div>
              ) : (
                filteredBots.map((bot) => (
                  <button
                    key={bot.id}
                    type="button"
                    disabled={busy}
                    className="py-2.5 px-2 -mx-2 rounded-[8px] hover:bg-surface-raised flex items-center gap-3 text-left transition-colors"
                    onClick={() => onCreate({ kind: "bot_dm", targetBotId: bot.id })}
                  >
                    <span className="w-8 h-8 rounded-[8px] bg-surface-lowered border border-surface/80 inline-flex items-center justify-center shrink-0">
                      <BotAvatar
                        shape={bot.avatarShape}
                        color={bot.avatarColor}
                        avatarUrl={bot.avatarUrl}
                        size="xs"
                      />
                    </span>
                    <span className="flex flex-col min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-medium text-normal truncate">
                          {bot.name}
                        </span>
                        <span className="coop-ai-tag" aria-label="에이전트">
                          AI
                        </span>
                      </span>
                      {bot.description ? (
                        <span className="text-[12px] text-quiet truncate">
                          {bot.description}
                        </span>
                      ) : null}
                    </span>
                    <Icon name="chevron-right" size={14} className="text-quiet/75" />
                  </button>
                ))
              )}
            </div>
          </div>
        ) : null}

        {isFormMode ? (
          <form className="flex flex-col gap-4" onSubmit={handleGroupSubmit}>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="coop-new-room-name" className="text-[12.5px] font-medium text-normal">
                {mode === "channel" ? "채널 이름" : "그룹 이름"}
              </label>
              <input
                id="coop-new-room-name"
                type="text"
                className="coop-input"
                placeholder={mode === "channel" ? "예: 제품-런칭" : "예: v2.4 배포 TF"}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="coop-new-room-desc" className="text-[12.5px] font-medium text-normal">
                설명 (선택)
              </label>
              <input
                id="coop-new-room-desc"
                type="text"
                className="coop-input"
                placeholder="주로 나누는 주제를 짧게 적어 주세요."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {mode === "channel" ? (
              <div className="flex items-center justify-between py-2 px-3 rounded-[8px] bg-surface-raised border border-surface/80">
                <div className="flex flex-col">
                  <span className="text-[13px] font-medium text-normal">비공개 채널</span>
                  <span className="text-[11.5px] text-quiet">
                    초대받은 멤버와 에이전트만 참여할 수 있어요.
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isPrivateChannel}
                  className="coop-toggle"
                  onClick={() => setIsPrivateChannel((v) => !v)}
                >
                  <span className="coop-toggle-thumb" />
                </button>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-quiet">
                함께 참여할 멤버 ({selectedUserIds.length})
              </span>
              <div className="max-h-[120px] overflow-y-auto flex flex-col gap-1">
                {otherUsers.length === 0 ? (
                  <span className="text-[12px] text-quiet py-2">
                    초대할 수 있는 다른 멤버가 아직 없어요.
                  </span>
                ) : (
                  otherUsers.map((u) => {
                    const checked = selectedUserIds.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className="flex items-center gap-2.5 px-2 py-1.5 rounded-[7px] hover:bg-surface-raised cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleId(selectedUserIds, u.id, setSelectedUserIds)
                          }
                          className="rounded-[4px] border-neutral-normal text-normal focus:ring-brand"
                        />
                        <img
                          src={avatarPresetDataUri({ crew, seed: u.id })}
                          alt=""
                          className="w-6 h-6 rounded-full bg-surface-lowered"
                        />
                        <span className="text-[13px] text-normal">{u.displayName}</span>
                        <span className="text-[11.5px] text-quiet ml-auto truncate">
                          {u.email}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            {bots.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-quiet">
                  함께 참여할 에이전트 ({selectedBotIds.length})
                </span>
                <div className="max-h-[110px] overflow-y-auto flex flex-col gap-1">
                  {bots.map((bot) => {
                    const checked = selectedBotIds.includes(bot.id);
                    return (
                      <label
                        key={bot.id}
                        className="flex items-center gap-2.5 px-2 py-1.5 rounded-[7px] hover:bg-surface-raised cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleId(selectedBotIds, bot.id, setSelectedBotIds)
                          }
                          className="rounded-[4px] border-neutral-normal text-normal focus:ring-brand"
                        />
                        <span className="w-6 h-6 rounded-[6px] bg-surface-lowered inline-flex items-center justify-center">
                          <BotAvatar
                            shape={bot.avatarShape}
                            color={bot.avatarColor}
                            avatarUrl={bot.avatarUrl}
                            size="xs"
                            className="!w-5 !h-5"
                          />
                        </span>
                        <span className="text-[13px] text-normal">{bot.name}</span>
                        <span className="coop-ai-tag ml-auto" aria-label="에이전트">
                          AI
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-surface">
              <button
                type="button"
                className="coop-btn-secondary"
                onClick={onClose}
              >
                취소
              </button>
              <button
                type="submit"
                disabled={!name.trim() || busy}
                className="h-9 px-4 rounded-[8px] bg-brand hover:opacity-90 text-brand-on-loud text-[13px] font-medium disabled:opacity-50"
              >
                {busy
                  ? "만드는 중..."
                  : mode === "channel"
                    ? "채널 만들기"
                    : "그룹 만들기"}
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </ResponsiveFormDialog>
  );
}

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Avatar,
  Badge,
  Button,
  Checkbox,
  Field,
  ModalDialog,
  SegmentedControl,
  TextField,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import type {
  ChatRoomKind,
  DirectoryBotSummary,
  DirectoryUserSummary,
} from "@/shared/api/types";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";

interface NewRoomDialogProps {
  open: boolean;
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

export function NewRoomDialog({
  open,
  currentUserId,
  users,
  bots,
  busy = false,
  onClose,
  onCreate,
}: NewRoomDialogProps) {
  const { avatarStyle } = useDenTheme();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<ChatRoomKind>("dm");

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);
  const [search, setSearch] = useState("");
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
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
              u.displayName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
          )
        : otherUsers,
    [otherUsers, q],
  );

  const filteredBots = useMemo(
    () =>
      q
        ? bots.filter(
            (b) =>
              b.name.toLowerCase().includes(q) || b.description.toLowerCase().includes(q),
          )
        : bots,
    [bots, q],
  );

  const resetAndClose = () => {
    setSearch("");
    setGroupName("");
    setGroupDesc("");
    setSelectedUserIds([]);
    setSelectedBotIds([]);
    onClose();
  };

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleGroupSubmit = (e: FormEvent) => {
    e.preventDefault();
    const name = groupName.trim();
    if (!name) return;
    onCreate({
      kind: "group",
      name,
      description: groupDesc.trim() || undefined,
      memberUserIds: selectedUserIds,
      memberBotIds: selectedBotIds,
    });
    resetAndClose();
  };

  return (
    <ModalDialog
      id="den-new-room-dialog"
      ref={dialogRef}
      label="새 대화 시작"
      size="m"
      onClose={resetAndClose}
    >
      <div className="den-dialog-content">
        <div className="den-row-between">
          <h2 className="den-dialog-title">새 대화 시작</h2>
          <Button
            type="button"
            variant="plain"
            size="xs"
            aria-label="닫기"
            onClick={resetAndClose}
          >
            <Icon name="close" size={16} />
          </Button>
        </div>

        <SegmentedControl
          label="대화 유형"
          size="s"
          fit="equal"
          value={mode}
          onValueChange={(v) => setMode(v as ChatRoomKind)}
          options={[
            { value: "dm", label: "팀원 DM" },
            { value: "group", label: "그룹 대화" },
            { value: "bot_dm", label: "봇과 대화" },
          ]}
        />

        {mode === "dm" ? (
          <div className="den-stack-s">
            <TextField
              variant="filled"
              size="s"
              placeholder="팀원 이름 또는 이메일 검색..."
              start={<Icon name="search" size={14} />}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="den-picker-list">
              {filteredUsers.length === 0 ? (
                <div className="den-muted" style={{ padding: "24px 8px", textAlign: "center" }}>
                  초대 가능한 다른 팀원이 아직 없습니다.
                </div>
              ) : (
                filteredUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    className="den-picker-row"
                    disabled={busy}
                    onClick={() => {
                      onCreate({ kind: "dm", targetUserId: u.id });
                      resetAndClose();
                    }}
                  >
                    <Avatar
                      src={avatarPresetDataUri({ style: avatarStyle, seed: u.id })}
                      name={u.displayName}
                      size="s"
                      color="brand"
                    />
                    <span className="den-picker-meta">
                      <span className="den-picker-title">{u.displayName}</span>
                      <span className="den-picker-sub den-mono">{u.email}</span>
                    </span>
                    <Icon name="chevron-right" size={15} />
                  </button>
                ))
              )}
            </div>
          </div>
        ) : null}

        {mode === "bot_dm" ? (
          <div className="den-stack-s">
            <TextField
              variant="filled"
              size="s"
              placeholder="봇 이름 검색..."
              start={<Icon name="search" size={14} />}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="den-picker-list">
              {filteredBots.map((bot) => (
                <button
                  key={bot.id}
                  type="button"
                  className="den-picker-row"
                  disabled={busy}
                  onClick={() => {
                    onCreate({ kind: "bot_dm", targetBotId: bot.id });
                    resetAndClose();
                  }}
                >
                  <BotAvatar
                    shape={bot.avatarShape}
                    color={bot.avatarColor}
                    avatarUrl={bot.avatarUrl}
                    size="s"
                  />
                  <span className="den-picker-meta">
                    <span className="den-picker-title">
                      {bot.name}{" "}
                      <Badge variant="outlined" size="xs">
                        {bot.scope === "org" ? "조직 봇" : "개인 봇"}
                      </Badge>
                    </span>
                    {bot.description ? (
                      <span className="den-picker-sub">{bot.description}</span>
                    ) : null}
                  </span>
                  <Icon name="chevron-right" size={15} />
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {mode === "group" ? (
          <form className="den-stack-m" onSubmit={handleGroupSubmit}>
            <Field label="그룹 이름" required>
              <TextField
                variant="filled"
                placeholder="예: 제품 개발팀, 주간 운영 회의"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
              />
            </Field>
            <Field label="설명 (선택)">
              <TextField
                variant="filled"
                placeholder="이 대화방에서 주로 다루는 주제"
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
              />
            </Field>

            <div className="den-stack-xs">
              <div className="den-picker-section-label">초대할 팀원 ({selectedUserIds.length})</div>
              <div className="den-picker-list den-picker-list-compact">
                {otherUsers.length === 0 ? (
                  <div className="den-muted" style={{ padding: "12px 8px" }}>
                    초대할 다른 팀원이 없습니다.
                  </div>
                ) : (
                  otherUsers.map((u) => {
                    const checked = selectedUserIds.includes(u.id);
                    return (
                      <label key={u.id} className="den-picker-check-row">
                        <Checkbox
                          checked={checked}
                          onChange={() => toggleId(selectedUserIds, u.id, setSelectedUserIds)}
                        />
                        <Avatar
                          src={avatarPresetDataUri({ style: avatarStyle, seed: u.id })}
                          name={u.displayName}
                          size="xs"
                          color="brand"
                        />
                        <span className="den-picker-title">{u.displayName}</span>
                        <span className="den-picker-sub den-mono">{u.email}</span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="den-stack-xs">
              <div className="den-picker-section-label">
                함께 참여할 봇 ({selectedBotIds.length}) — 그룹에서는 @멘션 시 응답합니다
              </div>
              <div className="den-picker-list den-picker-list-compact">
                {bots.map((bot) => {
                  const checked = selectedBotIds.includes(bot.id);
                  return (
                    <label key={bot.id} className="den-picker-check-row">
                      <Checkbox
                        checked={checked}
                        onChange={() => toggleId(selectedBotIds, bot.id, setSelectedBotIds)}
                      />
                      <BotAvatar
                        shape={bot.avatarShape}
                        color={bot.avatarColor}
                        avatarUrl={bot.avatarUrl}
                        size="xs"
                      />
                      <span className="den-picker-title">{bot.name}</span>
                      <Badge variant="outlined" size="xs">
                        {bot.scope === "org" ? "조직 봇" : "내 봇"}
                      </Badge>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="den-linear-footer">
              <span />
              <div className="den-row" style={{ gap: "8px" }}>
                <Button type="button" variant="plain" size="s" onClick={resetAndClose}>
                  취소
                </Button>
                <Button
                  type="submit"
                  color="brand"
                  variant="accent"
                  size="s"
                  disabled={!groupName.trim()}
                  loading={busy}
                >
                  그룹 만들기
                </Button>
              </div>
            </div>
          </form>
        ) : null}
      </div>
    </ModalDialog>
  );
}

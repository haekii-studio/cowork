import { useState, type FormEvent } from "react";
import {
  Button,
  Callout,
  Field,
  Select,
  Textarea,
  TextField,
} from "@haekii-studio/ui-react";
import type {
  CreateCalendarPayload,
  UpdateCalendarPayload,
} from "@/shared/api/calendar-api";
import type {
  CalendarColorToken,
  CalendarScopeType,
  CalendarView,
  TeamView,
} from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { CALENDAR_COLOR_ORDER, CALENDAR_COLORS } from "./calendar-colors";

interface CalendarManageDialogProps {
  open: boolean;
  editingCalendar: CalendarView | null;
  teams: readonly TeamView[];
  busy: boolean;
  onClose: () => void;
  onCreate: (payload: CreateCalendarPayload) => void;
  onUpdate: (calendarId: string, payload: UpdateCalendarPayload) => void;
  onDelete: (calendarId: string) => void;
}

/**
 * 캘린더 생성 · 수정 · 삭제 모달 (고정 헤더 + 스크롤 본문 + 하단 고정 푸터).
 */
export function CalendarManageDialog({
  open,
  editingCalendar,
  teams,
  busy,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: CalendarManageDialogProps) {
  const formKey = editingCalendar
    ? `cal-edit:${editingCalendar.id}`
    : `cal-new:${open ? "1" : "0"}`;

  return (
    <ResponsiveFormDialog
      id="calendar-manage-dialog"
      open={open}
      label={editingCalendar ? "캘린더 설정" : "새 캘린더 만들기"}
      size="s"
      className="cowork-flush-dialog"
      onClose={onClose}
    >
      {open ? (
        <CalendarManageFormInner
          key={formKey}
          editingCalendar={editingCalendar}
          teams={teams}
          busy={busy}
          onClose={onClose}
          onCreate={onCreate}
          onUpdate={onUpdate}
          onDelete={onDelete}
        />
      ) : null}
    </ResponsiveFormDialog>
  );
}

function CalendarManageFormInner({
  editingCalendar,
  teams,
  busy,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: Omit<CalendarManageDialogProps, "open">) {
  const [scopeType, setScopeType] = useState<Exclude<CalendarScopeType, "external" | "holiday">>(
    editingCalendar &&
      (editingCalendar.scopeType === "workspace" ||
        editingCalendar.scopeType === "team" ||
        editingCalendar.scopeType === "personal")
      ? editingCalendar.scopeType
      : "personal",
  );
  const [name, setName] = useState(editingCalendar?.name ?? "");
  const [description, setDescription] = useState(editingCalendar?.description ?? "");
  const [colorToken, setColorToken] = useState<CalendarColorToken>(
    editingCalendar?.colorToken ?? "info",
  );
  const [teamId, setTeamId] = useState(editingCalendar?.teamId ?? teams[0]?.id ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError("캘린더 이름을 입력해 주세요.");
      return;
    }
    if (!editingCalendar && scopeType === "team" && !teamId) {
      setFormError("연결할 팀을 선택해 주세요.");
      return;
    }
    setFormError(null);

    if (editingCalendar) {
      onUpdate(editingCalendar.id, {
        name: trimmed,
        description: description.trim(),
        colorToken,
      });
      return;
    }

    onCreate({
      scopeType,
      name: trimmed,
      description: description.trim(),
      colorToken,
      teamId: scopeType === "team" ? teamId : undefined,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col flex-1 min-h-0 w-full max-h-[85dvh] max-md:max-h-none max-md:h-full"
    >
      {/* 상단 고정 헤더 */}
      <header className="shrink-0 px-5 pt-4 pb-3 border-b border-surface flex items-start justify-between gap-3 bg-surface">
        <div>
          <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal m-0">
            {editingCalendar ? "캘린더 설정" : "새 캘린더"}
          </h2>
          <p className="text-[12.5px] text-quiet m-0 mt-0.5">
            범위와 색상을 지정해 일정 레이어를 구분하세요.
          </p>
        </div>
        <Button
          variant="plain"
          size="xs"
          aria-label="닫기"
          onClick={onClose}
          className="!w-8 !h-8 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
        >
          <Icon name="close" size={16} />
        </Button>
      </header>

      {/* 중간 스크롤 본문 */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 flex flex-col gap-4">
        {formError ? (
          <Callout color="danger" size="s" role="alert">
            <p className="m-0 text-[12.5px]">{formError}</p>
          </Callout>
        ) : null}

        {!editingCalendar ? (
          <Field label="캘린더 범위">
            <Select
              variant="filled"
              size="m"
              value={scopeType}
              onChange={(e) =>
                setScopeType(e.target.value as Exclude<CalendarScopeType, "external" | "holiday">)
              }
            >
              <option value="personal">내 캘린더 (개인)</option>
              <option value="team">팀 캘린더</option>
              <option value="workspace">워크스페이스 공용</option>
            </Select>
          </Field>
        ) : null}

        {!editingCalendar && scopeType === "team" ? (
          <Field label="팀 선택" required>
            <Select
              variant="filled"
              size="m"
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              disabled={teams.length === 0}
            >
              {teams.length === 0 ? (
                <option value="">소속 팀 없음</option>
              ) : (
                teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))
              )}
            </Select>
          </Field>
        ) : null}

        <Field label="이름" required>
          <TextField
            type="text"
            variant="filled"
            size="m"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 프로젝트 릴리스"
            autoFocus
          />
        </Field>

        <Field label="설명 (선택)">
          <Textarea
            variant="filled"
            size="m"
            rows={2}
            resize="vertical"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="이 캘린더의 용도를 짧게 적어 주세요."
          />
        </Field>

        <div className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-medium text-normal">색상</span>
          <div className="flex items-center flex-wrap gap-1.5">
            {CALENDAR_COLOR_ORDER.map((token) => {
              const palette = CALENDAR_COLORS[token];
              const active = colorToken === token;
              return (
                <button
                  key={token}
                  type="button"
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-surface-selected text-normal ring-1 ring-[var(--hkui-sys-color-brand-fill-loud)]"
                      : "bg-surface-lowered text-quiet hover:text-normal"
                  }`}
                  onClick={() => setColorToken(token)}
                  aria-pressed={active}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: palette.dot }}
                    aria-hidden="true"
                  />
                  <span>{palette.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {confirmDelete && editingCalendar && !editingCalendar.isDefault && !editingCalendar.isReadOnly ? (
          <div className="rounded-field bg-danger-quiet/70 p-3 flex flex-col gap-2">
            <p className="m-0 text-[12.5px] text-danger-on-quiet">
              이 캘린더와 포함된 일정을 삭제할까요?
            </p>
            <div className="flex items-center justify-end gap-2">
              <Button variant="plain" size="xs" onClick={() => setConfirmDelete(false)}>
                취소
              </Button>
              <Button
                color="danger"
                size="xs"
                loading={busy}
                onClick={() => onDelete(editingCalendar.id)}
              >
                삭제 확인
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {/* 하단 고정 푸터 */}
      <footer className="shrink-0 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:py-3.5 border-t border-surface bg-surface">
        {editingCalendar && !editingCalendar.isDefault && !editingCalendar.isReadOnly && !confirmDelete ? (
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="plain"
              color="danger"
              size="s"
              start={<Icon name="trash" size={14} />}
              onClick={() => setConfirmDelete(true)}
            >
              캘린더 삭제
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="outlined" size="s" onClick={onClose}>
                취소
              </Button>
              <Button type="submit" color="brand" size="s" loading={busy}>
                저장
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2">
            <Button variant="outlined" size="s" onClick={onClose}>
              취소
            </Button>
            <Button
              type="submit"
              color="brand"
              size="s"
              loading={busy}
              disabled={!editingCalendar && scopeType === "team" && teams.length === 0}
            >
              {editingCalendar ? "저장" : "캘린더 만들기"}
            </Button>
          </div>
        )}
      </footer>
    </form>
  );
}

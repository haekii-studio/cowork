import { Button } from "@haekii-studio/ui-react";

export interface DirtyActionBarProps {
  dirty: boolean;
  saving?: boolean;
  message?: string;
  resetLabel?: string;
  saveLabel?: string;
  onReset: () => void;
  onSave: () => void;
}

/**
 * 값이 변경된(Dirty) 상태에서만 하단에 떠오르는 L2 Liquid Glass 알약 저장 바 (DESIGN.md §4).
 * 이미 떠 있는 L2 표면이므로 내부 버튼에는 그림자·유리 효과를 중첩하지 않습니다.
 */
export function DirtyActionBar({
  dirty,
  saving = false,
  message = "저장하지 않은 변경 사항이 있어요.",
  resetLabel = "되돌리기",
  saveLabel = "저장",
  onReset,
  onSave,
}: DirtyActionBarProps) {
  if (!dirty) return null;

  return (
    <div role="region" aria-label="저장하지 않은 변경 사항" className="fellow-dirty-action-bar">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="w-2 h-2 rounded-full bg-brand shrink-0" aria-hidden="true" />
        <span className="text-[13px] font-medium text-normal truncate">{message}</span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <Button
          variant="plain"
          disabled={saving}
          onClick={onReset}
          className="!rounded-full"
        >
          {resetLabel}
        </Button>
        <Button
          variant="accent"
          color="brand"
          disabled={saving}
          onClick={onSave}
          className="!rounded-full shrink-0"
        >
          {saving ? "저장 중..." : saveLabel}
        </Button>
      </div>
    </div>
  );
}

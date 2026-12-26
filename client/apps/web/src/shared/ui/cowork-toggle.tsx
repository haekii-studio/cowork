export interface CoworkToggleProps {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onChange: (next: boolean) => void;
}

/**
 * Stitch V2 규격 36×20px 알약 토글 스위치.
 */
export function CoworkToggle({
  id,
  checked,
  disabled = false,
  ariaLabel,
  onChange,
}: CoworkToggleProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className="cowork-toggle"
      onClick={() => {
        if (disabled) return;
        onChange(!checked);
      }}
    >
      <span className="cowork-toggle-thumb" aria-hidden="true" />
    </button>
  );
}

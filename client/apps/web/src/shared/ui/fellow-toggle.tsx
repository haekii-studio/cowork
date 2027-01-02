export interface FellowToggleProps {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onChange: (next: boolean) => void;
}

/**
 * Stitch V2 규격 36×20px 알약 토글 스위치.
 */
export function FellowToggle({
  id,
  checked,
  disabled = false,
  ariaLabel,
  onChange,
}: FellowToggleProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className="fellow-toggle"
      onClick={() => {
        if (disabled) return;
        onChange(!checked);
      }}
    >
      <span className="fellow-toggle-thumb" aria-hidden="true" />
    </button>
  );
}

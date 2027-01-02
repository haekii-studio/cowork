import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/shared/ui/icon";
import {
  TEAM_COLOR_SWATCHES,
  TEAM_PICKER_ICONS,
  isValidHexColor,
  normalizeHexColor,
  resolveTeamColorStyle,
} from "./team-extras-adapter";

export interface TeamAppearancePickerProps {
  open: boolean;
  slug: string;
  colorHex: string;
  icon: IconName | null;
  onChange: (next: { colorHex: string; icon: IconName | null }) => void;
  onClose: () => void;
  className?: string;
}

/**
 * Linear · hilos 스타일 팀 컬러 · 아이콘 팝오버 피커 (Stitch V2 4-TE / 4-TEM / 4-TC).
 * 8색 스워치 + 커스텀 컬러 휠 + HEX 직접 입력 + 실시간 @slug 미리보기 + 6×3 Solar 라인 아이콘.
 */
export function TeamAppearancePicker({
  open,
  slug,
  colorHex,
  icon,
  onChange,
  onClose,
  className = "",
}: TeamAppearancePickerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [hexDraft, setHexDraft] = useState(colorHex.toUpperCase());
  const [prevColorHex, setPrevColorHex] = useState(colorHex);

  if (prevColorHex !== colorHex) {
    setPrevColorHex(colorHex);
    setHexDraft(colorHex.toUpperCase());
  }

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-team-picker-trigger]")) return;
      onClose();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const normalized = normalizeHexColor(colorHex);
  const colorStyle = resolveTeamColorStyle(normalized);
  const displaySlug = slug.trim() || "team";

  const handleHexChange = (raw: string) => {
    const cleaned = raw.startsWith("#") ? raw : `#${raw}`;
    const trimmed = cleaned.slice(0, 7).toUpperCase();
    setHexDraft(trimmed);
    if (isValidHexColor(trimmed)) {
      onChange({ colorHex: trimmed, icon });
    }
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="팀 컬러 및 아이콘 선택"
      className={`fellow-picker-popover w-[304px] max-w-full flex flex-col gap-3 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] leading-4 font-semibold text-normal">컬러 · 아이콘</span>
        <button
          type="button"
          disabled={icon === null}
          onClick={() => onChange({ colorHex: normalized, icon: null })}
          className="text-[11.5px] leading-4 text-quiet hover:text-normal disabled:opacity-45 disabled:cursor-default transition-colors"
        >
          {icon === null ? "아이콘 없음" : "아이콘 제거"}
        </button>
      </div>

      {/* 컬러 1줄 원형 스워치 8색 + 커스텀 컬러 휠 */}
      <div className="flex items-center gap-2">
        <div className="flex items-center justify-between flex-1 gap-1">
          {TEAM_COLOR_SWATCHES.map((swatch) => {
            const selected = swatch.solid.toUpperCase() === normalized;
            return (
              <button
                key={swatch.id}
                type="button"
                aria-label={swatch.label}
                aria-pressed={selected}
                onClick={() => onChange({ colorHex: swatch.solid, icon })}
                className="w-[22px] h-[22px] rounded-full inline-flex items-center justify-center shrink-0 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                style={{
                  backgroundColor: swatch.solid,
                  boxShadow: selected
                    ? `0 0 0 2px var(--hkui-sys-color-surface-default), 0 0 0 3.5px ${swatch.solid}`
                    : undefined,
                }}
              >
                {selected ? <Icon name="check" size={12} className="text-white" /> : null}
              </button>
            );
          })}
        </div>
        <div className="w-px h-4 bg-surface shrink-0" aria-hidden="true" />
        <label
          title="커스텀 색상 선택"
          aria-label="커스텀 색상 선택"
          className="fellow-color-wheel-dot relative w-[22px] h-[22px] rounded-full shrink-0 border border-black/10 hover:scale-105 transition-transform cursor-pointer overflow-hidden"
        >
          <input
            type="color"
            value={normalized}
            onChange={(e) => onChange({ colorHex: e.target.value.toUpperCase(), icon })}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </label>
      </div>

      {/* HEX 입력 + 실시간 @slug 배지 미리보기 */}
      <div className="flex items-center justify-between gap-2.5">
        <label className="flex items-center gap-1.5 h-8 px-2.5 rounded-field bg-surface-raised border border-surface/85 flex-1 min-w-0 focus-within:border-brand/70 focus-within:ring-2 focus-within:ring-brand/20">
          <span className="text-[11px] font-medium text-quiet shrink-0">HEX</span>
          <input
            type="text"
            value={hexDraft}
            maxLength={7}
            onChange={(e) => handleHexChange(e.target.value)}
            onBlur={() => setHexDraft(normalized)}
            className="w-full bg-transparent border-0 p-0 font-mono text-[12px] text-normal uppercase focus:ring-0 focus:outline-none"
          />
        </label>
        <span
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-selector font-mono text-[11.5px] font-medium shrink-0 max-w-[140px]"
          style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
        >
          {icon ? (
            <Icon name={icon} size={13} style={{ color: colorStyle.solid }} />
          ) : (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: colorStyle.solid }}
              aria-hidden="true"
            />
          )}
          <span className="truncate">@{displaySlug}</span>
        </span>
      </div>

      <div className="h-px bg-surface/80" />

      {/* Solar 라인 아이콘 6×3 밀도 그리드 */}
      <div className="grid grid-cols-6 gap-1">
        {TEAM_PICKER_ICONS.map((iconName) => {
          const active = icon === iconName;
          return (
            <button
              key={iconName}
              type="button"
              aria-label={iconName}
              aria-pressed={active}
              onClick={() => onChange({ colorHex: normalized, icon: iconName })}
              className={`h-8 rounded-[7px] inline-flex items-center justify-center transition-colors ${
                active ? "bg-surface-lowered" : "hover:bg-surface-hover active:bg-surface-active"
              }`}
              style={{ color: active ? colorStyle.solid : "var(--hkui-sys-color-text-quiet)" }}
            >
              <Icon name={iconName} size={18} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

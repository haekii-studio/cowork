import { useId, useState, type ReactNode } from "react";
import { Button, Popover, TextField } from "@haekii-studio/ui-react";
import type { IconName } from "@/shared/config/icons";
import { Icon } from "./icon";

function closePopoverById(id: string) {
  const el = document.getElementById(id) as (HTMLElement & { hidePopover?: () => void }) | null;
  el?.hidePopover?.();
}

export interface TableControlBarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  searchLabel?: string;
  filters?: ReactNode;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  countLabel?: string;
  sort?: ReactNode;
  rightExtra?: ReactNode;
}

/**
 * Mercury 결 테이블 바로 위에 놓이는 무테두리 1줄 컨트롤 바.
 * 좌측: 무테두리 filled 검색 · 필터 칩 · 조건부 초기화 / 우측: 건수 · 정렬
 */
export function TableControlBar({
  searchValue,
  onSearchChange,
  searchPlaceholder = "검색...",
  searchLabel = "목록 검색",
  filters,
  hasActiveFilters = false,
  onResetFilters,
  countLabel,
  sort,
  rightExtra,
}: TableControlBarProps) {
  return (
    <div className="den-table-ctrl-bar">
      <div className="den-table-ctrl-left">
        {onSearchChange !== undefined ? (
          <div className="den-table-search">
            <TextField
              variant="filled"
              size="s"
              aria-label={searchLabel}
              placeholder={searchPlaceholder}
              start={<Icon name="search" size={14} />}
              end={
                searchValue ? (
                  <button
                    type="button"
                    className="den-table-search-clear"
                    aria-label="검색어 지우기"
                    onClick={() => onSearchChange("")}
                  >
                    <Icon name="close" size={13} />
                  </button>
                ) : undefined
              }
              value={searchValue ?? ""}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>
        ) : null}
        {filters}
        {hasActiveFilters && onResetFilters ? (
          <Button type="button" variant="plain" size="xs" onClick={onResetFilters}>
            초기화
          </Button>
        ) : null}
      </div>

      {countLabel || sort || rightExtra ? (
        <div className="den-table-ctrl-right">
          {countLabel ? <span className="den-table-count">{countLabel}</span> : null}
          {sort}
          {rightExtra}
        </div>
      ) : null}
    </div>
  );
}

export interface TableFilterOption<T extends string> {
  value: T;
  label: string;
}

export interface TableFilterChipProps<T extends string> {
  label: string;
  value: T;
  defaultValue: T;
  options: readonly TableFilterOption<T>[];
  onChange: (value: T) => void;
  icon?: IconName;
}

/**
 * 무테두리 filled 필터 칩.
 * 기본값이면 중립 면 + ⌄, 필터가 적용되면 브랜드 채움 면 + 선택 값 + 즉시 해제 × 버튼을 표시한다.
 */
export function TableFilterChip<T extends string>({
  label,
  value,
  defaultValue,
  options,
  onChange,
  icon,
}: TableFilterChipProps<T>) {
  const popoverId = `den-filter-${useId().replaceAll(":", "")}`;
  const isActive = value !== defaultValue;
  const currentOption = options.find((opt) => opt.value === value);

  return (
    <div className="den-filter-chip" data-active={isActive ? "" : undefined}>
      <button
        type="button"
        popoverTarget={popoverId}
        className="den-filter-chip-trigger"
        aria-label={`${label} 필터`}
      >
        {icon && !isActive ? <Icon name={icon} size={13} /> : null}
        <span>{isActive ? `${label} · ${currentOption?.label ?? value}` : label}</span>
        {!isActive ? <Icon name="chevron-down" size={13} /> : null}
      </button>
      {isActive ? (
        <button
          type="button"
          className="den-filter-chip-clear"
          aria-label={`${label} 필터 해제`}
          onClick={() => onChange(defaultValue)}
        >
          <Icon name="close" size={11} />
        </button>
      ) : null}

      <Popover id={popoverId} label={`${label} 필터 선택`} className="den-popover-menu">
        <div className="den-popover-menu-list" role="listbox" aria-label={label}>
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                className="den-popover-menu-item"
                data-selected={selected ? "" : undefined}
                onClick={() => {
                  onChange(opt.value);
                  closePopoverById(popoverId);
                }}
              >
                <span className="den-popover-menu-item-label">{opt.label}</span>
                {selected ? <Icon name="check" size={14} /> : null}
              </button>
            );
          })}
        </div>
      </Popover>
    </div>
  );
}

export interface TableSortOption<T extends string> {
  value: T;
  label: string;
}

export interface TableSortMenuProps<T extends string> {
  value: T;
  options: readonly TableSortOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
}

/** 표 우측 끝에 놓이는 가벼운 정렬 드롭다운 트리거 */
export function TableSortMenu<T extends string>({
  value,
  options,
  onChange,
  ariaLabel = "정렬 기준 선택",
}: TableSortMenuProps<T>) {
  const popoverId = `den-sort-${useId().replaceAll(":", "")}`;
  const current = options.find((opt) => opt.value === value) ?? options[0];

  return (
    <>
      <button
        type="button"
        popoverTarget={popoverId}
        className="den-sort-trigger"
        aria-label={ariaLabel}
      >
        <Icon name="sliders" size={13} />
        <strong>{current?.label ?? value}</strong>
        <Icon name="chevron-down" size={13} />
      </button>

      <Popover
        id={popoverId}
        label={ariaLabel}
        className="den-popover-menu den-popover-menu--end"
      >
        <div className="den-popover-menu-list" role="listbox" aria-label={ariaLabel}>
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                className="den-popover-menu-item"
                data-selected={selected ? "" : undefined}
                onClick={() => {
                  onChange(opt.value);
                  closePopoverById(popoverId);
                }}
              >
                <span className="den-popover-menu-item-label">{opt.label}</span>
                {selected ? <Icon name="check" size={14} /> : null}
              </button>
            );
          })}
        </div>
      </Popover>
    </>
  );
}

export interface TableRowMenuItem {
  id: string;
  label: string;
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface TableRowMenuProps {
  label: string;
  items: ReadonlyArray<TableRowMenuItem | "separator">;
}

/**
 * 행 우측 호버 시 노출되는 ⋮ 더보기 메뉴.
 * 브라우저 Top-Layer Popover를 사용해 가로 스크롤 표 안에서도 잘리지 않고,
 * 위험 동작(삭제)을 구분선 아래로 격리한다.
 */
export function TableRowMenu({ label, items }: TableRowMenuProps) {
  const popoverId = `den-row-menu-${useId().replaceAll(":", "")}`;
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="plain"
        size="xs"
        popoverTarget={popoverId}
        aria-label={label}
        aria-expanded={open}
        data-open={open ? "" : undefined}
        className="den-table-more-btn"
      >
        <Icon name="menu-dots-vertical" size={15} />
      </Button>

      <Popover
        id={popoverId}
        label={label}
        className="den-popover-menu den-popover-menu--end"
        onToggle={(e) => {
          const ev = e.nativeEvent as ToggleEvent;
          setOpen(ev.newState === "open");
        }}
      >
        <div className="den-popover-menu-list" role="menu" aria-label={label}>
          {items.map((item, idx) =>
            item === "separator" ? (
              <div key={`sep-${idx}`} className="den-popover-menu-sep" role="separator" />
            ) : (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                className="den-popover-menu-item"
                data-danger={item.danger ? "" : undefined}
                onClick={() => {
                  closePopoverById(popoverId);
                  item.onSelect();
                }}
              >
                {item.icon ? <Icon name={item.icon} size={14} /> : null}
                <span className="den-popover-menu-item-label">{item.label}</span>
              </button>
            ),
          )}
        </div>
      </Popover>
    </>
  );
}

export interface TableBulkAction {
  id: string;
  label: string;
  icon?: IconName;
  danger?: boolean;
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export interface TableBulkDockProps {
  count: number;
  actions: readonly TableBulkAction[];
  onClear: () => void;
}

/**
 * 다중 선택 시 표 하단 중앙에 뜨는 플로팅 일괄 편집 독.
 * 상단 레이아웃을 밀어내지 않고 선택된 항목에 대한 일괄 승인·삭제 등을 제공한다.
 */
export function TableBulkDock({ count, actions, onClear }: TableBulkDockProps) {
  if (count <= 0) return null;

  const normalActions = actions.filter((a) => !a.danger);
  const dangerActions = actions.filter((a) => a.danger);

  return (
    <div className="den-bulk-dock" role="toolbar" aria-label="선택 항목 일괄 작업">
      <span className="den-bulk-dock-count">{count}개 선택됨</span>
      {normalActions.length > 0 ? <span className="den-bulk-dock-sep" aria-hidden="true" /> : null}
      {normalActions.map((action) => (
        <button
          key={action.id}
          type="button"
          className="den-bulk-dock-btn"
          disabled={action.disabled || action.loading}
          onClick={action.onClick}
        >
          {action.icon ? <Icon name={action.icon} size={14} /> : null}
          <span>{action.label}</span>
        </button>
      ))}
      {dangerActions.length > 0 ? <span className="den-bulk-dock-sep" aria-hidden="true" /> : null}
      {dangerActions.map((action) => (
        <button
          key={action.id}
          type="button"
          className="den-bulk-dock-btn"
          data-danger=""
          disabled={action.disabled || action.loading}
          onClick={action.onClick}
        >
          {action.icon ? <Icon name={action.icon} size={14} /> : null}
          <span>{action.label}</span>
        </button>
      ))}
      <button
        type="button"
        className="den-bulk-dock-close"
        aria-label="선택 해제"
        onClick={onClear}
      >
        <Icon name="close" size={13} />
      </button>
    </div>
  );
}

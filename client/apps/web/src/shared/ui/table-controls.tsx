import { useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { BottomSheet, Button, Popover, TextField } from "@haekii-studio/ui-react";
import type { IconName } from "@/shared/config/icons";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon } from "./icon";
import { useRegisterPageMobileSearch } from "./layout/page-mobile-search";

function closePopoverById(id: string) {
  const el = document.getElementById(id) as (HTMLElement & { hidePopover?: () => void }) | null;
  el?.hidePopover?.();
}

export interface UnifiedFilterGroup {
  id: string;
  label: string;
  value: string;
  defaultValue: string;
  options: readonly TableFilterOption<string>[];
  onChange: (value: string) => void;
}

export interface UnifiedSortGroup {
  label?: string;
  value: string;
  defaultValue?: string;
  options: readonly TableSortOption<string>[];
  onChange: (value: string) => void;
}

export interface UnifiedFilterSheetProps {
  sheetRef: RefObject<HTMLDialogElement | null>;
  title?: string;
  groups: readonly UnifiedFilterGroup[];
  sortGroup?: UnifiedSortGroup;
  resultCount?: number;
  resultUnit?: string;
  hasActiveFilters?: boolean;
  onResetAll?: () => void;
}

/**
 * 모바일 전용 통합 필터 · 정렬 바텀시트.
 * 여러 필터와 정렬 조건을 한 시트 안에서 즉시 조합하고 하단 실시간 건수 버튼("N건 보기")으로 닫는다.
 */
export function UnifiedFilterSheet({
  sheetRef,
  title,
  groups,
  sortGroup,
  resultCount,
  resultUnit = "건",
  hasActiveFilters = false,
  onResetAll,
}: UnifiedFilterSheetProps) {
  const uid = useId().replaceAll(":", "");
  const sheetId = `cowork-unified-filter-${uid}`;
  const heading = title ?? (sortGroup ? "필터 · 정렬" : "필터");
  const ctaLabel =
    resultCount !== undefined ? `${resultCount.toLocaleString("ko-KR")}${resultUnit} 보기` : "결과 보기";

  return (
    <BottomSheet
      id={sheetId}
      ref={sheetRef}
      label={heading}
      className="cowork-action-sheet cowork-unified-filter-sheet"
    >
      <div className="cowork-action-sheet-head">
        <h3 className="cowork-action-sheet-title">{heading}</h3>
        {hasActiveFilters && onResetAll ? (
          <Button type="button" variant="plain" size="xs" onClick={onResetAll}>
            초기화
          </Button>
        ) : null}
      </div>

      <div className="cowork-unified-sheet-body">
        {groups.map((group) => (
          <div key={group.id} className="cowork-unified-sheet-section">
            <div className="cowork-unified-sheet-label">{group.label}</div>
            <div className="cowork-unified-sheet-chips" role="radiogroup" aria-label={group.label}>
              {group.options.map((opt) => {
                const selected = opt.value === group.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className="cowork-unified-sheet-chip"
                    data-selected={selected ? "" : undefined}
                    onClick={() => group.onChange(opt.value)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {sortGroup ? (
          <div className="cowork-unified-sheet-section">
            <div className="cowork-unified-sheet-label">{sortGroup.label ?? "정렬"}</div>
            <div
              className="cowork-unified-sheet-chips"
              role="radiogroup"
              aria-label={sortGroup.label ?? "정렬"}
            >
              {sortGroup.options.map((opt) => {
                const selected = opt.value === sortGroup.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className="cowork-unified-sheet-chip"
                    data-selected={selected ? "" : undefined}
                    onClick={() => sortGroup.onChange(opt.value)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div className="cowork-unified-sheet-foot">
        <Button
          type="button"
          variant="accent"
          color="brand"
          size="m"
          className="cowork-unified-sheet-cta"
          onClick={() => sheetRef.current?.close()}
        >
          {ctaLabel}
        </Button>
      </div>
    </BottomSheet>
  );
}

export interface TableControlBarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  searchLabel?: string;
  filters?: ReactNode;
  /** 모바일 통합 필터 바텀시트에 표시할 구조화된 필터 그룹 */
  filterGroups?: readonly UnifiedFilterGroup[];
  /** 모바일 통합 필터 바텀시트에 포함할 정렬 그룹 */
  sortGroup?: UnifiedSortGroup;
  /** 모바일 통합 필터 시트 하단 CTA("N건 보기")용 실시간 건수 */
  resultCount?: number;
  /** 건수 단위 (기본 "건", 예: "명", "개") */
  resultUnit?: string;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  countLabel?: string;
  sort?: ReactNode;
  rightExtra?: ReactNode;
  /** 모바일에서 다중 선택 체크박스를 토글할 수 있을 때 전달 */
  selectionMode?: boolean;
  onToggleSelectionMode?: () => void;
}

/**
 * Mercury 결 테이블 바로 위에 놓이는 무테두리 컨트롤 바.
 * - 데스크톱: 좌측 검색 · 필터 칩 · 초기화 / 우측 건수 · 정렬 1줄 배치
 * - 모바일(C안 관리형): 검색은 상단 <Page> 헤더 돋보기 접이식으로 위임하고,
 *   본문 최상단에는 1줄 가로 스크롤 칩 레일(통합 필터 시트 트리거 + 활성/빠른 칩 + 정렬 + 선택)만 배치
 */
export function TableControlBar({
  searchValue,
  onSearchChange,
  searchPlaceholder = "검색...",
  searchLabel = "목록 검색",
  filters,
  filterGroups,
  sortGroup,
  resultCount,
  resultUnit = "건",
  hasActiveFilters = false,
  onResetFilters,
  countLabel,
  sort,
  rightExtra,
  selectionMode = false,
  onToggleSelectionMode,
}: TableControlBarProps) {
  const unifiedSheetRef = useRef<HTMLDialogElement>(null);

  const pageSearchConfig = useMemo(
    () =>
      onSearchChange !== undefined
        ? {
            value: searchValue ?? "",
            onChange: onSearchChange,
            placeholder: searchPlaceholder,
            label: searchLabel,
          }
        : null,
    [onSearchChange, searchValue, searchPlaceholder, searchLabel],
  );
  const usesPageHeaderSearch = useRegisterPageMobileSearch(pageSearchConfig);

  const hasUnifiedSheet = Boolean((filterGroups && filterGroups.length > 0) || sortGroup);
  const activeGroupCount = (filterGroups ?? []).filter((g) => g.value !== g.defaultValue).length;
  const hasAnyResettableFilter =
    activeGroupCount > 0 ||
    Boolean(sortGroup?.defaultValue && sortGroup.value !== sortGroup.defaultValue) ||
    hasActiveFilters;

  const hasMobileRailContent = Boolean(
    hasUnifiedSheet ||
      filters ||
      sort ||
      (hasActiveFilters && onResetFilters) ||
      rightExtra ||
      onToggleSelectionMode ||
      countLabel,
  );
  const hasChipRail = Boolean(
    hasUnifiedSheet ||
      filters ||
      sort ||
      (hasActiveFilters && onResetFilters) ||
      rightExtra ||
      onToggleSelectionMode,
  );

  return (
    <div
      className="cowork-table-ctrl-bar"
      data-header-search={usesPageHeaderSearch ? "" : undefined}
      data-mobile-rail={hasMobileRailContent ? "" : undefined}
    >
      <div className="cowork-table-ctrl-top">
        {onSearchChange !== undefined ? (
          <div className="cowork-table-search">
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
                    className="cowork-table-search-clear"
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

        {!usesPageHeaderSearch && onToggleSelectionMode ? (
          <Button
            type="button"
            variant={selectionMode ? "filled" : "plain"}
            color={selectionMode ? "brand" : "neutral"}
            size="s"
            className="cowork-mobile-only cowork-table-select-toggle"
            onClick={onToggleSelectionMode}
          >
            {selectionMode ? "완료" : "선택"}
          </Button>
        ) : null}

        {!usesPageHeaderSearch && countLabel ? (
          <span className="cowork-table-count cowork-mobile-only">{countLabel}</span>
        ) : null}
      </div>

      {hasChipRail ? (
        <div className="cowork-table-ctrl-rail">
          <div className="cowork-table-ctrl-left">
            {hasUnifiedSheet ? (
              <button
                type="button"
                className="cowork-unified-filter-chip cowork-mobile-only"
                data-active={activeGroupCount > 0 ? "" : undefined}
                aria-haspopup="dialog"
                onClick={() => unifiedSheetRef.current?.showModal()}
              >
                <Icon name="sliders" size={13} />
                <span>필터</span>
                {activeGroupCount > 0 ? (
                  <span className="cowork-unified-filter-badge">{activeGroupCount}</span>
                ) : null}
              </button>
            ) : null}
            {filters}
            {hasActiveFilters && onResetFilters ? (
              <Button
                type="button"
                variant="plain"
                size="s"
                className="cowork-table-reset-btn"
                onClick={onResetFilters}
              >
                초기화
              </Button>
            ) : null}
          </div>

          {countLabel || sort || rightExtra || (usesPageHeaderSearch && onToggleSelectionMode) ? (
            <div className="cowork-table-ctrl-right">
              {countLabel ? (
                <span className="cowork-table-count cowork-desktop-only">{countLabel}</span>
              ) : null}
              {sort}
              {usesPageHeaderSearch && onToggleSelectionMode ? (
                <button
                  type="button"
                  className="cowork-mobile-rail-select cowork-mobile-only"
                  data-active={selectionMode ? "" : undefined}
                  onClick={onToggleSelectionMode}
                >
                  {selectionMode ? "완료" : "선택"}
                </button>
              ) : null}
              {rightExtra}
              {usesPageHeaderSearch && countLabel ? (
                <span className="cowork-table-count cowork-mobile-only cowork-mobile-rail-count">
                  {countLabel}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : countLabel ? (
        <div className="cowork-table-ctrl-right">
          <span className="cowork-table-count">{countLabel}</span>
        </div>
      ) : null}

      {hasUnifiedSheet ? (
        <UnifiedFilterSheet
          sheetRef={unifiedSheetRef}
          groups={filterGroups ?? []}
          sortGroup={sortGroup}
          resultCount={resultCount}
          resultUnit={resultUnit}
          hasActiveFilters={hasAnyResettableFilter}
          onResetAll={onResetFilters}
        />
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
 * - 데스크톱: Popover 드롭다운으로 옵션 선택
 * - 모바일: Haekii UI BottomSheet로 옵션 선택 (48px 터치 행 · 스와이프 닫기)
 */
export function TableFilterChip<T extends string>({
  label,
  value,
  defaultValue,
  options,
  onChange,
  icon,
}: TableFilterChipProps<T>) {
  const uid = useId().replaceAll(":", "");
  const popoverId = `cowork-filter-${uid}`;
  const sheetId = `cowork-filter-sheet-${uid}`;
  const sheetRef = useRef<HTMLDialogElement>(null);
  const isMobile = useIsMobile();

  const isActive = value !== defaultValue;
  const currentOption = options.find((opt) => opt.value === value);

  return (
    <div className="cowork-filter-chip" data-active={isActive ? "" : undefined}>
      <button
        type="button"
        popoverTarget={isMobile ? undefined : popoverId}
        className="cowork-filter-chip-trigger"
        aria-label={`${label} 필터`}
        aria-haspopup={isMobile ? "dialog" : "listbox"}
        onClick={isMobile ? () => sheetRef.current?.showModal() : undefined}
      >
        {icon && !isActive ? <Icon name={icon} size={13} /> : null}
        <span>{isActive ? `${label} · ${currentOption?.label ?? value}` : label}</span>
        {!isActive ? <Icon name="chevron-down" size={13} /> : null}
      </button>
      {isActive ? (
        <button
          type="button"
          className="cowork-filter-chip-clear"
          aria-label={`${label} 필터 해제`}
          onClick={() => onChange(defaultValue)}
        >
          <Icon name="close" size={11} />
        </button>
      ) : null}

      {isMobile ? (
        <BottomSheet id={sheetId} ref={sheetRef} label={`${label} 필터 선택`} className="cowork-action-sheet">
          <div className="cowork-action-sheet-head">
            <h3 className="cowork-action-sheet-title">{label}</h3>
            {isActive ? (
              <Button
                type="button"
                variant="plain"
                size="xs"
                onClick={() => {
                  onChange(defaultValue);
                  sheetRef.current?.close();
                }}
              >
                초기화
              </Button>
            ) : null}
          </div>
          <div className="cowork-action-sheet-list" role="listbox" aria-label={label}>
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className="cowork-action-sheet-item"
                  data-selected={selected ? "" : undefined}
                  onClick={() => {
                    onChange(opt.value);
                    sheetRef.current?.close();
                  }}
                >
                  <span className="cowork-action-sheet-item-label">{opt.label}</span>
                  {selected ? <Icon name="check" size={16} /> : null}
                </button>
              );
            })}
          </div>
        </BottomSheet>
      ) : (
        <Popover id={popoverId} label={`${label} 필터 선택`} className="cowork-popover-menu">
          <div className="cowork-popover-menu-list" role="listbox" aria-label={label}>
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className="cowork-popover-menu-item"
                  data-selected={selected ? "" : undefined}
                  onClick={() => {
                    onChange(opt.value);
                    closePopoverById(popoverId);
                  }}
                >
                  <span className="cowork-popover-menu-item-label">{opt.label}</span>
                  {selected ? <Icon name="check" size={14} /> : null}
                </button>
              );
            })}
          </div>
        </Popover>
      )}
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

/**
 * 정렬 선택 트리거.
 * - 데스크톱: 표 우측 끝 Popover 드롭다운
 * - 모바일: 칩 레일 안에서 Haekii UI BottomSheet로 정렬 선택
 */
export function TableSortMenu<T extends string>({
  value,
  options,
  onChange,
  ariaLabel = "정렬 기준 선택",
}: TableSortMenuProps<T>) {
  const uid = useId().replaceAll(":", "");
  const popoverId = `cowork-sort-${uid}`;
  const sheetId = `cowork-sort-sheet-${uid}`;
  const sheetRef = useRef<HTMLDialogElement>(null);
  const isMobile = useIsMobile();

  const current = options.find((opt) => opt.value === value) ?? options[0];

  return (
    <>
      <button
        type="button"
        popoverTarget={isMobile ? undefined : popoverId}
        className="cowork-sort-trigger"
        aria-label={ariaLabel}
        aria-haspopup={isMobile ? "dialog" : "listbox"}
        onClick={isMobile ? () => sheetRef.current?.showModal() : undefined}
      >
        <Icon name="sliders" size={13} />
        <strong>{current?.label ?? value}</strong>
        <Icon name="chevron-down" size={13} />
      </button>

      {isMobile ? (
        <BottomSheet id={sheetId} ref={sheetRef} label={ariaLabel} className="cowork-action-sheet">
          <div className="cowork-action-sheet-head">
            <h3 className="cowork-action-sheet-title">정렬</h3>
          </div>
          <div className="cowork-action-sheet-list" role="listbox" aria-label={ariaLabel}>
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className="cowork-action-sheet-item"
                  data-selected={selected ? "" : undefined}
                  onClick={() => {
                    onChange(opt.value);
                    sheetRef.current?.close();
                  }}
                >
                  <span className="cowork-action-sheet-item-label">{opt.label}</span>
                  {selected ? <Icon name="check" size={16} /> : null}
                </button>
              );
            })}
          </div>
        </BottomSheet>
      ) : (
        <Popover
          id={popoverId}
          label={ariaLabel}
          className="cowork-popover-menu cowork-popover-menu--end"
        >
          <div className="cowork-popover-menu-list" role="listbox" aria-label={ariaLabel}>
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className="cowork-popover-menu-item"
                  data-selected={selected ? "" : undefined}
                  onClick={() => {
                    onChange(opt.value);
                    closePopoverById(popoverId);
                  }}
                >
                  <span className="cowork-popover-menu-item-label">{opt.label}</span>
                  {selected ? <Icon name="check" size={14} /> : null}
                </button>
              );
            })}
          </div>
        </Popover>
      )}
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
 * 행 우측 ⋮ 더보기 메뉴.
 * - 데스크톱: Top-Layer Popover 드롭다운
 * - 모바일: Haekii UI BottomSheet 액션 시트 (48px 터치 행 · 위험 동작 구분)
 */
export function TableRowMenu({ label, items }: TableRowMenuProps) {
  const uid = useId().replaceAll(":", "");
  const popoverId = `cowork-row-menu-${uid}`;
  const sheetId = `cowork-row-sheet-${uid}`;
  const sheetRef = useRef<HTMLDialogElement>(null);
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);

  const sheetTitle = label.replace(/\s*작업\s*메뉴\s*$/, "").trim() || label;

  return (
    <>
      <Button
        type="button"
        variant="plain"
        size="xs"
        popoverTarget={isMobile ? undefined : popoverId}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup={isMobile ? "dialog" : "menu"}
        data-open={open ? "" : undefined}
        className="cowork-table-more-btn"
        onClick={
          isMobile
            ? (e) => {
                e.stopPropagation();
                setOpen(true);
                sheetRef.current?.showModal();
              }
            : undefined
        }
      >
        <Icon name="menu-dots-vertical" variant="solid" size={16} />
      </Button>

      {isMobile ? (
        <BottomSheet
          id={sheetId}
          ref={sheetRef}
          label={label}
          className="cowork-action-sheet"
          onClose={() => setOpen(false)}
        >
          <div className="cowork-action-sheet-head">
            <h3 className="cowork-action-sheet-title">{sheetTitle}</h3>
          </div>
          <div className="cowork-action-sheet-list" role="menu" aria-label={label}>
            {items.map((item, idx) =>
              item === "separator" ? (
                <div key={`sep-${idx}`} className="cowork-action-sheet-sep" role="separator" />
              ) : (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  className="cowork-action-sheet-item"
                  data-danger={item.danger ? "" : undefined}
                  onClick={() => {
                    sheetRef.current?.close();
                    item.onSelect();
                  }}
                >
                  {item.icon ? <Icon name={item.icon} size={17} /> : null}
                  <span className="cowork-action-sheet-item-label">{item.label}</span>
                </button>
              ),
            )}
          </div>
        </BottomSheet>
      ) : (
        <Popover
          id={popoverId}
          label={label}
          className="cowork-popover-menu cowork-popover-menu--end"
          onToggle={(e) => {
            const ev = e.nativeEvent as ToggleEvent;
            setOpen(ev.newState === "open");
          }}
        >
          <div className="cowork-popover-menu-list" role="menu" aria-label={label}>
            {items.map((item, idx) =>
              item === "separator" ? (
                <div key={`sep-${idx}`} className="cowork-popover-menu-sep" role="separator" />
              ) : (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  className="cowork-popover-menu-item"
                  data-danger={item.danger ? "" : undefined}
                  onClick={() => {
                    closePopoverById(popoverId);
                    item.onSelect();
                  }}
                >
                  {item.icon ? <Icon name={item.icon} size={14} /> : null}
                  <span className="cowork-popover-menu-item-label">{item.label}</span>
                </button>
              ),
            )}
          </div>
        </Popover>
      )}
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
    <div className="cowork-bulk-dock" role="toolbar" aria-label="선택 항목 일괄 작업">
      <span className="cowork-bulk-dock-count">{count}개 선택됨</span>
      {normalActions.length > 0 ? <span className="cowork-bulk-dock-sep" aria-hidden="true" /> : null}
      {normalActions.map((action) => (
        <button
          key={action.id}
          type="button"
          className="cowork-bulk-dock-btn"
          disabled={action.disabled || action.loading}
          onClick={action.onClick}
        >
          {action.icon ? <Icon name={action.icon} size={14} /> : null}
          <span>{action.label}</span>
        </button>
      ))}
      {dangerActions.length > 0 ? <span className="cowork-bulk-dock-sep" aria-hidden="true" /> : null}
      {dangerActions.map((action) => (
        <button
          key={action.id}
          type="button"
          className="cowork-bulk-dock-btn"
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
        className="cowork-bulk-dock-close"
        aria-label="선택 해제"
        onClick={onClear}
      >
        <Icon name="close" size={13} />
      </button>
    </div>
  );
}

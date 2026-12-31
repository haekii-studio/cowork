import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Badge, ModalDialog, Spinner, TextField } from "@haekii-studio/ui-react";
import { useCommandSearch, type SearchResultItem } from "@/shared/lib/use-command-search";
import { suppressNextOverlayBack, useOverlayBackClose } from "@/shared/platform/overlay-back-stack";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";

interface CommandSearchModalProps {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
}

export function CommandSearchModal({ open, isAdmin, onClose }: CommandSearchModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const { results, grouped, isFetching } = useCommandSearch({
    enabled: open,
    isAdmin,
    query,
  });

  const clampedIndex = results.length === 0 ? 0 : Math.min(activeIndex, results.length - 1);
  const activeOptionId = results[clampedIndex] ? `cowork-cmd-opt-${clampedIndex}` : undefined;

  const handleDialogClose = () => {
    setQuery("");
    setActiveIndex(0);
    onClose();
  };

  useOverlayBackClose(open, handleDialogClose);

  const runSelection = async (item: SearchResultItem) => {
    suppressNextOverlayBack();
    handleDialogClose();
    await item.onSelect();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev + 1) % results.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
      }
    } else if (e.key === "Enter") {
      const target = results[clampedIndex];
      if (target) {
        e.preventDefault();
        void runSelection(target);
      }
    }
  };

  return (
    <ModalDialog
      id="cowork-command-search"
      ref={dialogRef}
      size="l"
      placement="top"
      label="빠른 검색 및 이동"
      onClose={handleDialogClose}
      className="cowork-cmd-dialog"
    >
      <div className="cowork-cmd-shell">
        <div className="cowork-cmd-input-row">
          <TextField
            ref={inputRef}
            variant="filled"
            size="l"
            role="combobox"
            aria-label="통합 검색"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls="cowork-cmd-listbox"
            aria-activedescendant={activeOptionId}
            placeholder="메뉴, 대화방, 회사 지식, 스킬·도구 검색..."
            start={<Icon name="search" size={18} />}
            end={
              isFetching ? (
                <Spinner size="s" label="검색 중" />
              ) : (
                <kbd className="cowork-kbd">ESC</kbd>
              )
            }
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
          />
        </div>

        <div className="cowork-cmd-viewport">
          <div id="cowork-cmd-listbox" className="cowork-cmd-results" role="listbox" aria-label="검색 결과">
            {results.length === 0 ? (
              <div className="cowork-cmd-empty">
                <CoworkEmptyState
                  kind="search"
                  size="s"
                  layout="compact"
                  title="일치하는 항목이 없습니다"
                  description="다른 검색어나 지식 ID로 찾아보세요."
                />
              </div>
            ) : (
              grouped.map(([groupName, entries]) => (
                <div key={groupName} className="cowork-cmd-group">
                  <div className="cowork-cmd-group-label">{groupName}</div>
                  {entries.map(({ item, idx }) => {
                    const isActive = idx === clampedIndex;
                    return (
                      <button
                        key={item.id}
                        id={`cowork-cmd-opt-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        className="cowork-cmd-item"
                        data-active={isActive ? "" : undefined}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => void runSelection(item)}
                      >
                        <span className="cowork-cmd-item-icon">
                          <Icon
                            name={item.icon}
                            variant={isActive ? "duotone" : "linear"}
                            size={16}
                          />
                        </span>
                        <span className="cowork-cmd-item-text">
                          <span className="cowork-cmd-item-title">{item.title}</span>
                          {item.subtitle ? (
                            <span className="cowork-cmd-item-sub">{item.subtitle}</span>
                          ) : null}
                        </span>
                        {item.badge ? (
                          <Badge variant="outlined" size="xs">
                            {item.badge}
                          </Badge>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="cowork-cmd-footer">
          <span>
            <kbd className="cowork-kbd">↑</kbd> <kbd className="cowork-kbd">↓</kbd> 이동
          </span>
          <span>
            <kbd className="cowork-kbd">↵</kbd> 열기
          </span>
          <span>
            <kbd className="cowork-kbd">Ctrl+K</kbd> 언제든 호출
          </span>
        </div>
      </div>
    </ModalDialog>
  );
}

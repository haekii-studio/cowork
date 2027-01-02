import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Badge, ModalDialog, Spinner, TextField } from "@haekii-studio/ui-react";
import { useCommandSearch, type SearchResultItem } from "@/shared/lib/use-command-search";
import { suppressNextOverlayBack, useOverlayBackClose } from "@/shared/platform/overlay-back-stack";
import { FellowEmptyState } from "@/shared/ui/fellow-empty-state";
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
  const activeOptionId = results[clampedIndex] ? `fellow-cmd-opt-${clampedIndex}` : undefined;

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
      id="fellow-command-search"
      ref={dialogRef}
      size="l"
      placement="top"
      label="빠른 검색 및 이동"
      onClose={handleDialogClose}
      className="fellow-cmd-dialog"
    >
      <div className="fellow-cmd-shell">
        <div className="fellow-cmd-input-row">
          <TextField
            ref={inputRef}
            variant="filled"
            size="l"
            role="combobox"
            aria-label="통합 검색"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls="fellow-cmd-listbox"
            aria-activedescendant={activeOptionId}
            placeholder="메뉴, 대화방, 회사 지식, 스킬·도구 검색..."
            start={<Icon name="search" size={18} />}
            end={
              isFetching ? (
                <Spinner size="s" label="검색 중" />
              ) : (
                <kbd className="fellow-kbd">ESC</kbd>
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

        <div className="fellow-cmd-viewport">
          <div id="fellow-cmd-listbox" className="fellow-cmd-results" role="listbox" aria-label="검색 결과">
            {results.length === 0 ? (
              <div className="fellow-cmd-empty">
                <FellowEmptyState
                  kind="search"
                  size="s"
                  layout="compact"
                  title="일치하는 항목이 없습니다"
                  description="다른 검색어나 지식 ID로 찾아보세요."
                />
              </div>
            ) : (
              grouped.map(([groupName, entries]) => (
                <div key={groupName} className="fellow-cmd-group">
                  <div className="fellow-cmd-group-label">{groupName}</div>
                  {entries.map(({ item, idx }) => {
                    const isActive = idx === clampedIndex;
                    return (
                      <button
                        key={item.id}
                        id={`fellow-cmd-opt-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        className="fellow-cmd-item"
                        data-active={isActive ? "" : undefined}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => void runSelection(item)}
                      >
                        <span className="fellow-cmd-item-icon">
                          <Icon
                            name={item.icon}
                            variant={isActive ? "duotone" : "linear"}
                            size={16}
                          />
                        </span>
                        <span className="fellow-cmd-item-text">
                          <span className="fellow-cmd-item-title">{item.title}</span>
                          {item.subtitle ? (
                            <span className="fellow-cmd-item-sub">{item.subtitle}</span>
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

        <div className="fellow-cmd-footer">
          <span>
            <kbd className="fellow-kbd">↑</kbd> <kbd className="fellow-kbd">↓</kbd> 이동
          </span>
          <span>
            <kbd className="fellow-kbd">↵</kbd> 열기
          </span>
          <span>
            <kbd className="fellow-kbd">Ctrl+K</kbd> 언제든 호출
          </span>
        </div>
      </div>
    </ModalDialog>
  );
}

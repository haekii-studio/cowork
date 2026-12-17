import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Badge, ModalDialog, Spinner, TextField } from "@haekii-studio/ui-react";
import { Icon, type IconName } from "@haekii-studio/ui-react/icons";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { CATALOG_TYPE_LABELS, ONTOLOGY_STATUS_LABELS } from "@/shared/ui/status-badge";
import { getSearchableNavItems, type DenNavPath } from "./nav";

interface CommandSearchModalProps {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
}

interface SearchResultItem {
  id: string;
  group: "메뉴" | "지식 허브" | "마켓스토어";
  title: string;
  subtitle?: string;
  badge?: string;
  icon: IconName;
  onSelect: () => Promise<void>;
}

export function CommandSearchModal({ open, isAdmin, onClose }: CommandSearchModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const trimmed = query.trim();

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

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!open || !viewport || !content) return;

    let rafId = 0;
    const syncHeight = () => {
      const maxHeight = Math.min(window.innerHeight * 0.56, 420);
      const nextHeight = Math.min(Math.max(content.scrollHeight, 220), maxHeight);
      viewport.style.height = `${Math.ceil(nextHeight)}px`;
    };

    viewport.removeAttribute("data-animated");
    syncHeight();
    rafId = requestAnimationFrame(() => {
      viewport.setAttribute("data-animated", "");
    });

    const observer = new ResizeObserver(syncHeight);
    observer.observe(content);
    window.addEventListener("resize", syncHeight);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener("resize", syncHeight);
      viewport.removeAttribute("data-animated");
      viewport.style.height = "";
    };
  }, [open]);

  const ontologyQuery = useQuery({
    queryKey: denQueryKeys.ontologyList({ q: trimmed || undefined, size: 6 }),
    queryFn: () => denApi.ontology.list({ q: trimmed || undefined, size: 6 }),
    enabled: open,
  });

  const catalogQuery = useQuery({
    queryKey: denQueryKeys.catalogList({ q: trimmed || undefined, size: 6 }),
    queryFn: () => denApi.catalog.list({ q: trimmed || undefined, size: 6 }),
    enabled: open,
  });

  const navItems = useMemo(() => getSearchableNavItems(isAdmin), [isAdmin]);

  const results = useMemo<SearchResultItem[]>(() => {
    const lower = trimmed.toLowerCase();
    const list: SearchResultItem[] = [];

    for (const item of navItems) {
      if (
        !lower ||
        item.label.toLowerCase().includes(lower) ||
        (item.description?.toLowerCase().includes(lower) ?? false) ||
        item.to.toLowerCase().includes(lower)
      ) {
        list.push({
          id: `nav:${item.to}`,
          group: "메뉴",
          title: item.label,
          subtitle: item.description,
          badge: item.adminOnly ? "관리" : undefined,
          icon: item.icon,
          onSelect: async () => {
            await navigate({ to: item.to as DenNavPath });
          },
        });
      }
    }

    for (const entity of ontologyQuery.data?.items ?? []) {
      list.push({
        id: `ont:${entity.id}`,
        group: "지식 허브",
        title: entity.title,
        subtitle: entity.entityKey,
        badge: ONTOLOGY_STATUS_LABELS[entity.status],
        icon: "layers",
        onSelect: async () => {
          await navigate({
            to: "/ontology/$entityKey",
            params: { entityKey: entity.entityKey },
          });
        },
      });
    }

    for (const asset of catalogQuery.data?.items ?? []) {
      list.push({
        id: `cat:${asset.id}`,
        group: "마켓스토어",
        title: asset.title,
        subtitle: asset.canonicalKey,
        badge: CATALOG_TYPE_LABELS[asset.itemType],
        icon: "shapes",
        onSelect: async () => {
          await navigate({
            to: "/catalog/$itemType/$slug",
            params: { itemType: asset.itemType, slug: asset.slug },
          });
        },
      });
    }

    return list;
  }, [trimmed, navItems, ontologyQuery.data, catalogQuery.data, navigate]);

  const clampedIndex = results.length === 0 ? 0 : Math.min(activeIndex, results.length - 1);

  const handleDialogClose = () => {
    setQuery("");
    setActiveIndex(0);
    onClose();
  };

  const runSelection = async (item: SearchResultItem) => {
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

  const grouped = useMemo(() => {
    const map = new Map<SearchResultItem["group"], Array<{ item: SearchResultItem; idx: number }>>();
    results.forEach((item, idx) => {
      const bucket = map.get(item.group) ?? [];
      bucket.push({ item, idx });
      map.set(item.group, bucket);
    });
    return Array.from(map.entries());
  }, [results]);

  return (
    <ModalDialog
      id="den-command-search"
      ref={dialogRef}
      size="l"
      placement="top"
      label="빠른 검색 및 이동"
      onClose={handleDialogClose}
      className="den-cmd-dialog"
    >
      <div className="den-cmd-shell">
        <div className="den-cmd-input-row">
          <TextField
            ref={inputRef}
            variant="filled"
            size="l"
            aria-label="통합 검색"
            placeholder="메뉴, 회사 지식, 스킬·도구 검색..."
            start={<Icon name="search" size={18} />}
            end={
              ontologyQuery.isFetching || catalogQuery.isFetching ? (
                <Spinner size="s" label="검색 중" />
              ) : (
                <kbd className="den-kbd">ESC</kbd>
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

        <div ref={viewportRef} className="den-cmd-viewport">
          <div ref={contentRef} className="den-cmd-results" role="listbox" aria-label="검색 결과">
            {results.length === 0 ? (
              <div className="den-cmd-empty">
                <DenEmptyState
                  kind="search"
                  size="s"
                  title="일치하는 항목이 없습니다"
                  description="다른 검색어나 지식 ID로 찾아보세요."
                />
              </div>
            ) : (
              grouped.map(([groupName, entries]) => (
                <div key={groupName} className="den-cmd-group">
                  <div className="den-cmd-group-label">{groupName}</div>
                  {entries.map(({ item, idx }) => {
                    const isActive = idx === clampedIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        className="den-cmd-item"
                        data-active={isActive ? "" : undefined}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => void runSelection(item)}
                      >
                        <span className="den-cmd-item-icon">
                          <Icon
                            name={item.icon}
                            variant={isActive ? "duotone" : "linear"}
                            size={16}
                          />
                        </span>
                        <span className="den-cmd-item-text">
                          <span className="den-cmd-item-title">{item.title}</span>
                          {item.subtitle ? (
                            <span className="den-cmd-item-sub">{item.subtitle}</span>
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

        <div className="den-cmd-footer">
          <span>
            <kbd className="den-kbd">↑</kbd> <kbd className="den-kbd">↓</kbd> 이동
          </span>
          <span>
            <kbd className="den-kbd">↵</kbd> 열기
          </span>
          <span>
            <kbd className="den-kbd">Ctrl+K</kbd> 언제든 호출
          </span>
        </div>
      </div>
    </ModalDialog>
  );
}

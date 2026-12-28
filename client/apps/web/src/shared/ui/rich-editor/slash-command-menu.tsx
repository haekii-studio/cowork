import { useEffect, useRef } from "react";
import type { Editor } from "@tiptap/core";
import type { IconName } from "@/shared/config/icons";
import { Icon } from "@/shared/ui/icon";

export type SlashCommandGroup = "action" | "block" | "knowledge";

export interface SlashCommandItem {
  id: string;
  group: SlashCommandGroup;
  label: string;
  description: string;
  keywords: readonly string[];
  icon: IconName;
  badge?: string;
  run: (editor: Editor) => void;
}

const GROUP_LABELS: Record<SlashCommandGroup, string> = {
  action: "빠른 작업",
  block: "서식 블록",
  knowledge: "온톨로지 지식 참조",
};

/**
 * 문서 에디터와 채팅 입력창이 공통으로 쓰는 '/' 서식 블록 명령어 세트입니다.
 */
export function buildBlockSlashCommands(): SlashCommandItem[] {
  return [
    {
      id: "block-h2",
      group: "block",
      label: "제목 2",
      description: "큰 섹션 제목을 삽입합니다",
      keywords: ["제목", "헤딩", "h2", "heading", "title"],
      icon: "heading",
      badge: "H2",
      run: (editor) => {
        editor.chain().focus().toggleHeading({ level: 2 }).run();
      },
    },
    {
      id: "block-h3",
      group: "block",
      label: "제목 3",
      description: "소제목을 삽입합니다",
      keywords: ["소제목", "제목3", "h3", "subheading"],
      icon: "heading",
      badge: "H3",
      run: (editor) => {
        editor.chain().focus().toggleHeading({ level: 3 }).run();
      },
    },
    {
      id: "block-task",
      group: "block",
      label: "체크리스트",
      description: "완료 표시가 가능한 할 일 목록",
      keywords: ["체크", "체크리스트", "할일", "todo", "task", "check"],
      icon: "list-check",
      badge: "[ ]",
      run: (editor) => {
        editor.chain().focus().toggleTaskList().run();
      },
    },
    {
      id: "block-bullet",
      group: "block",
      label: "글머리 목록",
      description: "기호로 항목을 정리합니다",
      keywords: ["목록", "글머리", "리스트", "bullet", "ul", "list"],
      icon: "list-bullet",
      run: (editor) => {
        editor.chain().focus().toggleBulletList().run();
      },
    },
    {
      id: "block-ordered",
      group: "block",
      label: "번호 목록",
      description: "순서가 있는 목록을 만듭니다",
      keywords: ["번호", "순서", "숫자", "ordered", "ol", "number"],
      icon: "list-ordered",
      run: (editor) => {
        editor.chain().focus().toggleOrderedList().run();
      },
    },
    {
      id: "block-quote",
      group: "block",
      label: "인용구",
      description: "강조할 문장이나 메모를 인용합니다",
      keywords: ["인용", "인용구", "quote", "blockquote"],
      icon: "quote",
      run: (editor) => {
        editor.chain().focus().toggleBlockquote().run();
      },
    },
    {
      id: "block-code",
      group: "block",
      label: "코드 블록",
      description: "구문 강조 코드 블록을 삽입합니다",
      keywords: ["코드", "소스", "code", "snippet", "pre"],
      icon: "code",
      badge: "</>",
      run: (editor) => {
        editor.chain().focus().toggleCodeBlock().run();
      },
    },
    {
      id: "block-table",
      group: "block",
      label: "표 (3×3)",
      description: "헤더가 있는 3×3 표를 삽입합니다",
      keywords: ["표", "테이블", "table", "grid"],
      icon: "grid",
      run: (editor) => {
        editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
      },
    },
    {
      id: "block-hr",
      group: "block",
      label: "구분선",
      description: "문단 사이에 가로 구분선을 넣습니다",
      keywords: ["구분선", "선", "가로선", "hr", "divider", "line"],
      icon: "divider",
      run: (editor) => {
        editor.chain().focus().setHorizontalRule().run();
      },
    },
  ];
}

export function filterSlashCommands(
  items: readonly SlashCommandItem[],
  query: string,
  maxItems = 12,
): SlashCommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    // 쿼리가 비어 있을 때는 빠른 작업 + 핵심 서식 블록 + 상위 온톨로지 지식 3건을 균형 있게 노출합니다.
    const actions = items.filter((i) => i.group === "action");
    const blocks = items.filter((i) => i.group === "block");
    const knowledge = items.filter((i) => i.group === "knowledge").slice(0, 3);
    return [...actions, ...blocks, ...knowledge].slice(0, maxItems);
  }
  return items
    .filter((item) => {
      if (item.label.toLowerCase().includes(q)) return true;
      if (item.description.toLowerCase().includes(q)) return true;
      return item.keywords.some((kw) => kw.toLowerCase().includes(q));
    })
    .slice(0, maxItems);
}

export interface SlashPopupAnchor {
  top: number;
  left: number;
  placement: "above" | "below";
  maxHeight?: number;
}

interface SlashCommandPopupProps {
  items: readonly SlashCommandItem[];
  activeIndex: number;
  query: string;
  placement?: "above" | "below";
  anchor?: SlashPopupAnchor;
  onSelect: (item: SlashCommandItem) => void;
  onHoverIndex?: (index: number) => void;
}

/**
 * '/' 입력 시 열리는 공용 슬래시 명령 팔레트입니다.
 */
export function SlashCommandPopup({
  items,
  activeIndex,
  query,
  placement = "above",
  anchor,
  onSelect,
  onHoverIndex,
}: SlashCommandPopupProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const resolvedPlacement = anchor ? anchor.placement : placement;
  const anchorStyle = anchor
    ? {
        top: `${anchor.top}px`,
        left: `${anchor.left}px`,
        ...(anchor.maxHeight ? { maxHeight: `${anchor.maxHeight}px` } : {}),
      }
    : undefined;

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>("[data-active]");
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  if (items.length === 0) {
    return (
      <div
        className="cowork-slash-popup"
        data-placement={resolvedPlacement}
        data-anchored={anchor ? "" : undefined}
        style={anchorStyle}
        role="listbox"
        aria-label="슬래시 명령어"
      >
        <div className="cowork-slash-empty">
          &lsquo;/{query}&rsquo;와 일치하는 명령어가 없습니다.
        </div>
      </div>
    );
  }

  return (
    <div
      ref={listRef}
      className="cowork-slash-popup"
      data-placement={resolvedPlacement}
      data-anchored={anchor ? "" : undefined}
      style={anchorStyle}
      role="listbox"
      aria-label="슬래시 명령어"
    >
      {items.map((item, idx) => {
        const showGroupHeader = idx === 0 || items[idx - 1]?.group !== item.group;
        return (
          <div key={item.id} className="cowork-slash-entry">
            {showGroupHeader ? (
              <div className="cowork-slash-group-head">{GROUP_LABELS[item.group]}</div>
            ) : null}
            <button
              type="button"
              role="option"
              aria-selected={idx === activeIndex}
              className="cowork-slash-item"
              data-active={idx === activeIndex ? "" : undefined}
              onMouseEnter={() => onHoverIndex?.(idx)}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(item);
              }}
            >
              <span className="cowork-slash-item-icon" aria-hidden="true">
                <Icon name={item.icon} size={15} />
              </span>
              <span className="cowork-slash-item-text">
                <span className="cowork-slash-item-label">{item.label}</span>
                <span className="cowork-slash-item-desc">{item.description}</span>
              </span>
              {item.badge ? (
                <span className="cowork-slash-item-badge">{item.badge}</span>
              ) : null}
            </button>
          </div>
        );
      })}
    </div>
  );
}

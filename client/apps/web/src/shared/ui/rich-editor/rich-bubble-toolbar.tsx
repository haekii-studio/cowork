import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import { Icon } from "@/shared/ui/icon";
import { normalizeLinkUrl } from "./editor-utils";

interface InlineLinkBarProps {
  editor: Editor;
  onDone: () => void;
}

/**
 * window.prompt() 대신 툴바·버블 안에서 바로 URL을 입력·해제하는 인라인 링크 편집기입니다.
 */
export function InlineLinkBar({ editor, onDone }: InlineLinkBarProps) {
  const existingHref = String(editor.getAttributes("link").href ?? "");
  const [url, setUrl] = useState(existingHref);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const apply = () => {
    const trimmed = url.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      onDone();
      return;
    }
    const normalized = normalizeLinkUrl(trimmed);
    if (!normalized) return;
    editor.chain().focus().extendMarkRange("link").setLink({ href: normalized }).run();
    onDone();
  };

  return (
    <div
      className="cowork-link-inline-bar"
      role="dialog"
      aria-label="링크 주소 입력"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <Icon name="link" size={14} />
      <input
        ref={inputRef}
        type="url"
        inputMode="url"
        className="cowork-link-inline-input"
        placeholder="https://..."
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            apply();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            editor.commands.focus();
            onDone();
          }
        }}
      />
      <button type="button" className="cowork-link-inline-apply" onClick={apply}>
        적용
      </button>
      {existingHref ? (
        <button
          type="button"
          className="cowork-link-inline-remove"
          aria-label="링크 제거"
          title="링크 제거"
          onClick={() => {
            editor.chain().focus().extendMarkRange("link").unsetLink().run();
            onDone();
          }}
        >
          <Icon name="trash" size={13} />
        </button>
      ) : null}
      <button
        type="button"
        className="cowork-link-inline-remove"
        aria-label="닫기"
        onClick={() => {
          editor.commands.focus();
          onDone();
        }}
      >
        <Icon name="close" size={13} />
      </button>
    </div>
  );
}

interface RichBubbleToolbarProps {
  editor: Editor | null;
  containerRef: RefObject<HTMLElement | null>;
  /** 상단 서식 툴바와 겹칠 때 회피 방향: 채팅은 컨테이너 위로, 문서는 선택 아래로 배치 */
  overlapFallback?: "above-container" | "below-selection";
}

interface BubbleCoords {
  top: number;
  left: number;
  below: boolean;
}

/**
 * 텍스트를 드래그해 선택하면 선택 영역 바로 위에 뜨는 호호코워크급 플로팅 서식 버블 툴바입니다.
 * 데스크탑과 모바일(390px) 모두 컨테이너 경계 안으로 자동 클램핑됩니다.
 */
export function RichBubbleToolbar({
  editor,
  containerRef,
  overlapFallback = "below-selection",
}: RichBubbleToolbarProps) {
  const [coords, setCoords] = useState<BubbleCoords | null>(null);
  const [editingLink, setEditingLink] = useState(false);
  const [, setTick] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);

  const recompute = useCallback(() => {
    if (!editor || !editor.isEditable || !containerRef.current) {
      setCoords(null);
      setEditingLink(false);
      return;
    }
    const { selection } = editor.state;
    if (selection.empty || editor.isActive("codeBlock")) {
      setCoords(null);
      setEditingLink(false);
      return;
    }
    const selectedText = editor.state.doc.textBetween(selection.from, selection.to, " ");
    if (!selectedText.trim()) {
      setCoords(null);
      return;
    }

    try {
      const start = editor.view.coordsAtPos(selection.from);
      const end = editor.view.coordsAtPos(selection.to);
      const containerRect = containerRef.current.getBoundingClientRect();
      if (containerRect.width <= 0) {
        setCoords(null);
        return;
      }

      const midX = (start.left + end.right) / 2 - containerRect.left;
      const estimatedWidth = barRef.current?.offsetWidth ?? 268;
      const half = estimatedWidth / 2;
      const clampedLeft = Math.max(
        half + 8,
        Math.min(containerRect.width - half - 8, midX),
      );
      const topRel = Math.min(start.top, end.top) - containerRect.top;
      const bottomRel = Math.max(start.bottom, end.bottom) - containerRect.top;
      const topBar = containerRef.current.querySelector<HTMLElement>(
        ".cowork-rich-toolbar, .cowork-composer-format-bar",
      );
      const topClearance = topBar
        ? topBar.getBoundingClientRect().bottom - containerRect.top
        : 0;
      const wouldCollideTop = topRel - topClearance < 46;

      if (wouldCollideTop && overlapFallback === "above-container") {
        setCoords({
          top: -8,
          left: clampedLeft,
          below: false,
        });
      } else if (wouldCollideTop) {
        setCoords({
          top: bottomRel + 8,
          left: clampedLeft,
          below: true,
        });
      } else {
        setCoords({
          top: topRel - 8,
          left: clampedLeft,
          below: false,
        });
      }
    } catch {
      setCoords(null);
    }
  }, [editor, containerRef, overlapFallback]);

  useEffect(() => {
    if (!editor) return;
    const handleUpdate = () => {
      setTick((t) => t + 1);
      recompute();
    };
    const handleBlur = ({ event }: { event: FocusEvent }) => {
      const nextTarget = event.relatedTarget as globalThis.Node | null;
      if (nextTarget && barRef.current?.contains(nextTarget)) {
        return;
      }
      setCoords(null);
      setEditingLink(false);
    };

    editor.on("selectionUpdate", handleUpdate);
    editor.on("transaction", handleUpdate);
    editor.on("blur", handleBlur);
    window.addEventListener("resize", recompute);
    return () => {
      editor.off("selectionUpdate", handleUpdate);
      editor.off("transaction", handleUpdate);
      editor.off("blur", handleBlur);
      window.removeEventListener("resize", recompute);
    };
  }, [editor, recompute]);

  if (!editor || !coords) return null;

  return (
    <div
      ref={barRef}
      className="cowork-bubble-toolbar"
      role="toolbar"
      aria-label="선택 텍스트 서식"
      data-placement={coords.below ? "below" : "above"}
      style={{
        top: `${coords.top}px`,
        left: `${coords.left}px`,
      }}
      onMouseDown={(e) => {
        if (!editingLink) e.preventDefault();
      }}
    >
      {editingLink ? (
        <InlineLinkBar editor={editor} onDone={() => setEditingLink(false)} />
      ) : (
        <>
          <button
            type="button"
            className="cowork-bubble-btn"
            data-active={editor.isActive("bold") ? "" : undefined}
            aria-label="굵게"
            title="굵게 (Ctrl+B)"
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <Icon name="bold" size={14} />
          </button>
          <button
            type="button"
            className="cowork-bubble-btn"
            data-active={editor.isActive("italic") ? "" : undefined}
            aria-label="기울임"
            title="기울임 (Ctrl+I)"
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <Icon name="italic" size={14} />
          </button>
          <button
            type="button"
            className="cowork-bubble-btn"
            data-active={editor.isActive("underline") ? "" : undefined}
            aria-label="밑줄"
            title="밑줄 (Ctrl+U)"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            <Icon name="underline" size={14} />
          </button>
          <button
            type="button"
            className="cowork-bubble-btn"
            data-active={editor.isActive("strike") ? "" : undefined}
            aria-label="취소선"
            title="취소선"
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <Icon name="strikethrough" size={14} />
          </button>
          <button
            type="button"
            className="cowork-bubble-btn"
            data-active={editor.isActive("highlight") ? "" : undefined}
            aria-label="형광펜 강조"
            title="형광펜 강조"
            onClick={() => editor.chain().focus().toggleHighlight().run()}
          >
            <Icon name="highlight" size={14} />
          </button>
          <button
            type="button"
            className="cowork-bubble-btn"
            data-active={editor.isActive("code") ? "" : undefined}
            aria-label="인라인 코드"
            title="인라인 코드"
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            <Icon name="code" size={14} />
          </button>
          <span className="cowork-bubble-sep" aria-hidden="true" />
          <button
            type="button"
            className="cowork-bubble-btn"
            data-active={editor.isActive("link") ? "" : undefined}
            aria-label="링크"
            title="링크 삽입"
            onClick={() => setEditingLink(true)}
          >
            <Icon name="link" size={14} />
          </button>
        </>
      )}
    </div>
  );
}

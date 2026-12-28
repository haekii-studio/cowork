import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import Highlight from "@tiptap/extension-highlight";
import LinkExtension from "@tiptap/extension-link";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import { Icon } from "@/shared/ui/icon";
import {
  denLowlight,
  plainOrHtmlToEditorContent,
  tiptapDocToMarkdown,
} from "./editor-utils";
import { InlineLinkBar, RichBubbleToolbar } from "./rich-bubble-toolbar";
import {
  buildBlockSlashCommands,
  filterSlashCommands,
  SlashCommandPopup,
  type SlashCommandItem,
  type SlashPopupAnchor,
} from "./slash-command-menu";

interface CoworkRichDocumentProps {
  value: string;
  editable?: boolean;
  placeholder?: string;
  onChangeHtml?: (html: string) => void;
  onChangeMarkdown?: (markdown: string) => void;
  minHeight?: number;
}

interface ActiveSlash {
  query: string;
  from: number;
  to: number;
}

/**
 * 온톨로지 상세 문서 · 피드 게시물 · 마켓 가이드 편집에 쓰는 Tiptap 3 공용 리치 문서 에디터입니다.
 * 상단 풀 서식 툴바, 텍스트 선택 플로팅 버블, '/' 슬래시 명령 팔레트, 인라인 링크 편집을 통합 제공합니다.
 */
export function CoworkRichDocument({
  value,
  editable = false,
  placeholder = "내용을 입력하세요. '/'를 입력해 제목, 체크리스트, 표, 코드 블록을 바로 삽입할 수 있습니다...",
  onChangeHtml,
  onChangeMarkdown,
  minHeight = 200,
}: CoworkRichDocumentProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string>(value);

  const [linkBarOpen, setLinkBarOpen] = useState(false);
  const [slash, setSlash] = useState<ActiveSlash | null>(null);
  const [slashIdx, setSlashIdx] = useState(0);
  const [slashAnchor, setSlashAnchor] = useState<SlashPopupAnchor | null>(null);

  const slashRef = useRef<ActiveSlash | null>(null);
  const slashItemsRef = useRef<SlashCommandItem[]>([]);
  const slashIdxRef = useRef(0);
  const applySlashRef = useRef<(item: SlashCommandItem) => void>(() => undefined);

  const allBlockCommands = useMemo(() => buildBlockSlashCommands(), []);

  const filteredSlashItems = useMemo(() => {
    if (!slash) return [];
    return filterSlashCommands(allBlockCommands, slash.query, 10);
  }, [slash, allBlockCommands]);

  const safeSlashIdx =
    filteredSlashItems.length > 0 ? Math.min(slashIdx, filteredSlashItems.length - 1) : 0;

  useEffect(() => {
    slashRef.current = slash;
    slashItemsRef.current = filteredSlashItems;
    slashIdxRef.current = safeSlashIdx;
  }, [slash, filteredSlashItems, safeSlashIdx]);

  const editor = useEditor({
    editable,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: false,
        link: false,
      }),
      Highlight.configure({
        multicolor: false,
      }),
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
      CodeBlockLowlight.configure({
        lowlight: denLowlight,
      }),
      LinkExtension.configure({
        openOnClick: !editable,
        autolink: true,
        HTMLAttributes: {
          rel: "noopener noreferrer",
          target: "_blank",
        },
      }),
      TableKit.configure({
        table: { resizable: false },
      }),
      Placeholder.configure({
        placeholder,
      }),
    ],
    content: plainOrHtmlToEditorContent(value),
    editorProps: {
      handleKeyDown: (_view, event) => {
        const active = slashRef.current;
        if (!active) return false;
        const list = slashItemsRef.current;

        if (event.key === "Escape") {
          event.preventDefault();
          setSlash(null);
          return true;
        }
        if (list.length > 0) {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setSlashIdx((i) => (i + 1) % list.length);
            return true;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setSlashIdx((i) => (i - 1 + list.length) % list.length);
            return true;
          }
          if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            const chosen = list[slashIdxRef.current] ?? list[0];
            if (chosen) applySlashRef.current(chosen);
            return true;
          }
        }
        return false;
      },
    },
    onUpdate: ({ editor: instance }) => {
      if (onChangeMarkdown) {
        const md = tiptapDocToMarkdown(instance.getJSON());
        lastEmittedRef.current = md;
        onChangeMarkdown(md);
      }
      if (onChangeHtml) {
        const html = instance.getHTML();
        if (!onChangeMarkdown) {
          lastEmittedRef.current = html;
        }
        onChangeHtml(html);
      }
      detectSlash(instance);
    },
    onSelectionUpdate: ({ editor: instance }) => {
      detectSlash(instance);
    },
  });

  const detectSlash = useCallback(
    (instance: NonNullable<typeof editor>) => {
      if (!instance.isEditable) {
        setSlash(null);
        return;
      }
      const { state } = instance;
      const { from, empty } = state.selection;
      if (!empty || instance.isActive("codeBlock")) {
        setSlash(null);
        return;
      }
      const $from = state.selection.$from;
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0");
      const match = /(?:^|\s)\/([^\s/]{0,24})$/.exec(textBefore);
      if (!match) {
        setSlash(null);
        return;
      }
      const query = match[1] ?? "";
      setSlash({
        query,
        from: from - (1 + query.length),
        to: from,
      });
      setSlashIdx(0);
    },
    [],
  );

  const applySlash = useCallback(
    (item: SlashCommandItem) => {
      if (!editor || !slashRef.current) return;
      const { from, to } = slashRef.current;
      editor.chain().focus().deleteRange({ from, to }).run();
      setSlash(null);
      item.run(editor);
    },
    [editor],
  );

  useEffect(() => {
    applySlashRef.current = applySlash;
  }, [applySlash]);

  useEffect(() => {
    if (!editor || !slash) return;
    const recomputeAnchor = () => {
      const shell = shellRef.current;
      if (!shell) return;
      try {
        const caret = editor.view.coordsAtPos(slash.from);
        const shellRect = shell.getBoundingClientRect();
        if (shellRect.width <= 0) return;

        let boundTop = 0;
        let boundBottom = window.innerHeight;
        for (let p = shell.parentElement; p; p = p.parentElement) {
          const oy = getComputedStyle(p).overflowY;
          if (oy === "auto" || oy === "scroll") {
            const pr = p.getBoundingClientRect();
            boundTop = Math.max(boundTop, pr.top);
            boundBottom = Math.min(boundBottom, pr.bottom);
            break;
          }
        }

        const popupW = Math.min(320, Math.max(220, shellRect.width - 16));
        const left = Math.max(
          8,
          Math.min(shellRect.width - popupW - 8, caret.left - shellRect.left),
        );
        const spaceBelow = boundBottom - caret.bottom - 10;
        const spaceAbove = caret.top - boundTop - 10;
        const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
        const top = openAbove
          ? caret.top - shellRect.top - 6
          : caret.bottom - shellRect.top + 6;
        const maxHeight = Math.max(132, Math.min(240, openAbove ? spaceAbove : spaceBelow));
        setSlashAnchor({
          top,
          left,
          placement: openAbove ? "above" : "below",
          maxHeight,
        });
      } catch {
        setSlashAnchor(null);
      }
    };

    const rafId = requestAnimationFrame(recomputeAnchor);
    window.addEventListener("resize", recomputeAnchor);
    window.addEventListener("scroll", recomputeAnchor, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", recomputeAnchor);
      window.removeEventListener("scroll", recomputeAnchor, { capture: true });
    };
  }, [editor, slash]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    if (!editor) return;
    if (value === lastEmittedRef.current) return;
    lastEmittedRef.current = value;
    const nextHtml = plainOrHtmlToEditorContent(value);
    if (editor.getHTML() !== nextHtml) {
      editor.commands.setContent(nextHtml, { emitUpdate: false });
    }
  }, [editor, value]);

  if (!editor) {
    return null;
  }

  const inTable = editor.isActive("table");

  return (
    <div ref={shellRef} className="cowork-rich-doc" data-editable={editable ? "" : undefined}>
      {editable ? (
        <div className="cowork-rich-toolbar" role="toolbar" aria-label="문서 서식 도구">
          {linkBarOpen ? (
            <InlineLinkBar editor={editor} onDone={() => setLinkBarOpen(false)} />
          ) : (
            <>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("heading", { level: 2 }) ? "" : undefined}
                aria-label="제목 2"
                title="제목 2"
                onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
              >
                H2
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("heading", { level: 3 }) ? "" : undefined}
                aria-label="제목 3"
                title="제목 3"
                onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
              >
                H3
              </button>
              <span className="cowork-rich-tool-sep" aria-hidden="true" />
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("bold") ? "" : undefined}
                aria-label="굵게"
                title="굵게 (Ctrl+B)"
                onClick={() => editor.chain().focus().toggleBold().run()}
              >
                <Icon name="bold" size={15} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("italic") ? "" : undefined}
                aria-label="기울임"
                title="기울임 (Ctrl+I)"
                onClick={() => editor.chain().focus().toggleItalic().run()}
              >
                <Icon name="italic" size={15} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("underline") ? "" : undefined}
                aria-label="밑줄"
                title="밑줄 (Ctrl+U)"
                onClick={() => editor.chain().focus().toggleUnderline().run()}
              >
                <Icon name="underline" size={15} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("strike") ? "" : undefined}
                aria-label="취소선"
                title="취소선"
                onClick={() => editor.chain().focus().toggleStrike().run()}
              >
                <Icon name="strikethrough" size={15} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("highlight") ? "" : undefined}
                aria-label="형광펜 강조"
                title="형광펜 강조"
                onClick={() => editor.chain().focus().toggleHighlight().run()}
              >
                <Icon name="highlight" size={15} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("code") ? "" : undefined}
                aria-label="인라인 코드"
                title="인라인 코드"
                onClick={() => editor.chain().focus().toggleCode().run()}
              >
                <Icon name="code" size={15} />
              </button>
              <span className="cowork-rich-tool-sep" aria-hidden="true" />
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("taskList") ? "" : undefined}
                aria-label="체크리스트"
                title="체크리스트"
                onClick={() => editor.chain().focus().toggleTaskList().run()}
              >
                <Icon name="list-check" size={15} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("bulletList") ? "" : undefined}
                aria-label="글머리 목록"
                title="글머리 목록"
                onClick={() => editor.chain().focus().toggleBulletList().run()}
              >
                <Icon name="list-bullet" size={15} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("orderedList") ? "" : undefined}
                aria-label="번호 목록"
                title="번호 목록"
                onClick={() => editor.chain().focus().toggleOrderedList().run()}
              >
                <Icon name="list-ordered" size={15} />
              </button>
              <span className="cowork-rich-tool-sep" aria-hidden="true" />
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("blockquote") ? "" : undefined}
                aria-label="인용구"
                title="인용구"
                onClick={() => editor.chain().focus().toggleBlockquote().run()}
              >
                <Icon name="quote" size={15} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("codeBlock") ? "" : undefined}
                aria-label="코드 블록"
                title="코드 블록"
                onClick={() => editor.chain().focus().toggleCodeBlock().run()}
              >
                {"</>"}
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={editor.isActive("link") ? "" : undefined}
                aria-label="링크 삽입"
                title="링크 삽입"
                onClick={() => setLinkBarOpen(true)}
              >
                <Icon name="link" size={15} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                data-active={inTable ? "" : undefined}
                aria-label="표 삽입"
                title={inTable ? "표 삭제" : "3×3 표 삽입"}
                onClick={() =>
                  inTable
                    ? editor.chain().focus().deleteTable().run()
                    : editor
                        .chain()
                        .focus()
                        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                        .run()
                }
              >
                <Icon name="grid" size={15} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                aria-label="구분선"
                title="구분선 삽입"
                onClick={() => editor.chain().focus().setHorizontalRule().run()}
              >
                <Icon name="divider" size={15} />
              </button>
              <span className="cowork-rich-tool-sep" aria-hidden="true" />
              <button
                type="button"
                className="cowork-rich-tool-btn"
                aria-label="슬래시 명령어"
                title="슬래시 명령어 (/)"
                onClick={() => {
                  const { $from } = editor.state.selection;
                  const before = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0");
                  const needsSpace = before.length > 0 && !/\s$/.test(before);
                  editor
                    .chain()
                    .focus()
                    .insertContent(needsSpace ? " /" : "/")
                    .run();
                }}
              >
                <Icon name="slash" size={15} />
              </button>
              <span className="cowork-rich-tool-sep" aria-hidden="true" />
              <button
                type="button"
                className="cowork-rich-tool-btn"
                aria-label="실행 취소"
                title="실행 취소 (Ctrl+Z)"
                disabled={!editor.can().undo()}
                onClick={() => editor.chain().focus().undo().run()}
              >
                <Icon name="undo" size={14} />
              </button>
              <button
                type="button"
                className="cowork-rich-tool-btn"
                aria-label="다시 실행"
                title="다시 실행 (Ctrl+Y)"
                disabled={!editor.can().redo()}
                onClick={() => editor.chain().focus().redo().run()}
              >
                <Icon name="redo" size={14} />
              </button>
            </>
          )}
        </div>
      ) : null}

      {editable && inTable ? (
        <div className="cowork-rich-table-bar" role="toolbar" aria-label="표 편집">
          <button
            type="button"
            className="cowork-rich-table-btn"
            onClick={() => editor.chain().focus().addRowAfter().run()}
          >
            + 행 추가
          </button>
          <button
            type="button"
            className="cowork-rich-table-btn"
            onClick={() => editor.chain().focus().addColumnAfter().run()}
          >
            + 열 추가
          </button>
          <button
            type="button"
            className="cowork-rich-table-btn"
            onClick={() => editor.chain().focus().deleteRow().run()}
          >
            행 삭제
          </button>
          <button
            type="button"
            className="cowork-rich-table-btn"
            onClick={() => editor.chain().focus().deleteColumn().run()}
          >
            열 삭제
          </button>
          <button
            type="button"
            className="cowork-rich-table-btn"
            data-danger=""
            onClick={() => editor.chain().focus().deleteTable().run()}
          >
            표 삭제
          </button>
        </div>
      ) : null}

      {editable ? <RichBubbleToolbar editor={editor} containerRef={shellRef} /> : null}

      {editable && slash ? (
        <SlashCommandPopup
          items={filteredSlashItems}
          activeIndex={safeSlashIdx}
          query={slash.query}
          placement="below"
          anchor={slashAnchor ?? undefined}
          onHoverIndex={setSlashIdx}
          onSelect={applySlash}
        />
      ) : null}

      <div
        className="cowork-rich-doc-body cowork-doc-markdown"
        style={editable ? { minHeight: `${minHeight}px` } : undefined}
      >
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

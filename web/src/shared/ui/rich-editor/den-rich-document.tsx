import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import LinkExtension from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import { Icon } from "@/shared/ui/icon";
import { denLowlight, plainOrHtmlToEditorContent } from "./editor-utils";

interface DenRichDocumentProps {
  value: string;
  editable?: boolean;
  placeholder?: string;
  onChangeHtml?: (html: string) => void;
  minHeight?: number;
}

/**
 * 온톨로지 상세 문서·가이드 편집에 쓰는 Tiptap 3 공용 리치 문서 에디터/뷰어입니다.
 */
export function DenRichDocument({
  value,
  editable = false,
  placeholder = "문서 내용을 입력하세요. 제목, 목록, 표, 코드 블록을 자유롭게 작성할 수 있습니다...",
  onChangeHtml,
  minHeight = 200,
}: DenRichDocumentProps) {
  const editor = useEditor({
    editable,
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        link: false,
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
    onUpdate: ({ editor: instance }) => {
      onChangeHtml?.(instance.getHTML());
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    if (!editor || editable) return;
    const nextHtml = plainOrHtmlToEditorContent(value);
    if (editor.getHTML() !== nextHtml) {
      editor.commands.setContent(nextHtml, { emitUpdate: false });
    }
  }, [editor, editable, value]);

  if (!editor) {
    return null;
  }

  const promptLink = () => {
    const prev = String(editor.getAttributes("link").href ?? "");
    const next = window.prompt("링크 URL을 입력하세요 (https://...)", prev);
    if (next === null) return;
    const trimmed = next.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith("/")) return;
    editor.chain().focus().extendMarkRange("link").setLink({ href: trimmed }).run();
  };

  return (
    <div className="den-rich-doc" data-editable={editable ? "" : undefined}>
      {editable ? (
        <div className="den-rich-toolbar" role="toolbar" aria-label="문서 서식 도구">
          <button
            type="button"
            className="den-rich-tool-btn"
            data-active={editor.isActive("heading", { level: 2 }) ? "" : undefined}
            aria-label="제목 2"
            title="제목 2"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            H2
          </button>
          <button
            type="button"
            className="den-rich-tool-btn"
            data-active={editor.isActive("heading", { level: 3 }) ? "" : undefined}
            aria-label="제목 3"
            title="제목 3"
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          >
            H3
          </button>
          <span className="den-rich-tool-sep" aria-hidden="true" />
          <button
            type="button"
            className="den-rich-tool-btn"
            data-active={editor.isActive("bold") ? "" : undefined}
            aria-label="굵게"
            title="굵게"
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <Icon name="bold" size={15} />
          </button>
          <button
            type="button"
            className="den-rich-tool-btn"
            data-active={editor.isActive("italic") ? "" : undefined}
            aria-label="기울임"
            title="기울임"
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <Icon name="italic" size={15} />
          </button>
          <button
            type="button"
            className="den-rich-tool-btn"
            data-active={editor.isActive("code") ? "" : undefined}
            aria-label="인라인 코드"
            title="인라인 코드"
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            <Icon name="code" size={15} />
          </button>
          <span className="den-rich-tool-sep" aria-hidden="true" />
          <button
            type="button"
            className="den-rich-tool-btn"
            data-active={editor.isActive("bulletList") ? "" : undefined}
            aria-label="글머리 목록"
            title="글머리 목록"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            <Icon name="checklist" size={15} />
          </button>
          <button
            type="button"
            className="den-rich-tool-btn"
            data-active={editor.isActive("blockquote") ? "" : undefined}
            aria-label="인용구"
            title="인용구"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            <Icon name="quote" size={15} />
          </button>
          <button
            type="button"
            className="den-rich-tool-btn"
            data-active={editor.isActive("codeBlock") ? "" : undefined}
            aria-label="코드 블록"
            title="코드 블록"
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          >
            {"</>"}
          </button>
          <button
            type="button"
            className="den-rich-tool-btn"
            data-active={editor.isActive("link") ? "" : undefined}
            aria-label="링크 삽입"
            title="링크 삽입"
            onClick={promptLink}
          >
            <Icon name="link" size={15} />
          </button>
          <button
            type="button"
            className="den-rich-tool-btn"
            data-active={editor.isActive("table") ? "" : undefined}
            aria-label="표 삽입"
            title="3×3 표 삽입"
            onClick={() =>
              editor.isActive("table")
                ? editor.chain().focus().deleteTable().run()
                : editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
            }
          >
            <Icon name="grid" size={15} />
          </button>
        </div>
      ) : null}

      <div
        className="den-rich-doc-body den-doc-markdown"
        style={editable ? { minHeight: `${minHeight}px` } : undefined}
      >
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { mergeAttributes, Node, type JSONContent } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import LinkExtension from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import StarterKit from "@tiptap/starter-kit";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";
import type { ChatMention } from "@/shared/api/types";
import { denLowlight, extractChatPayloadFromDoc } from "./editor-utils";

export interface MentionCandidate {
  kind: "user" | "bot" | "entity";
  id: string;
  label: string;
  subtitle?: string;
  avatarShape?: string | null;
  avatarColor?: string | null;
}

export interface DenChatComposerHandle {
  focus: () => void;
  clear: () => void;
  submit: () => void;
  insertTrigger: (trigger: "@" | "#") => void;
}

interface DenChatComposerEditorProps {
  placeholder?: string;
  disabled?: boolean;
  showToolbar?: boolean;
  mentionCandidates: ReadonlyArray<MentionCandidate>;
  entityCandidates?: ReadonlyArray<MentionCandidate>;
  onSubmit: (payload: {
    bodyText: string;
    bodyDoc: Record<string, unknown>;
    mentions: ChatMention[];
  }) => void;
  onPasteFiles?: (files: File[]) => void;
  onTypingChange?: (isTyping: boolean) => void;
  onEmptyChange?: (empty: boolean) => void;
}

const DenMentionNode = Node.create({
  name: "denMention",
  group: "inline",
  inline: true,
  selectable: false,
  atom: true,

  addAttributes() {
    return {
      kind: { default: "user" },
      id: { default: "" },
      label: { default: "" },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-den-mention]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const kind = String(node.attrs.kind ?? "user");
    const label = String(node.attrs.label ?? "");
    const prefix = kind === "entity" ? "#" : "@";
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-den-mention": "",
        "data-kind": kind,
        class: "den-mention-chip",
      }),
      `${prefix}${label}`,
    ];
  },

  renderText({ node }) {
    const prefix = node.attrs.kind === "entity" ? "#" : "@";
    return `${prefix}${String(node.attrs.label ?? "")}`;
  },
});

interface ActiveSuggestion {
  trigger: "@" | "#";
  query: string;
  from: number;
  to: number;
}

export const DenChatComposerEditor = forwardRef<DenChatComposerHandle, DenChatComposerEditorProps>(
  function DenChatComposerEditor(
    {
      placeholder = "메시지를 입력하세요... (@멘션 · #지식 · Shift+Enter 줄바꿈)",
      disabled = false,
      showToolbar = false,
      mentionCandidates,
      entityCandidates = [],
      onSubmit,
      onPasteFiles,
      onTypingChange,
      onEmptyChange,
    },
    ref,
  ) {
    const [suggestion, setSuggestion] = useState<ActiveSuggestion | null>(null);
    const [selectedIdx, setSelectedIdx] = useState(0);

    const typingTimerRef = useRef<number | null>(null);
    const isTypingRef = useRef(false);
    const submitRef = useRef<() => void>(() => undefined);
    const suggestionRef = useRef<ActiveSuggestion | null>(null);
    const candidatesRef = useRef<MentionCandidate[]>([]);
    const selectedIdxRef = useRef(0);
    const applyCandidateRef = useRef<(cand: MentionCandidate) => void>(() => undefined);

    const filteredCandidates = useMemo(() => {
      if (!suggestion) return [];
      const source = suggestion.trigger === "@" ? mentionCandidates : entityCandidates;
      const q = suggestion.query.trim().toLowerCase();
      const matched = q
        ? source.filter(
            (item) =>
              item.label.toLowerCase().includes(q) ||
              item.id.toLowerCase().includes(q) ||
              (item.subtitle ?? "").toLowerCase().includes(q),
          )
        : source;
      return matched.slice(0, 7);
    }, [suggestion, mentionCandidates, entityCandidates]);

    const safeSelectedIdx =
      filteredCandidates.length > 0 ? Math.min(selectedIdx, filteredCandidates.length - 1) : 0;

    useEffect(() => {
      suggestionRef.current = suggestion;
      candidatesRef.current = filteredCandidates;
      selectedIdxRef.current = safeSelectedIdx;
    }, [suggestion, filteredCandidates, safeSelectedIdx]);

    const notifyTyping = useCallback(
      (next: boolean) => {
        if (!onTypingChange) return;
        if (typingTimerRef.current !== null) {
          window.clearTimeout(typingTimerRef.current);
          typingTimerRef.current = null;
        }
        if (next) {
          if (!isTypingRef.current) {
            isTypingRef.current = true;
            onTypingChange(true);
          }
          typingTimerRef.current = window.setTimeout(() => {
            if (isTypingRef.current) {
              isTypingRef.current = false;
              onTypingChange(false);
            }
          }, 2600);
        } else if (isTypingRef.current) {
          isTypingRef.current = false;
          onTypingChange(false);
        }
      },
      [onTypingChange],
    );

    useEffect(() => {
      return () => {
        if (typingTimerRef.current !== null) {
          window.clearTimeout(typingTimerRef.current);
        }
        if (isTypingRef.current) {
          onTypingChange?.(false);
        }
      };
    }, [onTypingChange]);

    const editor = useEditor({
      editable: !disabled,
      extensions: [
        StarterKit.configure({
          heading: false,
          horizontalRule: false,
          codeBlock: false,
          link: false,
        }),
        CodeBlockLowlight.configure({
          lowlight: denLowlight,
        }),
        LinkExtension.configure({
          openOnClick: false,
          autolink: true,
        }),
        Placeholder.configure({
          placeholder,
        }),
        DenMentionNode,
      ],
      editorProps: {
        attributes: {
          class: "den-composer-prosemirror",
          "aria-label": "메시지 입력",
        },
        handlePaste: (_view, event) => {
          const files = Array.from(event.clipboardData?.files ?? []);
          if (files.length > 0 && onPasteFiles) {
            event.preventDefault();
            onPasteFiles(files);
            return true;
          }
          return false;
        },
        handleKeyDown: (_view, event) => {
          const activeSug = suggestionRef.current;
          const list = candidatesRef.current;

          if (activeSug && list.length > 0) {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setSelectedIdx((i) => (i + 1) % list.length);
              return true;
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setSelectedIdx((i) => (i - 1 + list.length) % list.length);
              return true;
            }
            if (event.key === "Enter" || event.key === "Tab") {
              event.preventDefault();
              const chosen = list[selectedIdxRef.current] ?? list[0];
              if (chosen) applyCandidateRef.current(chosen);
              return true;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              setSuggestion(null);
              return true;
            }
          }

          if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
            // 코드 블록 내부에서는 줄바꿈을 유지합니다.
            if (editor?.isActive("codeBlock")) {
              return false;
            }
            event.preventDefault();
            submitRef.current();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: instance }) => {
        const json = instance.getJSON();
        const { bodyText } = extractChatPayloadFromDoc(json);
        const empty = bodyText.trim().length === 0;
        onEmptyChange?.(empty);
        notifyTyping(!empty);
        detectTrigger(instance);
      },
      onSelectionUpdate: ({ editor: instance }) => {
        detectTrigger(instance);
      },
    });

    const detectTrigger = useCallback((instance: NonNullable<typeof editor>) => {
      const { state } = instance;
      const { from, empty } = state.selection;
      if (!empty) {
        setSuggestion(null);
        return;
      }
      const $from = state.selection.$from;
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0");
      const match = /(?:^|\s)([@#])([^\s@#]{0,30})$/.exec(textBefore);
      if (!match || !match[1]) {
        setSuggestion(null);
        return;
      }
      const trigger = match[1] as "@" | "#";
      const query = match[2] ?? "";
      const tokenLen = 1 + query.length;
      setSuggestion({
        trigger,
        query,
        from: from - tokenLen,
        to: from,
      });
      setSelectedIdx(0);
    }, []);

    const applyCandidate = useCallback(
      (cand: MentionCandidate) => {
        if (!editor || !suggestionRef.current) return;
        const { from, to } = suggestionRef.current;
        editor
          .chain()
          .focus()
          .deleteRange({ from, to })
          .insertContent([
            {
              type: "denMention",
              attrs: { kind: cand.kind, id: cand.id, label: cand.label },
            },
            { type: "text", text: " " },
          ])
          .run();
        setSuggestion(null);
      },
      [editor],
    );

    const handleSubmit = useCallback(() => {
      if (!editor || disabled) return;
      const doc = editor.getJSON() as JSONContent;
      const { bodyText, mentions } = extractChatPayloadFromDoc(doc);
      notifyTyping(false);
      onSubmit({
        bodyText,
        bodyDoc: doc as Record<string, unknown>,
        mentions,
      });
    }, [editor, disabled, notifyTyping, onSubmit]);

    useEffect(() => {
      submitRef.current = handleSubmit;
      applyCandidateRef.current = applyCandidate;
    }, [handleSubmit, applyCandidate]);

    useEffect(() => {
      if (editor) {
        editor.setEditable(!disabled);
      }
    }, [editor, disabled]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => editor?.commands.focus(),
        clear: () => {
          editor?.commands.clearContent(true);
          onEmptyChange?.(true);
          setSuggestion(null);
        },
        submit: () => handleSubmit(),
        insertTrigger: (trigger) => {
          if (!editor) return;
          editor.chain().focus().insertContent(trigger).run();
        },
      }),
      [editor, handleSubmit, onEmptyChange],
    );

    return (
      <div className="den-chat-editor-wrap">
        {suggestion && filteredCandidates.length > 0 ? (
          <div className="den-mention-popup" role="listbox" aria-label="멘션 후보">
            <div className="den-mention-popup-head">
              {suggestion.trigger === "@" ? "팀원 · 봇 멘션" : "온톨로지 지식 참조"}
            </div>
            {filteredCandidates.map((cand, idx) => (
              <button
                key={`${cand.kind}-${cand.id}`}
                type="button"
                role="option"
                aria-selected={idx === safeSelectedIdx}
                className="den-mention-popup-item"
                data-active={idx === safeSelectedIdx ? "" : undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyCandidate(cand);
                }}
              >
                <span className="den-mention-popup-avatar">
                  {cand.kind === "bot" ? (
                    <BotAvatar
                      shape={cand.avatarShape ?? "cat"}
                      color={cand.avatarColor ?? "emerald"}
                      size="xs"
                    />
                  ) : (
                    <Icon name={cand.kind === "entity" ? "hashtag" : "user"} size={14} />
                  )}
                </span>
                <span className="den-mention-popup-text">
                  <span className="den-mention-popup-label">{cand.label}</span>
                  {cand.subtitle ? (
                    <span className="den-mention-popup-sub">{cand.subtitle}</span>
                  ) : null}
                </span>
                <span className="den-mention-popup-badge">
                  {cand.kind === "bot" ? "봇" : cand.kind === "entity" ? "지식" : "팀원"}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {showToolbar && editor ? (
          <div className="den-composer-format-bar" role="toolbar" aria-label="채팅 서식">
            <button
              type="button"
              className="den-rich-tool-btn"
              data-active={editor.isActive("bold") ? "" : undefined}
              aria-label="굵게"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleBold().run();
              }}
            >
              <Icon name="bold" size={14} />
            </button>
            <button
              type="button"
              className="den-rich-tool-btn"
              data-active={editor.isActive("italic") ? "" : undefined}
              aria-label="기울임"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleItalic().run();
              }}
            >
              <Icon name="italic" size={14} />
            </button>
            <button
              type="button"
              className="den-rich-tool-btn"
              data-active={editor.isActive("code") ? "" : undefined}
              aria-label="인라인 코드"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleCode().run();
              }}
            >
              <Icon name="code" size={14} />
            </button>
            <button
              type="button"
              className="den-rich-tool-btn"
              data-active={editor.isActive("codeBlock") ? "" : undefined}
              aria-label="코드 블록"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleCodeBlock().run();
              }}
            >
              {"</>"}
            </button>
            <button
              type="button"
              className="den-rich-tool-btn"
              data-active={editor.isActive("blockquote") ? "" : undefined}
              aria-label="인용"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleBlockquote().run();
              }}
            >
              <Icon name="quote" size={14} />
            </button>
            <button
              type="button"
              className="den-rich-tool-btn"
              data-active={editor.isActive("bulletList") ? "" : undefined}
              aria-label="목록"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().toggleBulletList().run();
              }}
            >
              <Icon name="checklist" size={14} />
            </button>
          </div>
        ) : null}

        <EditorContent editor={editor} />
      </div>
    );
  },
);

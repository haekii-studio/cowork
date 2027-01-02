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
import Highlight from "@tiptap/extension-highlight";
import LinkExtension from "@tiptap/extension-link";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";
import type { ChatMention } from "@/shared/api/types";
import { denLowlight, extractChatPayloadFromDoc } from "./editor-utils";
import { InlineLinkBar, RichBubbleToolbar } from "./rich-bubble-toolbar";
import {
  buildBlockSlashCommands,
  filterSlashCommands,
  SlashCommandPopup,
  type SlashCommandItem,
} from "./slash-command-menu";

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
  insertTrigger: (trigger: "@" | "/") => void;
}

interface FellowChatComposerEditorProps {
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
  onAttachFile?: () => void;
  onOpenSchedules?: () => void;
  onResetContext?: () => void;
  hasBot?: boolean;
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
    return [
      { tag: "span[data-fellow-mention]" },
      { tag: "span[data-cowork-mention]" },
      { tag: "span[data-den-mention]" },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const kind = String(node.attrs.kind ?? "user");
    const label = String(node.attrs.label ?? "");
    const prefix = kind === "entity" ? "#" : "@";
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-fellow-mention": "",
        "data-kind": kind,
        class: "fellow-mention-chip",
      }),
      `${prefix}${label}`,
    ];
  },

  renderText({ node }) {
    const prefix = node.attrs.kind === "entity" ? "#" : "@";
    return `${prefix}${String(node.attrs.label ?? "")}`;
  },
});

interface ActiveTrigger {
  trigger: "@" | "/";
  query: string;
  from: number;
  to: number;
}

export const FellowChatComposerEditor = forwardRef<DenChatComposerHandle, FellowChatComposerEditorProps>(
  function FellowChatComposerEditor(
    {
      placeholder = "질문이나 작업 요청 (@멘션 · /명령어 · Shift+Enter 줄바꿈)",
      disabled = false,
      showToolbar = false,
      mentionCandidates,
      entityCandidates = [],
      onSubmit,
      onPasteFiles,
      onTypingChange,
      onEmptyChange,
      onAttachFile,
      onOpenSchedules,
      onResetContext,
      hasBot = false,
    },
    ref,
  ) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const [activeTrigger, setActiveTrigger] = useState<ActiveTrigger | null>(null);
    const [selectedIdx, setSelectedIdx] = useState(0);
    const [toolbarLinkOpen, setToolbarLinkOpen] = useState(false);

    const typingTimerRef = useRef<number | null>(null);
    const isTypingRef = useRef(false);
    const submitRef = useRef<() => void>(() => undefined);
    const triggerRef = useRef<ActiveTrigger | null>(null);
    const mentionListRef = useRef<MentionCandidate[]>([]);
    const slashListRef = useRef<SlashCommandItem[]>([]);
    const selectedIdxRef = useRef(0);
    const applyMentionRef = useRef<(cand: MentionCandidate) => void>(() => undefined);
    const applySlashRef = useRef<(item: SlashCommandItem) => void>(() => undefined);

    const allSlashCommands = useMemo<SlashCommandItem[]>(() => {
      const actions: SlashCommandItem[] = [];
      if (hasBot) {
        const botCommands: Array<{
          cmd: string;
          label: string;
          desc: string;
          keywords: string[];
          icon: SlashCommandItem["icon"];
        }> = [
          {
            cmd: "/요약 ",
            label: "대화 요약 (/요약)",
            desc: "최근 대화와 결정 사항을 요약해 달라고 요청해요",
            keywords: ["요약", "summary", "정리"],
            icon: "file-text",
          },
          {
            cmd: "/온톨로지 ",
            label: "온톨로지 조회 (/온톨로지)",
            desc: "근거 entityKey와 함께 회사 지식을 찾아봐요",
            keywords: ["온톨로지", "지식", "ontology", "검색"],
            icon: "layers",
          },
          {
            cmd: "/스킬 ",
            label: "스킬 탐색 (/스킬)",
            desc: "카탈로그에서 관련 스킬이나 문서를 찾아봐요",
            keywords: ["스킬", "skill", "가이드"],
            icon: "sparkles",
          },
          {
            cmd: "/기억 ",
            label: "방 공유 기억 (/기억)",
            desc: "이 방의 공유 기억을 조회하거나 새 결정을 저장해요",
            keywords: ["기억", "메모", "memory", "공유기억"],
            icon: "bookmark",
          },
        ];
        for (const item of botCommands) {
          actions.push({
            id: `bot-cmd-${item.cmd.trim()}`,
            group: "action",
            label: item.label,
            description: item.desc,
            keywords: item.keywords,
            icon: item.icon,
            badge: item.cmd.trim(),
            run: (ed) => {
              ed.chain().focus().insertContent(item.cmd).run();
            },
          });
        }
      }
      if (onAttachFile) {
        actions.push({
          id: "action-attach",
          group: "action",
          label: "파일 · 이미지 첨부",
          description: "문서나 이미지를 선택해 메시지에 첨부합니다",
          keywords: ["파일", "첨부", "이미지", "사진", "file", "upload", "attach", "image"],
          icon: "paperclip",
          badge: "/파일",
          run: () => onAttachFile(),
        });
      }
      if (onOpenSchedules) {
        actions.push({
          id: "action-schedule",
          group: "action",
          label: "예약 작업",
          description: "정기 보고 · 알림 일정을 확인하거나 새로 예약해요",
          keywords: ["일정", "스케줄", "예약", "알림", "schedule", "cron", "remind"],
          icon: "calendar",
          badge: "/일정",
          run: () => onOpenSchedules(),
        });
      }
      if (onResetContext) {
        actions.push({
          id: "action-reset",
          group: "action",
          label: "대화 문맥 초기화",
          description: "이전 기록은 남기고 에이전트 문맥을 새로 시작해요",
          keywords: ["초기화", "리셋", "새대화", "reset", "clear"],
          icon: "refresh",
          badge: "/초기화",
          run: () => onResetContext(),
        });
      }

      const blocks = buildBlockSlashCommands();

      const knowledge: SlashCommandItem[] = entityCandidates.map((entity) => ({
        id: `knowledge-${entity.id}`,
        group: "knowledge",
        label: entity.subtitle || entity.label,
        description: entity.id,
        keywords: ["지식", "온톨로지", "참조", "knowledge", "ontology", entity.id, entity.label, entity.subtitle ?? ""],
        icon: "layers",
        badge: "지식",
        run: (ed) => {
          ed.chain()
            .focus()
            .insertContent([
              {
                type: "denMention",
                attrs: { kind: "entity", id: entity.id, label: entity.label },
              },
              { type: "text", text: " " },
            ])
            .run();
        },
      }));

      return [...actions, ...blocks, ...knowledge];
    }, [entityCandidates, hasBot, onAttachFile, onOpenSchedules, onResetContext]);

    const filteredMentions = useMemo(() => {
      if (!activeTrigger || activeTrigger.trigger !== "@") return [];
      const q = activeTrigger.query.trim().toLowerCase();
      const matched = q
        ? mentionCandidates.filter(
            (item) =>
              item.label.toLowerCase().includes(q) ||
              item.id.toLowerCase().includes(q) ||
              (item.subtitle ?? "").toLowerCase().includes(q),
          )
        : mentionCandidates;
      return matched.slice(0, 8);
    }, [activeTrigger, mentionCandidates]);

    const filteredSlashItems = useMemo(() => {
      if (!activeTrigger || activeTrigger.trigger !== "/") return [];
      return filterSlashCommands(allSlashCommands, activeTrigger.query, 14);
    }, [activeTrigger, allSlashCommands]);

    const currentCount =
      activeTrigger?.trigger === "@"
        ? filteredMentions.length
        : activeTrigger?.trigger === "/"
          ? filteredSlashItems.length
          : 0;
    const safeSelectedIdx = currentCount > 0 ? Math.min(selectedIdx, currentCount - 1) : 0;

    useEffect(() => {
      triggerRef.current = activeTrigger;
      mentionListRef.current = filteredMentions;
      slashListRef.current = filteredSlashItems;
      selectedIdxRef.current = safeSelectedIdx;
    }, [activeTrigger, filteredMentions, filteredSlashItems, safeSelectedIdx]);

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
          heading: { levels: [2, 3] },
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
        TableKit.configure({
          table: { resizable: false },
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
          class: "fellow-composer-prosemirror",
          "aria-label": "메시지 입력",
        },
        handlePaste: (_view, event) => {
          const files = Array.from(event.clipboardData?.files ?? []);
          if (files.length > 0 && onPasteFiles) {
            event.preventDefault();
            event.stopPropagation();
            onPasteFiles(files);
            return true;
          }
          return false;
        },
        handleKeyDown: (_view, event) => {
          const trig = triggerRef.current;

          if (trig) {
            const count =
              trig.trigger === "@"
                ? mentionListRef.current.length
                : slashListRef.current.length;

            if (event.key === "Escape") {
              event.preventDefault();
              setActiveTrigger(null);
              return true;
            }
            if (count > 0) {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setSelectedIdx((i) => (i + 1) % count);
                return true;
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setSelectedIdx((i) => (i - 1 + count) % count);
                return true;
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                if (trig.trigger === "@") {
                  const chosen =
                    mentionListRef.current[selectedIdxRef.current] ?? mentionListRef.current[0];
                  if (chosen) applyMentionRef.current(chosen);
                } else {
                  const chosen =
                    slashListRef.current[selectedIdxRef.current] ?? slashListRef.current[0];
                  if (chosen) applySlashRef.current(chosen);
                }
                return true;
              }
            }
          }

          // Ctrl/Cmd + Enter는 코드 블록·목록·표 안에서도 즉시 전송합니다.
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.isComposing) {
            event.preventDefault();
            submitRef.current();
            return true;
          }

          if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
            // 구조화 블록 내부에서는 자연스럽게 다음 줄·다음 항목을 생성합니다.
            if (
              editor?.isActive("codeBlock") ||
              editor?.isActive("bulletList") ||
              editor?.isActive("orderedList") ||
              editor?.isActive("taskList") ||
              editor?.isActive("table")
            ) {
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
      if (!empty || instance.isActive("codeBlock")) {
        setActiveTrigger(null);
        return;
      }
      const $from = state.selection.$from;
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0");
      const match = /(?:^|\s)([@/])([^\s@/]{0,30})$/.exec(textBefore);
      if (!match || !match[1]) {
        setActiveTrigger(null);
        return;
      }
      const trigger = match[1] as "@" | "/";
      const query = match[2] ?? "";
      const tokenLen = 1 + query.length;
      setActiveTrigger({
        trigger,
        query,
        from: from - tokenLen,
        to: from,
      });
      setSelectedIdx(0);
    }, []);

    const applyMention = useCallback(
      (cand: MentionCandidate) => {
        if (!editor || !triggerRef.current) return;
        const { from, to } = triggerRef.current;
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
        setActiveTrigger(null);
      },
      [editor],
    );

    const applySlashCommand = useCallback(
      (item: SlashCommandItem) => {
        if (!editor || !triggerRef.current) return;
        const { from, to } = triggerRef.current;
        editor.chain().focus().deleteRange({ from, to }).run();
        setActiveTrigger(null);
        item.run(editor);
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
      applyMentionRef.current = applyMention;
      applySlashRef.current = applySlashCommand;
    }, [handleSubmit, applyMention, applySlashCommand]);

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
          setActiveTrigger(null);
          setToolbarLinkOpen(false);
        },
        submit: () => handleSubmit(),
        insertTrigger: (trigger) => {
          if (!editor) return;
          const { $from } = editor.state.selection;
          const before = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0");
          const needsSpace = before.length > 0 && !/\s$/.test(before);
          editor
            .chain()
            .focus()
            .insertContent(needsSpace ? ` ${trigger}` : trigger)
            .run();
        },
      }),
      [editor, handleSubmit, onEmptyChange],
    );

    return (
      <div ref={wrapRef} className="fellow-chat-editor-wrap">
        {/* '@' 멤버 · 에이전트 멘션 팝업 */}
        {activeTrigger?.trigger === "@" && filteredMentions.length > 0 ? (
          <div className="fellow-mention-popup" role="listbox" aria-label="멘션 후보">
            <div className="fellow-mention-popup-head">멤버 · 에이전트 멘션</div>
            {filteredMentions.map((cand, idx) => (
              <button
                key={`${cand.kind}-${cand.id}`}
                type="button"
                role="option"
                aria-selected={idx === safeSelectedIdx}
                className="fellow-mention-popup-item"
                data-active={idx === safeSelectedIdx ? "" : undefined}
                onMouseEnter={() => setSelectedIdx(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyMention(cand);
                }}
              >
                <span className="fellow-mention-popup-avatar">
                  {cand.kind === "bot" ? (
                    <BotAvatar
                      shape={cand.avatarShape ?? "cat"}
                      color={cand.avatarColor ?? "emerald"}
                      size="xs"
                    />
                  ) : (
                    <Icon name="user" size={14} />
                  )}
                </span>
                <span className="fellow-mention-popup-text">
                  <span className="fellow-mention-popup-label">{cand.label}</span>
                  {cand.subtitle ? (
                    <span className="fellow-mention-popup-sub">{cand.subtitle}</span>
                  ) : null}
                </span>
                <span className="fellow-mention-popup-badge">
                  {cand.kind === "bot" ? "AI" : "멤버"}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {/* '/' 통합 슬래시 명령 팔레트 */}
        {activeTrigger?.trigger === "/" ? (
          <SlashCommandPopup
            items={filteredSlashItems}
            activeIndex={safeSelectedIdx}
            query={activeTrigger.query}
            placement="above"
            onHoverIndex={setSelectedIdx}
            onSelect={applySlashCommand}
          />
        ) : null}

        {/* 텍스트 선택 시 플로팅 서식 버블 툴바 */}
        <RichBubbleToolbar
          editor={editor}
          containerRef={wrapRef}
          overlapFallback="above-container"
        />

        {/* Aa 토글 서식 바 (전체 리치 서식 지원) */}
        {showToolbar && editor ? (
          <div className="fellow-composer-format-bar" role="toolbar" aria-label="채팅 서식">
            {toolbarLinkOpen ? (
              <InlineLinkBar editor={editor} onDone={() => setToolbarLinkOpen(false)} />
            ) : (
              <>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("heading", { level: 2 }) ? "" : undefined}
                  aria-label="제목"
                  title="제목"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleHeading({ level: 2 }).run();
                  }}
                >
                  H2
                </button>
                <span className="fellow-rich-tool-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("bold") ? "" : undefined}
                  aria-label="굵게"
                  title="굵게 (Ctrl+B)"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleBold().run();
                  }}
                >
                  <Icon name="bold" size={14} />
                </button>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("italic") ? "" : undefined}
                  aria-label="기울임"
                  title="기울임 (Ctrl+I)"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleItalic().run();
                  }}
                >
                  <Icon name="italic" size={14} />
                </button>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("underline") ? "" : undefined}
                  aria-label="밑줄"
                  title="밑줄 (Ctrl+U)"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleUnderline().run();
                  }}
                >
                  <Icon name="underline" size={14} />
                </button>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("strike") ? "" : undefined}
                  aria-label="취소선"
                  title="취소선"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleStrike().run();
                  }}
                >
                  <Icon name="strikethrough" size={14} />
                </button>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("highlight") ? "" : undefined}
                  aria-label="형광펜"
                  title="형광펜 강조"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleHighlight().run();
                  }}
                >
                  <Icon name="highlight" size={14} />
                </button>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("code") ? "" : undefined}
                  aria-label="인라인 코드"
                  title="인라인 코드"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleCode().run();
                  }}
                >
                  <Icon name="code" size={14} />
                </button>
                <span className="fellow-rich-tool-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("taskList") ? "" : undefined}
                  aria-label="체크리스트"
                  title="체크리스트"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleTaskList().run();
                  }}
                >
                  <Icon name="list-check" size={14} />
                </button>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("bulletList") ? "" : undefined}
                  aria-label="글머리 목록"
                  title="글머리 목록"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleBulletList().run();
                  }}
                >
                  <Icon name="list-bullet" size={14} />
                </button>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("orderedList") ? "" : undefined}
                  aria-label="번호 목록"
                  title="번호 목록"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleOrderedList().run();
                  }}
                >
                  <Icon name="list-ordered" size={14} />
                </button>
                <span className="fellow-rich-tool-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("blockquote") ? "" : undefined}
                  aria-label="인용구"
                  title="인용구"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleBlockquote().run();
                  }}
                >
                  <Icon name="quote" size={14} />
                </button>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("codeBlock") ? "" : undefined}
                  aria-label="코드 블록"
                  title="코드 블록"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().toggleCodeBlock().run();
                  }}
                >
                  {"</>"}
                </button>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("table") ? "" : undefined}
                  aria-label="표 삽입"
                  title="3×3 표 삽입"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (editor.isActive("table")) {
                      editor.chain().focus().deleteTable().run();
                    } else {
                      editor
                        .chain()
                        .focus()
                        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                        .run();
                    }
                  }}
                >
                  <Icon name="grid" size={14} />
                </button>
                <button
                  type="button"
                  className="fellow-rich-tool-btn"
                  data-active={editor.isActive("link") ? "" : undefined}
                  aria-label="링크 삽입"
                  title="링크 삽입"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setToolbarLinkOpen(true);
                  }}
                >
                  <Icon name="link" size={14} />
                </button>
              </>
            )}
          </div>
        ) : null}

        <EditorContent editor={editor} />
      </div>
    );
  },
);

import { Fragment, memo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { JSONContent } from "@tiptap/core";
import { ChatMarkdown } from "@/shared/ui/markdown/chat-markdown";
import { Icon } from "@/shared/ui/icon";

interface FellowRichMessageViewProps {
  bodyText: string;
  bodyDoc: Record<string, unknown> | null;
}

function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.startsWith("/")) return !trimmed.startsWith("//");
  try {
    const u = new URL(trimmed);
    return u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:";
  } catch {
    return false;
  }
}

function RichCodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // 클립보드 권한이 없는 환경에서는 무시합니다.
    }
  };

  return (
    <div className="fellow-md-code">
      <div className="fellow-md-code-head">
        <span className="fellow-md-code-lang">{lang || "text"}</span>
        <button
          type="button"
          className="fellow-md-code-copy"
          aria-label="코드 복사"
          onClick={() => void handleCopy()}
        >
          <Icon name={copied ? "check" : "copy"} size={13} />
          <span>{copied ? "복사됨" : "복사"}</span>
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderMarks(text: string, marks: JSONContent["marks"], key: string): ReactNode {
  let node: ReactNode = text;
  if (!marks || marks.length === 0) return node;

  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i]!;
    const mk = `${key}-m${i}`;
    switch (mark.type) {
      case "bold":
        node = <strong key={mk}>{node}</strong>;
        break;
      case "italic":
        node = <em key={mk}>{node}</em>;
        break;
      case "underline":
        node = <u key={mk}>{node}</u>;
        break;
      case "strike":
        node = <del key={mk}>{node}</del>;
        break;
      case "highlight":
        node = <mark key={mk}>{node}</mark>;
        break;
      case "code":
        node = <code key={mk}>{node}</code>;
        break;
      case "link": {
        const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : "";
        if (href && isSafeHref(href)) {
          const external = /^https?:\/\//i.test(href);
          node = (
            <a
              key={mk}
              href={href}
              target={external ? "_blank" : undefined}
              rel={external ? "noopener noreferrer" : undefined}
            >
              {node}
            </a>
          );
        }
        break;
      }
    }
  }
  return node;
}

function renderNode(node: JSONContent, key: string): ReactNode {
  switch (node.type) {
    case "doc":
      return (node.content ?? []).map((child, i) => renderNode(child, `${key}-${i}`));
    case "paragraph":
      return (
        <p key={key}>
          {(node.content ?? []).length > 0
            ? (node.content ?? []).map((child, i) => renderNode(child, `${key}-${i}`))
            : "\u00A0"}
        </p>
      );
    case "text":
      return <Fragment key={key}>{renderMarks(node.text ?? "", node.marks, key)}</Fragment>;
    case "hardBreak":
      return <br key={key} />;
    case "denMention": {
      const kind =
        node.attrs?.kind === "bot" || node.attrs?.kind === "entity" ? node.attrs.kind : "user";
      const id = String(node.attrs?.id ?? "");
      const label = String(node.attrs?.label ?? id);
      if (kind === "entity" && id) {
        return (
          <Link
            key={key}
            to="/ontology/$entityKey"
            params={{ entityKey: id }}
            className="fellow-mention-chip"
            data-kind="entity"
          >
            #{label}
          </Link>
        );
      }
      return (
        <span key={key} className="fellow-mention-chip" data-kind={kind}>
          @{label}
        </span>
      );
    }
    case "heading": {
      const level = Number(node.attrs?.level ?? 3);
      const children = (node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`));
      if (level <= 1) return <h1 key={key}>{children}</h1>;
      if (level === 2) return <h2 key={key}>{children}</h2>;
      return <h3 key={key}>{children}</h3>;
    }
    case "blockquote":
      return (
        <blockquote key={key}>
          {(node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`))}
        </blockquote>
      );
    case "bulletList":
      return (
        <ul key={key}>{(node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`))}</ul>
      );
    case "orderedList":
      return (
        <ol key={key}>{(node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`))}</ol>
      );
    case "listItem":
      return (
        <li key={key}>{(node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`))}</li>
      );
    case "taskList":
      return (
        <ul key={key} className="fellow-task-list" data-type="taskList">
          {(node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`))}
        </ul>
      );
    case "taskItem": {
      const checked = Boolean(node.attrs?.checked);
      return (
        <li
          key={key}
          className="fellow-task-item"
          data-type="taskItem"
          data-checked={checked ? "true" : "false"}
        >
          <span className="fellow-task-check" aria-hidden="true">
            {checked ? <Icon name="check" size={11} /> : null}
          </span>
          <div className="fellow-task-body">
            {(node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`))}
          </div>
        </li>
      );
    }
    case "table":
      return (
        <div key={key} className="fellow-md-table-wrap">
          <table>
            <tbody>{(node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`))}</tbody>
          </table>
        </div>
      );
    case "tableRow":
      return (
        <tr key={key}>{(node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`))}</tr>
      );
    case "tableHeader":
      return (
        <th
          key={key}
          colSpan={typeof node.attrs?.colspan === "number" ? node.attrs.colspan : undefined}
          rowSpan={typeof node.attrs?.rowspan === "number" ? node.attrs.rowspan : undefined}
        >
          {(node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`))}
        </th>
      );
    case "tableCell":
      return (
        <td
          key={key}
          colSpan={typeof node.attrs?.colspan === "number" ? node.attrs.colspan : undefined}
          rowSpan={typeof node.attrs?.rowspan === "number" ? node.attrs.rowspan : undefined}
        >
          {(node.content ?? []).map((c, i) => renderNode(c, `${key}-${i}`))}
        </td>
      );
    case "codeBlock": {
      const lang = typeof node.attrs?.language === "string" ? node.attrs.language : "";
      const code = (node.content ?? []).map((c) => c.text ?? "").join("");
      return <RichCodeBlock key={key} lang={lang} code={code} />;
    }
    case "horizontalRule":
      return <hr key={key} />;
    default:
      if (node.content) {
        return (
          <Fragment key={key}>
            {node.content.map((c, i) => renderNode(c, `${key}-${i}`))}
          </Fragment>
        );
      }
      return null;
  }
}

/**
 * 가상 스크롤 성능을 위해 Tiptap JSON(bodyDoc)을 ProseMirror 인스턴스 없이 경량 React 트리로 렌더링합니다.
 * 봇의 마크다운 응답 등 bodyDoc이 없는 메시지는 ChatMarkdown으로 자연스럽게 폴백합니다.
 */
export const FellowRichMessageView = memo(function FellowRichMessageView({
  bodyText,
  bodyDoc,
}: FellowRichMessageViewProps) {
  if (bodyDoc && bodyDoc.type === "doc" && Array.isArray(bodyDoc.content)) {
    return <div className="fellow-msg-prose">{renderNode(bodyDoc as JSONContent, "doc")}</div>;
  }
  if (!bodyText.trim()) return null;
  return (
    <div className="fellow-msg-prose">
      <ChatMarkdown content={bodyText} />
    </div>
  );
});

import { Fragment, useState, type ReactNode } from "react";
import { Icon } from "@/shared/ui/icon";

interface ChatMarkdownProps {
  content: string;
  headingIdPrefix?: string;
  stripFrontmatter?: boolean;
  onRelativeLinkClick?: (href: string) => void;
}

type Block =
  | { kind: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { kind: "code"; lang: string; code: string }
  | { kind: "blockquote"; lines: string[] }
  | { kind: "tasklist"; items: Array<{ checked: boolean; text: string }> }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "hr" }
  | { kind: "paragraph"; lines: string[] };

function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function stripLeadingFrontmatter(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, "\n");
  return normalized.replace(/^---\n[\s\S]*?\n---\n*/, "");
}

function isRelativeDocHref(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("/")) return false;
  return !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
}

function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.startsWith("/")) return !trimmed.startsWith("//");
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:";
  } catch {
    return false;
  }
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block (handles unclosed blocks smoothly during SSE streaming)
    const fenceMatch = line.match(/^```([\w.+-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        if (/^```\s*$/.test(cur)) break;
        codeLines.push(cur);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ kind: "code", lang, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) {
      blocks.push({ kind: "hr" });
      i += 1;
      continue;
    }

    // Heading (# .. ####)
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch && headingMatch[1] && headingMatch[2]) {
      blocks.push({
        kind: "heading",
        level: headingMatch[1].length as 1 | 2 | 3 | 4,
        text: headingMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // GFM Table
    const nextLine = lines[i + 1];
    if (line.includes("|") && nextLine !== undefined && isTableSeparator(nextLine)) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        if (!cur.trim() || !cur.includes("|")) break;
        rows.push(splitTableRow(cur));
        i += 1;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        if (!/^\s*>\s?/.test(cur)) break;
        quoteLines.push(cur.replace(/^\s*>\s?/, ""));
        i += 1;
      }
      blocks.push({ kind: "blockquote", lines: quoteLines });
      continue;
    }

    // Task list (- [ ] / - [x])
    if (/^\s*[-*+]\s+\[([ xX])\]\s*/.test(line)) {
      const items: Array<{ checked: boolean; text: string }> = [];
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        const m = cur.match(/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/);
        if (!m) break;
        items.push({
          checked: m[1]?.toLowerCase() === "x",
          text: m[2] ?? "",
        });
        i += 1;
      }
      blocks.push({ kind: "tasklist", items });
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        if (!/^\s*[-*+]\s+/.test(cur) || /^\s*[-*+]\s+\[([ xX])\]/.test(cur)) break;
        items.push(cur.replace(/^\s*[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "ul", items });
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        if (!/^\s*\d+\.\s+/.test(cur)) break;
        items.push(cur.replace(/^\s*\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "ol", items });
      continue;
    }

    // Paragraph (collect until next block starter or blank line)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i] ?? "";
      const peek = lines[i + 1];
      if (
        !cur.trim() ||
        /^```/.test(cur) ||
        /^#{1,4}\s+/.test(cur) ||
        /^\s*>\s?/.test(cur) ||
        /^\s*[-*+]\s+/.test(cur) ||
        /^\s*\d+\.\s+/.test(cur) ||
        /^\s*(?:[-*_]\s*){3,}$/.test(cur) ||
        (cur.includes("|") && peek !== undefined && isTableSeparator(peek))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ kind: "paragraph", lines: paraLines });
    }
  }

  return blocks;
}

const INLINE_PATTERN =
  /(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+)\*\*)|(__([^_\n]+)__)|(~~([^~\n]+)~~)|(==([^=\n]+)==)|(<u>([^<\n]+)<\/u>)|(\*([^*\n]+)\*)/g;

function renderInline(
  text: string,
  onRelativeLinkClick?: (href: string) => void,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  INLINE_PATTERN.lastIndex = 0;

  while ((match = INLINE_PATTERN.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${match.index}-${match[0].length}`;
    if (match[1]) {
      nodes.push(<code key={key}>{match[1].slice(1, -1)}</code>);
    } else if (match[2] && match[3] !== undefined && match[4] !== undefined) {
      const label = match[3];
      const href = match[4];
      if (onRelativeLinkClick && isRelativeDocHref(href)) {
        nodes.push(
          <button
            key={key}
            type="button"
            className="fellow-doc-inline-ref"
            onClick={() => onRelativeLinkClick(href)}
          >
            <span>{label}</span>
            <Icon name="arrow-right" size={11} />
          </button>,
        );
      } else if (isSafeHref(href)) {
        const external = /^https?:\/\//i.test(href);
        nodes.push(
          <a
            key={key}
            href={href}
            target={external ? "_blank" : undefined}
            rel={external ? "noopener noreferrer" : undefined}
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(match[0]);
      }
    } else if (match[5] || match[7]) {
      nodes.push(<strong key={key}>{match[6] ?? match[8] ?? ""}</strong>);
    } else if (match[9]) {
      nodes.push(<del key={key}>{match[10] ?? ""}</del>);
    } else if (match[11]) {
      nodes.push(<mark key={key}>{match[12] ?? ""}</mark>);
    } else if (match[13]) {
      nodes.push(<u key={key}>{match[14] ?? ""}</u>);
    } else if (match[15]) {
      nodes.push(<em key={key}>{match[16] ?? ""}</em>);
    }

    lastIndex = INLINE_PATTERN.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // 클립보드 권한이 없는 환경에서는 조용히 무시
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

export function ChatMarkdown({
  content,
  headingIdPrefix,
  stripFrontmatter = false,
  onRelativeLinkClick,
}: ChatMarkdownProps) {
  const source = stripFrontmatter ? stripLeadingFrontmatter(content) : content;
  const blocks = parseBlocks(source);
  const headingSeen = new Map<string, number>();

  const nextHeadingId = (text: string): string | undefined => {
    if (!headingIdPrefix) return undefined;
    const base = slugifyHeading(text) || "section";
    const count = headingSeen.get(base) ?? 0;
    headingSeen.set(base, count + 1);
    return `${headingIdPrefix}-${count === 0 ? base : `${base}-${count + 1}`}`;
  };

  return (
    <>
      {blocks.map((block, index) => {
        const key = `${block.kind}-${index}`;
        switch (block.kind) {
          case "heading": {
            const inner = renderInline(block.text, onRelativeLinkClick);
            const id = nextHeadingId(block.text);
            if (block.level === 1) return <h1 key={key} id={id}>{inner}</h1>;
            if (block.level === 2) return <h2 key={key} id={id}>{inner}</h2>;
            if (block.level === 3) return <h3 key={key} id={id}>{inner}</h3>;
            return <h4 key={key} id={id}>{inner}</h4>;
          }
          case "code":
            return <CodeBlock key={key} lang={block.lang} code={block.code} />;
          case "hr":
            return <hr key={key} />;
          case "blockquote":
            return (
              <blockquote key={key}>
                {block.lines.map((line, i) => (
                  <p key={i}>{renderInline(line, onRelativeLinkClick)}</p>
                ))}
              </blockquote>
            );
          case "tasklist":
            return (
              <ul key={key} className="fellow-task-list" data-type="taskList">
                {block.items.map((item, i) => (
                  <li
                    key={i}
                    className="fellow-task-item"
                    data-type="taskItem"
                    data-checked={item.checked ? "true" : "false"}
                  >
                    <span className="fellow-task-check" aria-hidden="true">
                      {item.checked ? <Icon name="check" size={11} /> : null}
                    </span>
                    <div className="fellow-task-body">{renderInline(item.text, onRelativeLinkClick)}</div>
                  </li>
                ))}
              </ul>
            );
          case "ul":
            return (
              <ul key={key}>
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(item, onRelativeLinkClick)}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={key}>
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(item, onRelativeLinkClick)}</li>
                ))}
              </ol>
            );
          case "table":
            return (
              <div key={key} className="fellow-md-table-wrap">
                <table>
                  <thead>
                    <tr>
                      {block.headers.map((h, i) => (
                        <th key={i}>{renderInline(h, onRelativeLinkClick)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, ri) => (
                      <tr key={ri}>
                        {block.headers.map((_, ci) => (
                          <td key={ci}>{renderInline(row[ci] ?? "", onRelativeLinkClick)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "paragraph":
            return (
              <p key={key}>
                {block.lines.map((line, i) => (
                  <Fragment key={i}>
                    {i > 0 ? <br /> : null}
                    {renderInline(line, onRelativeLinkClick)}
                  </Fragment>
                ))}
              </p>
            );
        }
      })}
    </>
  );
}

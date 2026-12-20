import type { JSONContent } from "@tiptap/core";
import { common, createLowlight } from "lowlight";
import type { ChatMention } from "@/shared/api/types";

export const denLowlight = createLowlight(common);

export function isSafeLinkUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return !trimmed.startsWith("//");
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

export function normalizeLinkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/")) {
    return trimmed.startsWith("//") ? null : trimmed;
  }
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  return isSafeLinkUrl(candidate) ? candidate : null;
}

function serializeInline(
  nodes: JSONContent[] | undefined,
  options: { markdown: boolean; mentions?: ChatMention[]; seenMentions?: Set<string> },
): string {
  if (!nodes) return "";
  let out = "";
  for (const node of nodes) {
    if (node.type === "text") {
      let text = node.text ?? "";
      if (options.markdown && node.marks && node.marks.length > 0 && text.length > 0) {
        for (const mark of node.marks) {
          switch (mark.type) {
            case "code":
              text = `\`${text.replace(/`/g, "\\`")}\``;
              break;
            case "bold":
              text = `**${text}**`;
              break;
            case "italic":
              text = `*${text}*`;
              break;
            case "strike":
              text = `~~${text}~~`;
              break;
            case "highlight":
              text = `==${text}==`;
              break;
            case "underline":
              text = `<u>${text}</u>`;
              break;
            case "link": {
              const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : "";
              if (href && isSafeLinkUrl(href)) {
                text = `[${text}](${href})`;
              }
              break;
            }
          }
        }
      }
      out += text;
    } else if (node.type === "hardBreak") {
      out += "\n";
    } else if (node.type === "denMention") {
      const kind =
        node.attrs?.kind === "bot" || node.attrs?.kind === "entity" ? node.attrs.kind : "user";
      const id = String(node.attrs?.id ?? "");
      const label = String(node.attrs?.label ?? id);
      const prefix = kind === "entity" ? "#" : "@";
      out += `${prefix}${label}`;
      if (options.mentions && options.seenMentions && id) {
        const dedupeKey = `${kind}:${id}`;
        if (!options.seenMentions.has(dedupeKey)) {
          options.seenMentions.add(dedupeKey);
          options.mentions.push({ kind, id, label });
        }
      }
    } else if (node.content) {
      out += serializeInline(node.content, options);
    }
  }
  return out;
}

function serializeTableNode(
  tableNode: JSONContent,
  options: { markdown: boolean; mentions?: ChatMention[]; seenMentions?: Set<string> },
): string {
  const rows: string[][] = [];
  for (const row of tableNode.content ?? []) {
    if (row.type !== "tableRow") continue;
    const cells: string[] = [];
    for (const cell of row.content ?? []) {
      const cellText = serializeInline(cell.content, options)
        .replace(/\n+/g, " ")
        .replace(/\|/g, "\\|")
        .trim();
      cells.push(cellText);
    }
    if (cells.length > 0) rows.push(cells);
  }
  if (rows.length === 0) return "";
  const colCount = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) =>
    Array.from({ length: colCount }, (_, i) => r[i] ?? "").join(" | ");
  const lines = [
    `| ${pad(rows[0]!)} |`,
    `| ${Array.from({ length: colCount }, () => "---").join(" | ")} |`,
    ...rows.slice(1).map((r) => `| ${pad(r)} |`),
  ];
  return lines.join("\n");
}

function walkDocBlocks(
  nodes: JSONContent[] | undefined,
  blocks: string[],
  options: { markdown: boolean; mentions?: ChatMention[]; seenMentions?: Set<string> },
  indent = "",
): void {
  if (!nodes) return;
  for (const node of nodes) {
    switch (node.type) {
      case "paragraph": {
        blocks.push(`${indent}${serializeInline(node.content, options)}`);
        break;
      }
      case "heading": {
        const level = Math.min(4, Math.max(1, Number(node.attrs?.level ?? 2)));
        const text = serializeInline(node.content, options);
        blocks.push(options.markdown ? `${"#".repeat(level)} ${text}` : text);
        break;
      }
      case "codeBlock": {
        const lang = typeof node.attrs?.language === "string" ? node.attrs.language : "";
        const code = serializeInline(node.content, { markdown: false });
        blocks.push(`\`\`\`${lang}\n${code}\n\`\`\``);
        break;
      }
      case "horizontalRule": {
        blocks.push("---");
        break;
      }
      case "blockquote": {
        const inner: string[] = [];
        walkDocBlocks(node.content, inner, options);
        blocks.push(inner.map((line) => `> ${line}`).join("\n"));
        break;
      }
      case "bulletList": {
        for (const item of node.content ?? []) {
          const itemChildren = item.content ?? [];
          const firstPara = itemChildren[0];
          const firstLine = serializeInline(
            firstPara?.type === "paragraph" ? firstPara.content : itemChildren,
            options,
          );
          blocks.push(`${indent}- ${firstLine}`);
          if (itemChildren.length > 1) {
            walkDocBlocks(itemChildren.slice(1), blocks, options, `${indent}  `);
          }
        }
        break;
      }
      case "orderedList": {
        (node.content ?? []).forEach((item, idx) => {
          const itemChildren = item.content ?? [];
          const firstPara = itemChildren[0];
          const firstLine = serializeInline(
            firstPara?.type === "paragraph" ? firstPara.content : itemChildren,
            options,
          );
          blocks.push(`${indent}${idx + 1}. ${firstLine}`);
          if (itemChildren.length > 1) {
            walkDocBlocks(itemChildren.slice(1), blocks, options, `${indent}  `);
          }
        });
        break;
      }
      case "taskList": {
        for (const item of node.content ?? []) {
          const checked = Boolean(item.attrs?.checked);
          const itemChildren = item.content ?? [];
          const firstPara = itemChildren[0];
          const firstLine = serializeInline(
            firstPara?.type === "paragraph" ? firstPara.content : itemChildren,
            options,
          );
          blocks.push(`${indent}- [${checked ? "x" : " "}] ${firstLine}`);
          if (itemChildren.length > 1) {
            walkDocBlocks(itemChildren.slice(1), blocks, options, `${indent}  `);
          }
        }
        break;
      }
      case "table": {
        const tableMd = serializeTableNode(node, options);
        if (tableMd) blocks.push(tableMd);
        break;
      }
      default: {
        if (node.content) {
          walkDocBlocks(node.content, blocks, options, indent);
        }
      }
    }
  }
}

/**
 * Tiptap JSON 문서에서 검색·봇 문맥 전달·답장 미리보기용 텍스트와 멘션 목록을 추출합니다.
 */
export function extractChatPayloadFromDoc(doc: JSONContent): {
  bodyText: string;
  mentions: ChatMention[];
} {
  const mentions: ChatMention[] = [];
  const seenMentions = new Set<string>();
  const blocks: string[] = [];
  walkDocBlocks(doc.content, blocks, { markdown: false, mentions, seenMentions });
  return {
    bodyText: blocks.join("\n").trim(),
    mentions,
  };
}

/**
 * Tiptap JSON 문서를 피드·가이드 저장용 깔끔한 GFM Markdown 문자열로 변환합니다.
 */
export function tiptapDocToMarkdown(doc: JSONContent): string {
  const blocks: string[] = [];
  walkDocBlocks(doc.content, blocks, { markdown: true });
  return blocks.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function isRichDocEmpty(doc: JSONContent | null | undefined): boolean {
  if (!doc || !Array.isArray(doc.content) || doc.content.length === 0) return true;
  const { bodyText } = extractChatPayloadFromDoc(doc);
  return bodyText.trim().length === 0;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error("파일을 읽는 데 실패했습니다."));
    reader.readAsDataURL(file);
  });
}

export function readImageDimensions(
  file: File,
): Promise<{ width: number; height: number } | null> {
  if (!file.type.startsWith("image/")) return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims =
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null;
      URL.revokeObjectURL(url);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inlineMarkdownToHtml(raw: string): string {
  const escaped = escapeHtml(raw);
  return escaped
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
      const unescapedHref = href.replace(/&amp;/g, "&");
      if (!isSafeLinkUrl(unescapedHref)) return _m;
      return `<a href="${escapeHtml(unescapedHref)}">${label}</a>`;
    })
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/~~([^~\n]+)~~/g, "<s>$1</s>")
    .replace(/==([^=\n]+)==/g, "<mark>$1</mark>")
    .replace(/&lt;u&gt;([^<\n]+)&lt;\/u&gt;/g, "<u>$1</u>")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
}

function splitMdTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function isMdTableSeparator(line: string): boolean {
  const cells = splitMdTableRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

/**
 * 평문 · GFM Markdown · 기존 HTML을 Tiptap 3 초기 HTML로 안전하게 변환합니다.
 */
export function plainOrHtmlToEditorContent(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^<(p|h[1-6]|ul|ol|blockquote|pre|table|div|hr)\b/i.test(trimmed)) {
    return trimmed;
  }

  const lines = trimmed.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fence = line.match(/^```([\w.+-]*)\s*$/);
    if (fence) {
      const lang = fence[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i] ?? "")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length) i += 1;
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      out.push(`<pre><code${cls}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) {
      out.push("<hr />");
      i += 1;
      continue;
    }

    // Heading
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading && heading[1] && heading[2]) {
      const level = heading[1].length;
      out.push(`<h${level}>${inlineMarkdownToHtml(heading[2].trim())}</h${level}>`);
      i += 1;
      continue;
    }

    // GFM Table
    const nextLine = lines[i + 1];
    if (line.includes("|") && nextLine !== undefined && isMdTableSeparator(nextLine)) {
      const headers = splitMdTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        if (!cur.trim() || !cur.includes("|")) break;
        rows.push(splitMdTableRow(cur));
        i += 1;
      }
      const headHtml = `<tr>${headers.map((h) => `<th><p>${inlineMarkdownToHtml(h)}</p></th>`).join("")}</tr>`;
      const bodyHtml = rows
        .map(
          (row) =>
            `<tr>${headers.map((_, ci) => `<td><p>${inlineMarkdownToHtml(row[ci] ?? "")}</p></td>`).join("")}</tr>`,
        )
        .join("");
      out.push(`<table><tbody>${headHtml}${bodyHtml}</tbody></table>`);
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const qLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? "")) {
        qLines.push((lines[i] ?? "").replace(/^\s*>\s?/, ""));
        i += 1;
      }
      out.push(
        `<blockquote>${qLines.map((l) => `<p>${inlineMarkdownToHtml(l)}</p>`).join("")}</blockquote>`,
      );
      continue;
    }

    // Task list (- [ ] / - [x])
    if (/^\s*[-*+]\s+\[([ xX])\]\s*/.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = (lines[i] ?? "").match(/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/);
        if (!m) break;
        const checked = m[1]?.toLowerCase() === "x";
        items.push(
          `<li data-type="taskItem" data-checked="${checked ? "true" : "false"}"><p>${inlineMarkdownToHtml(m[2] ?? "")}</p></li>`,
        );
        i += 1;
      }
      out.push(`<ul data-type="taskList">${items.join("")}</ul>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (
        i < lines.length &&
        /^\s*[-*+]\s+/.test(lines[i] ?? "") &&
        !/^\s*[-*+]\s+\[([ xX])\]/.test(lines[i] ?? "")
      ) {
        items.push(`<li><p>${inlineMarkdownToHtml((lines[i] ?? "").replace(/^\s*[-*+]\s+/, ""))}</p></li>`);
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? "")) {
        items.push(`<li><p>${inlineMarkdownToHtml((lines[i] ?? "").replace(/^\s*\d+\.\s+/, ""))}</p></li>`);
        i += 1;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i] ?? "";
      const peek = lines[i + 1];
      if (
        !cur.trim() ||
        /^```/.test(cur) ||
        /^#{1,3}\s+/.test(cur) ||
        /^\s*>\s?/.test(cur) ||
        /^\s*[-*+]\s+/.test(cur) ||
        /^\s*\d+\.\s+/.test(cur) ||
        /^\s*(?:[-*_]\s*){3,}$/.test(cur) ||
        (cur.includes("|") && peek !== undefined && isMdTableSeparator(peek))
      ) {
        break;
      }
      paraLines.push(inlineMarkdownToHtml(cur));
      i += 1;
    }
    if (paraLines.length > 0) {
      out.push(`<p>${paraLines.join("<br />")}</p>`);
    }
  }

  return out.join("");
}

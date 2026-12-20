import type { JSONContent } from "@tiptap/core";
import { common, createLowlight } from "lowlight";
import type { ChatMention } from "@/shared/api/types";

export const denLowlight = createLowlight(common);

/**
 * Tiptap JSON 문서에서 검색·봇 문맥 전달용 순수 텍스트와 구조화된 멘션 목록을 추출합니다.
 */
export function extractChatPayloadFromDoc(doc: JSONContent): {
  bodyText: string;
  mentions: ChatMention[];
} {
  const mentions: ChatMention[] = [];
  const seenMentions = new Set<string>();

  const walkInline = (nodes?: JSONContent[]): string => {
    if (!nodes) return "";
    let out = "";
    for (const node of nodes) {
      if (node.type === "text") {
        out += node.text ?? "";
      } else if (node.type === "hardBreak") {
        out += "\n";
      } else if (node.type === "denMention") {
        const kind =
          node.attrs?.kind === "bot" || node.attrs?.kind === "entity" ? node.attrs.kind : "user";
        const id = String(node.attrs?.id ?? "");
        const label = String(node.attrs?.label ?? id);
        const prefix = kind === "entity" ? "#" : "@";
        out += `${prefix}${label}`;
        const dedupeKey = `${kind}:${id}`;
        if (id && !seenMentions.has(dedupeKey)) {
          seenMentions.add(dedupeKey);
          mentions.push({ kind, id, label });
        }
      } else if (node.content) {
        out += walkInline(node.content);
      }
    }
    return out;
  };

  const blocks: string[] = [];
  const walkBlocks = (nodes?: JSONContent[], depth = 0): void => {
    if (!nodes) return;
    for (const node of nodes) {
      switch (node.type) {
        case "paragraph":
        case "heading": {
          blocks.push(walkInline(node.content));
          break;
        }
        case "codeBlock": {
          const lang = typeof node.attrs?.language === "string" ? node.attrs.language : "";
          const code = walkInline(node.content);
          blocks.push(`\`\`\`${lang}\n${code}\n\`\`\``);
          break;
        }
        case "blockquote": {
          const inner: string[] = [];
          const prevLen = blocks.length;
          walkBlocks(node.content, depth + 1);
          const added = blocks.splice(prevLen);
          for (const line of added) {
            inner.push(`> ${line}`);
          }
          blocks.push(inner.join("\n"));
          break;
        }
        case "bulletList": {
          for (const item of node.content ?? []) {
            const line = walkInline(item.content?.[0]?.content ?? item.content);
            blocks.push(`- ${line}`);
          }
          break;
        }
        case "orderedList": {
          (node.content ?? []).forEach((item, idx) => {
            const line = walkInline(item.content?.[0]?.content ?? item.content);
            blocks.push(`${idx + 1}. ${line}`);
          });
          break;
        }
        default: {
          if (node.content) {
            walkBlocks(node.content, depth + 1);
          }
        }
      }
    }
  };

  walkBlocks(doc.content);
  return {
    bodyText: blocks.join("\n").trim(),
    mentions,
  };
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

/**
 * 평문 또는 간단한 마크다운 텍스트를 Tiptap 초기 HTML로 안전하게 변환합니다.
 */
export function plainOrHtmlToEditorContent(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^<(p|h[1-6]|ul|ol|blockquote|pre|table|div)\b/i.test(trimmed)) {
    return trimmed;
  }
  const paragraphs = trimmed.split(/\n{2,}/);
  return paragraphs
    .map((block) => {
      const h = block.match(/^(#{1,3})\s+(.+)$/);
      if (h && h[1] && h[2]) {
        const level = h[1].length;
        return `<h${level}>${escapeHtml(h[2])}</h${level}>`;
      }
      return `<p>${escapeHtml(block).replace(/\n/g, "<br />")}</p>`;
    })
    .join("");
}

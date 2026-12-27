export interface DocHeadingItem {
  readonly id: string;
  readonly level: 1 | 2 | 3 | 4;
  readonly text: string;
}

export type SkillNodeKind = "entry" | "reference" | "script" | "asset" | "ontology";

export interface SkillGraphNode {
  readonly id: string;
  readonly kind: SkillNodeKind;
  readonly label: string;
  readonly subPath: string;
  readonly summary: string;
  readonly roleLabel: string;
  readonly meta: string;
  readonly filePath: string | null;
  readonly ontologyKey: string | null;
  readonly column: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SkillGraphEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly explicit: boolean;
}

export interface SkillGraphModel {
  readonly nodes: readonly SkillGraphNode[];
  readonly edges: readonly SkillGraphEdge[];
  readonly width: number;
  readonly height: number;
}

export interface SkillGraphFileInput {
  readonly relPath: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly isBinary: boolean;
  readonly lineCount: number;
  readonly executable?: boolean;
}

export interface SkillGraphBuildInput {
  readonly entryPath: string;
  readonly entryTitle: string;
  readonly entryDescription: string;
  readonly entryMarkdown: string;
  readonly files: readonly SkillGraphFileInput[];
  readonly loadedContents?: Readonly<Record<string, string>>;
  readonly ontologyRefs?: ReadonlyArray<{ targetEntityKey: string; refField: string }>;
}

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

export function stripYamlFrontmatter(markdown: string): {
  frontmatter: Record<string, string>;
  body: string;
} {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n*/.exec(normalized);
  if (!match) {
    return { frontmatter: {}, body: normalized };
  }
  const frontmatter: Record<string, string> = {};
  for (const line of (match[1] ?? "").split("\n")) {
    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/.exec(line.trim());
    if (!kv?.[1] || !kv[2]) continue;
    frontmatter[kv[1].trim().toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, "");
  }
  return {
    frontmatter,
    body: normalized.slice(match[0].length),
  };
}

export function extractMarkdownHeadings(
  markdown: string,
  headingIdPrefix: string,
): DocHeadingItem[] {
  const { body } = stripYamlFrontmatter(markdown);
  const lines = body.split("\n");
  const items: DocHeadingItem[] = [];
  const seen = new Map<string, number>();
  let inFence = false;

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,4})\s+(.+)$/.exec(line);
    if (!match?.[1] || !match[2]) continue;
    const rawText = match[2].trim();
    const cleanText = rawText.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[`*_~]/g, "");
    const base = slugifyHeading(rawText) || "section";
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    items.push({
      id: `${headingIdPrefix}-${count === 0 ? base : `${base}-${count + 1}`}`,
      level: match[1].length as 1 | 2 | 3 | 4,
      text: cleanText,
    });
  }

  return items;
}

export function resolveRelativeDocPath(fromPath: string, rawHref: string): string | null {
  const cleanHref = rawHref.split("#")[0]?.split("?")[0]?.trim() ?? "";
  if (!cleanHref || cleanHref.startsWith("/") || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleanHref)) {
    return null;
  }

  const fromParts = fromPath.replace(/\\/g, "/").split("/");
  fromParts.pop(); // remove filename
  const hrefParts = decodeURIComponent(cleanHref).replace(/\\/g, "/").split("/");

  for (const part of hrefParts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (fromParts.length === 0) return null;
      fromParts.pop();
    } else {
      fromParts.push(part);
    }
  }
  return fromParts.join("/");
}

function classifyFileKind(file: SkillGraphFileInput): SkillNodeKind {
  const lower = file.relPath.toLowerCase();
  if (
    file.executable ||
    lower.startsWith("scripts/") ||
    /\.(sh|bash|zsh|ps1|mjs|cjs|js|ts|py)$/.test(lower)
  ) {
    return "script";
  }
  if (!file.isBinary && /\.(md|mdx|txt)$/.test(lower)) {
    return "reference";
  }
  return "asset";
}

function roleLabelFor(kind: SkillNodeKind, relPath: string): string {
  if (kind === "entry") return "진입점";
  if (kind === "ontology") return "온톨로지";
  if (kind === "script") return "스크립트";
  if (kind === "asset") return "자산 · 템플릿";
  const lower = relPath.toLowerCase();
  if (lower.startsWith("playbooks/")) return "플레이북";
  if (lower.startsWith("glossary/")) return "용어집";
  if (lower.startsWith("templates/")) return "템플릿";
  return "참조 지침";
}

function extractSummaryFromMarkdown(markdown: string, fallback: string): string {
  const { body } = stripYamlFrontmatter(markdown);
  const lines = body
    .replace(/```[\s\S]*?```/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#") && !line.startsWith("|") && !line.startsWith("---"));
  const first = lines[0]
    ?.replace(/^[-*+>\d.\s]+/, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .trim();
  if (!first) return fallback;
  return first.length > 88 ? `${first.slice(0, 85)}…` : first;
}

function formatCompactFileMeta(file: SkillGraphFileInput): string {
  if (file.isBinary) {
    return `${Math.max(1, Math.round(file.sizeBytes / 1024))} KB`;
  }
  return `${file.lineCount}줄`;
}

function extractExplicitReferences(
  fromPath: string,
  markdown: string,
  knownFileMap: ReadonlyMap<string, string>,
): Array<{ targetPath: string; label: string }> {
  const found: Array<{ targetPath: string; label: string }> = [];
  const seen = new Set<string>();
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, "");

  // 1) Markdown links: [label](rel/path.md)
  for (const match of withoutCode.matchAll(/\[([^\]\n]{1,80})\]\(([^)\s]+)\)/g)) {
    const label = (match[1] ?? "").replace(/[`*_~]/g, "").trim();
    const href = match[2] ?? "";
    const resolved = resolveRelativeDocPath(fromPath, href);
    if (!resolved) continue;
    const canonical = knownFileMap.get(resolved.toLowerCase());
    if (!canonical || canonical === fromPath || seen.has(canonical)) continue;
    seen.add(canonical);
    found.push({ targetPath: canonical, label: label.slice(0, 26) || "참조" });
  }

  // 2) Backtick file path mentions: `references/foo.md` or `scripts/bar.sh`
  for (const match of withoutCode.matchAll(/`([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+)`/g)) {
    const raw = (match[1] ?? "").replace(/^\.\//, "");
    const direct = knownFileMap.get(raw.toLowerCase());
    const resolved = resolveRelativeDocPath(fromPath, raw);
    const canonical = direct ?? (resolved ? knownFileMap.get(resolved.toLowerCase()) : undefined);
    if (!canonical || canonical === fromPath || seen.has(canonical)) continue;
    seen.add(canonical);
    found.push({ targetPath: canonical, label: "언급" });
  }

  return found;
}

/**
 * 스킬의 SKILL.md · 하위 파일 · 연결 온톨로지에서 방향성 관계 그래프와 좌표를 계산합니다.
 */
export function buildSkillGraph(input: SkillGraphBuildInput): SkillGraphModel {
  const entryId = input.entryPath;
  const knownFileMap = new Map<string, string>();
  knownFileMap.set(entryId.toLowerCase(), entryId);
  for (const file of input.files) {
    knownFileMap.set(file.relPath.toLowerCase(), file.relPath);
  }

  const rawNodes: Array<Omit<SkillGraphNode, "x" | "y" | "width" | "height">> = [];
  const rawEdges: SkillGraphEdge[] = [];
  const edgeKeys = new Set<string>();

  const pushEdge = (from: string, to: string, label: string, explicit: boolean) => {
    const key = `${from}->${to}`;
    if (from === to || edgeKeys.has(key)) return;
    edgeKeys.add(key);
    rawEdges.push({ id: `e:${key}`, from, to, label, explicit });
  };

  // Entry node (column 0)
  const entryLines = input.entryMarkdown ? input.entryMarkdown.split("\n").length : 0;
  rawNodes.push({
    id: entryId,
    kind: "entry",
    label: entryId.split("/").pop() ?? entryId,
    subPath: entryId,
    summary: input.entryDescription || extractSummaryFromMarkdown(input.entryMarkdown, input.entryTitle),
    roleLabel: "진입점",
    meta: entryLines > 0 ? `${entryLines}줄 · ${input.files.length}개 하위 파일` : `${input.files.length}개 하위 파일`,
    filePath: entryId,
    ontologyKey: null,
    column: 0,
  });

  // Explicit edges from entry
  const entryRefs = extractExplicitReferences(entryId, input.entryMarkdown, knownFileMap);
  const directFromEntry = new Set<string>();
  for (const ref of entryRefs) {
    directFromEntry.add(ref.targetPath);
    pushEdge(entryId, ref.targetPath, ref.label, true);
  }

  // Secondary edges from any loaded sub-documents
  const loadedContents = input.loadedContents ?? {};
  const referencedBySub = new Map<string, string>();
  for (const file of input.files) {
    const text = loadedContents[file.relPath];
    if (!text) continue;
    for (const ref of extractExplicitReferences(file.relPath, text, knownFileMap)) {
      if (ref.targetPath !== entryId) {
        referencedBySub.set(ref.targetPath, file.relPath);
      }
      pushEdge(file.relPath, ref.targetPath, ref.label, true);
    }
  }

  // Classify columns for sub-files
  for (const file of input.files) {
    const kind = classifyFileKind(file);
    const fileText = loadedContents[file.relPath];
    const folder = file.relPath.includes("/") ? file.relPath.split("/").slice(0, -1).join("/") : "";
    const isDepth2 =
      !directFromEntry.has(file.relPath) &&
      (referencedBySub.has(file.relPath) || kind === "script" || kind === "asset" || file.relPath.toLowerCase().startsWith("glossary/"));
    const col = isDepth2 ? 2 : 1;

    rawNodes.push({
      id: file.relPath,
      kind,
      label: file.relPath.split("/").pop() ?? file.relPath,
      subPath: folder || file.relPath,
      summary: fileText
        ? extractSummaryFromMarkdown(fileText, `${roleLabelFor(kind, file.relPath)} 파일`)
        : `${folder ? `${folder}/ · ` : ""}${roleLabelFor(kind, file.relPath)} (${formatCompactFileMeta(file)})`,
      roleLabel: roleLabelFor(kind, file.relPath),
      meta: formatCompactFileMeta(file),
      filePath: file.relPath,
      ontologyKey: null,
      column: col,
    });

    // Ensure no orphan file: connect fallback edge from entry if not referenced anywhere
    const hasIncoming = rawEdges.some((e) => e.to === file.relPath);
    if (!hasIncoming) {
      pushEdge(entryId, file.relPath, "포함 파일", false);
    }
  }

  // Ontology reference nodes (rightmost column)
  const ontologyRefs = input.ontologyRefs ?? [];
  const maxFileCol = rawNodes.reduce((acc, n) => Math.max(acc, n.column), 0);
  const ontologyCol = Math.max(1, maxFileCol + 1);
  const seenOntology = new Set<string>();
  for (const ref of ontologyRefs) {
    if (seenOntology.has(ref.targetEntityKey)) continue;
    seenOntology.add(ref.targetEntityKey);
    const nodeId = `ontology:${ref.targetEntityKey}`;
    rawNodes.push({
      id: nodeId,
      kind: "ontology",
      label: ref.targetEntityKey,
      subPath: `레이어 1 · ${ref.refField}`,
      summary: `이 스킬이 참조하는 조직 온톨로지(${ref.targetEntityKey})입니다.`,
      roleLabel: "온톨로지",
      meta: ref.refField,
      filePath: null,
      ontologyKey: ref.targetEntityKey,
      column: ontologyCol,
    });
    pushEdge(entryId, nodeId, ref.refField, true);
  }

  // Deterministic grid layout
  const NODE_W = 216;
  const NODE_H = 104;
  const COL_GAP = 92;
  const ROW_GAP = 22;
  const PAD_X = 32;
  const PAD_Y = 32;

  const byCol = new Map<number, Array<Omit<SkillGraphNode, "x" | "y" | "width" | "height">>>();
  for (const node of rawNodes) {
    const list = byCol.get(node.column) ?? [];
    list.push(node);
    byCol.set(node.column, list);
  }

  const colIndices = [...byCol.keys()].sort((a, b) => a - b);
  const colIndexRemap = new Map(colIndices.map((c, idx) => [c, idx]));

  const maxRows = Math.max(1, ...colIndices.map((c) => byCol.get(c)?.length ?? 0));
  const totalContentHeight = maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP;
  const canvasHeight = Math.max(400, totalContentHeight + PAD_Y * 2);
  const canvasWidth = Math.max(
    720,
    colIndices.length * NODE_W + Math.max(0, colIndices.length - 1) * COL_GAP + PAD_X * 2,
  );

  const positioned: SkillGraphNode[] = [];
  for (const col of colIndices) {
    const group = byCol.get(col) ?? [];
    const mappedCol = colIndexRemap.get(col) ?? 0;
    const x = PAD_X + mappedCol * (NODE_W + COL_GAP);
    const groupHeight = group.length * NODE_H + Math.max(0, group.length - 1) * ROW_GAP;
    const startY = Math.round((canvasHeight - groupHeight) / 2);

    group.forEach((node, idx) => {
      positioned.push({
        ...node,
        x,
        y: startY + idx * (NODE_H + ROW_GAP),
        width: NODE_W,
        height: NODE_H,
      });
    });
  }

  return {
    nodes: positioned,
    edges: rawEdges,
    width: canvasWidth,
    height: canvasHeight,
  };
}

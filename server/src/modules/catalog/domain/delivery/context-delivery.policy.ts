import type { CatalogItemType } from "../../catalog.facade";
import { sha256Hex } from "../item/skill-governance.policy";

export type ContextBindingMode = "tracked" | "frozen";
export type ContextDriftStatus = "up_to_date" | "outdated" | "drifted" | "frozen";

export interface ContextRevisionFile {
  relPath: string;
  content: string;
  contentHash: string;
}

/**
 * 카탈로그 유형에 따라 프로젝트 Git 내부의 표준 배치 경로를 결정한다.
 * 제품명 점폴더를 두지 않고 docs/guides/ 와 .agents/skills/ 표준 경로를 사용한다.
 */
export function resolveDefaultTargetPath(itemType: CatalogItemType, slug: string): string {
  if (itemType === "guide") {
    return `docs/guides/${slug}.md`;
  }
  return `.agents/skills/${slug}`;
}

/**
 * 단일 가이드 본문 또는 다중 파일 스킬 전체에 대해 결정론적 SHA-256 해시를 계산한다.
 */
export function computeAggregateContentHash(
  contentBody: string | null,
  files: ReadonlyArray<{ relPath: string; content: string }>,
): string {
  const normalizedBody = (contentBody ?? "").replace(/\r\n/g, "\n");
  const sortedFiles = [...files]
    .map((f) => ({
      relPath: f.relPath.replace(/\\/g, "/").replace(/^\/+/, ""),
      content: f.content.replace(/\r\n/g, "\n"),
    }))
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  const payload = JSON.stringify({
    body: normalizedBody,
    files: sortedFiles,
  });
  return `sha256:${sha256Hex(payload)}`;
}

/**
 * 락파일 원본 해시, 로컬 현재 해시, 서버 최신 버전을 비교해 4상태(up_to_date/outdated/drifted/frozen)를 판정한다.
 */
export function evaluateDriftStatus(params: {
  mode: ContextBindingMode;
  lockedVersion: string;
  latestVersion: string;
  baseHash: string;
  observedHash: string | null;
}): ContextDriftStatus {
  if (params.mode === "frozen") {
    return "frozen";
  }
  if (params.observedHash && params.observedHash !== params.baseHash) {
    return "drifted";
  }
  if (params.lockedVersion !== params.latestVersion) {
    return "outdated";
  }
  return "up_to_date";
}

/**
 * 프로젝트 루트 AGENTS.md의 관리 블록(<!-- managed:context:start --> ... <!-- managed:context:end -->) 본문을 생성한다.
 * 프로젝트 고유 설명은 블록 밖에 유지되므로 덮어쓰기 충돌을 방지한다.
 */
export function renderAgentsManagedBlock(
  items: ReadonlyArray<{
    itemType: CatalogItemType;
    canonicalKey: string;
    title: string;
    description: string;
    targetPath: string;
    version: string;
  }>,
): string {
  const guides = items.filter((item) => item.itemType === "guide");
  const skills = items.filter((item) => item.itemType === "skill");

  const lines: string[] = [
    "<!-- managed:context:start -->",
    "## 조직 표준 규칙 · 스킬 (`.agents/context.lock.json` 관리)",
    "",
  ];

  if (guides.length > 0) {
    lines.push("### 작업 전 필수 읽기 (가이드)", "");
    lines.push("| 규칙 | 경로 | 버전 | 요약 |");
    lines.push("| --- | --- | --- | --- |");
    for (const g of guides) {
      lines.push(`| ${g.title} | \`${g.targetPath}\` | \`v${g.version}\` | ${g.description} |`);
    }
    lines.push("");
  }

  if (skills.length > 0) {
    lines.push("### 채택 스킬 (`.agents/skills/`)", "");
    for (const s of skills) {
      lines.push(`- **${s.title}** (\`${s.targetPath}/SKILL.md\`, \`v${s.version}\`): ${s.description}`);
    }
    lines.push("");
  }

  lines.push("<!-- managed:context:end -->");
  return lines.join("\n");
}

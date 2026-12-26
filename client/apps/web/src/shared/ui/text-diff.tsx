import { useMemo } from "react";
import { Badge } from "@haekii-studio/ui-react";

interface TextDiffProps {
  before: string;
  after: string;
  beforeLabel?: string;
  afterLabel?: string;
}

interface DiffLine {
  kind: "ctx" | "add" | "del";
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

/**
 * 줄 단위 LCS 기반 간결한 통합 Diff 계산기.
 * 지나치게 긴 문서(합계 1,200줄 초과)는 성능을 위해 접두·접미 비교로 안전하게 폴백합니다.
 */
function computeLineDiff(before: string, after: string): DiffLine[] {
  const a = before.replace(/\r\n/g, "\n").split("\n");
  const b = after.replace(/\r\n/g, "\n").split("\n");

  if (a.length * b.length > 360_000) {
    const lines: DiffLine[] = [];
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
      lines.push({ kind: "ctx", oldLine: prefix + 1, newLine: prefix + 1, text: a[prefix] ?? "" });
      prefix += 1;
    }
    let suffix = 0;
    while (
      suffix < a.length - prefix &&
      suffix < b.length - prefix &&
      a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
    ) {
      suffix += 1;
    }
    for (let i = prefix; i < a.length - suffix; i += 1) {
      lines.push({ kind: "del", oldLine: i + 1, newLine: null, text: a[i] ?? "" });
    }
    for (let j = prefix; j < b.length - suffix; j += 1) {
      lines.push({ kind: "add", oldLine: null, newLine: j + 1, text: b[j] ?? "" });
    }
    for (let k = 0; k < suffix; k += 1) {
      const ai = a.length - suffix + k;
      const bi = b.length - suffix + k;
      lines.push({ kind: "ctx", oldLine: ai + 1, newLine: bi + 1, text: a[ai] ?? "" });
    }
    return lines;
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      result.push({ kind: "ctx", oldLine: i + 1, newLine: j + 1, text: a[i] ?? "" });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      result.push({ kind: "del", oldLine: i + 1, newLine: null, text: a[i] ?? "" });
      i += 1;
    } else {
      result.push({ kind: "add", oldLine: null, newLine: j + 1, text: b[j] ?? "" });
      j += 1;
    }
  }
  while (i < m) {
    result.push({ kind: "del", oldLine: i + 1, newLine: null, text: a[i] ?? "" });
    i += 1;
  }
  while (j < n) {
    result.push({ kind: "add", oldLine: null, newLine: j + 1, text: b[j] ?? "" });
    j += 1;
  }
  return result;
}

export function TextDiff({ before, after, beforeLabel, afterLabel }: TextDiffProps) {
  const { lines, added, removed } = useMemo(() => {
    const computed = computeLineDiff(before, after);
    let addCount = 0;
    let delCount = 0;
    for (const line of computed) {
      if (line.kind === "add") addCount += 1;
      else if (line.kind === "del") delCount += 1;
    }
    return { lines: computed, added: addCount, removed: delCount };
  }, [before, after]);

  return (
    <div className="cowork-diff-box">
      <div className="cowork-diff-head">
        <span className="cowork-muted">
          {beforeLabel ?? "이전"} → {afterLabel ?? "제안"}
        </span>
        <div className="cowork-row" style={{ gap: "var(--hkui-sys-space-2xs)" }}>
          <Badge color="success" variant="filled-outlined" size="xs">
            +{added}
          </Badge>
          <Badge color="danger" variant="filled-outlined" size="xs">
            -{removed}
          </Badge>
        </div>
      </div>

      {added === 0 && removed === 0 ? (
        <div className="cowork-diff-empty">본문 내용 변경 사항이 없습니다.</div>
      ) : (
        <div className="cowork-diff-scroll" role="region" aria-label="변경 내용 비교">
          {lines.map((line, index) => (
            <div key={index} className="cowork-diff-line" data-kind={line.kind}>
              <span className="cowork-diff-ln" aria-hidden="true">
                {line.oldLine ?? ""}
              </span>
              <span className="cowork-diff-ln" aria-hidden="true">
                {line.newLine ?? ""}
              </span>
              <span className="cowork-diff-sign" aria-hidden="true">
                {line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}
              </span>
              <span className="cowork-diff-text">{line.text || " "}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const CJK_CHAR_PATTERN =
  /[\u1100-\u11FF\u3040-\u30FF\u3130-\u318F\u4E00-\u9FFF\uAC00-\uD7A3\uF900-\uFAFF]/g;

/**
 * CJK 문자(약 1.5자/토큰)와 ASCII·기타 문자(약 4자/토큰)를 분리 계산하는 결정론적 토큰 추정기입니다.
 * 외부 토크나이저 의존 없이 catalog·assistant 계층이 동일한 예산 수치를 산출하도록 shared/domain에 둡니다.
 */
export function estimateTextTokens(text: string | null | undefined): number {
  if (!text || text.trim().length === 0) {
    return 0;
  }
  const cjkMatches = text.match(CJK_CHAR_PATTERN);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const otherCount = text.length - cjkCount;
  return Math.max(1, Math.ceil(cjkCount / 1.5 + otherCount / 4));
}

export function estimateMcpToolTokens(input: {
  name: string;
  description?: string | null;
  inputJsonSchema?: Record<string, unknown> | null;
}): number {
  const payload = JSON.stringify({
    name: input.name,
    description: input.description ?? "",
    inputSchema: input.inputJsonSchema ?? {},
  });
  return estimateTextTokens(payload);
}

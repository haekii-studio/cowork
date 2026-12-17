import { BusinessException } from "../error/business-exception";
import { CommonErrorCode } from "../error/error-code";

export interface KeysetCursorPayload {
  sort: string;
  key: string;
  id: string;
}

export interface CursorSlice<T> {
  items: T[];
  nextCursor: string | null;
}

export function encodeCursor(payload: KeysetCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(raw: string, expectedSort: string): KeysetCursorPayload {
  try {
    const decoded = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as unknown;
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof (decoded as Record<string, unknown>).sort !== "string" ||
      typeof (decoded as Record<string, unknown>).key !== "string" ||
      typeof (decoded as Record<string, unknown>).id !== "string"
    ) {
      throw new Error("Invalid cursor shape");
    }
    const payload = decoded as KeysetCursorPayload;
    if (payload.sort !== expectedSort) {
      throw new Error("Sort mismatch");
    }
    return payload;
  } catch {
    throw new BusinessException(
      CommonErrorCode.INVALID_REQUEST,
      "올바르지 않거나 정렬 기준이 다른 커서입니다.",
      [{ field: "cursor", message: "유효한 커서 값이 아닙니다." }],
    );
  }
}

export function buildCursorSlice<T>(
  rows: T[],
  size: number,
  sort: string,
  extractKey: (row: T) => { key: string; id: string },
): CursorSlice<T> {
  const hasMore = rows.length > size;
  const items = hasMore ? rows.slice(0, size) : rows;
  const lastItem = items[items.length - 1];
  const nextCursor =
    hasMore && lastItem
      ? encodeCursor({
          sort,
          ...extractKey(lastItem),
        })
      : null;
  return { items, nextCursor };
}

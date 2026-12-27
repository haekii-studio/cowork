import {
  buildAuthHeaders,
  getFetchCredentials,
  resolveApiUrl,
} from "./host-connection";

export interface ProblemDetailsPayload {
  title: string;
  status: number;
  detail: string;
  code: string;
  traceId?: string;
  errors?: Array<{ field: string; message: string }>;
}

export class ProblemDetailsError extends Error {
  readonly status: number;
  readonly code: string;
  readonly traceId?: string;
  readonly fieldErrors?: Array<{ field: string; message: string }>;

  constructor(payload: ProblemDetailsPayload) {
    super(payload.detail || payload.title);
    this.name = "ProblemDetailsError";
    this.status = payload.status;
    this.code = payload.code;
    this.traceId = payload.traceId;
    this.fieldErrors = payload.errors;
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = buildAuthHeaders(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(resolveApiUrl(path), {
    ...init,
    headers,
    credentials: getFetchCredentials(),
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get("content-type") ?? "";
  const isJson = contentType.includes("json");
  const data = isJson ? ((await res.json()) as unknown) : await res.text();

  if (!res.ok) {
    if (isJson && typeof data === "object" && data !== null && "detail" in data) {
      throw new ProblemDetailsError(data as ProblemDetailsPayload);
    }
    throw new ProblemDetailsError({
      title: res.statusText || "Request Failed",
      status: res.status,
      detail: typeof data === "string" && data ? data : "요청 처리에 실패했습니다.",
      code: "HTTP_ERROR",
    });
  }

  return data as T;
}

export function buildQueryString(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      sp.set(k, String(v));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : "";
}

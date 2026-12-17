import type { FieldError } from "./business-exception";

/**
 * RFC 9457 (application/problem+json) 표준 에러 응답 본문입니다.
 */
export interface ProblemDetails {
  title: string;
  status: number;
  detail: string;
  code: string;
  traceId: string;
  errors?: ReadonlyArray<FieldError>;
}

const HTTP_TITLES: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  409: "Conflict",
  415: "Unsupported Media Type",
  422: "Unprocessable Entity",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
};

export function httpStatusTitle(status: number): string {
  return HTTP_TITLES[status] ?? "Error";
}

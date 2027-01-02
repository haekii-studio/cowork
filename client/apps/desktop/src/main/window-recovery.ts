import fs from "node:fs";
import path from "node:path";

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_WINDOW_MS = 30_000;
const MAX_LOG_BYTES = 1024 * 1024;

export interface WindowRecoveryGuardOptions {
  maxAttempts?: number;
  windowMs?: number;
  nowFn?: () => number;
}

export interface RecoveryDecision {
  shouldReload: boolean;
  attemptCount: number;
}

/**
 * 일정 시간 창 안에서 반복되는 렌더러 크래시·로드 실패의 무한 재로드 루프를 방지합니다.
 */
export class WindowRecoveryGuard {
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly nowFn: () => number;
  private failures: number[] = [];

  constructor(options: WindowRecoveryGuardOptions = {}) {
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
    this.nowFn = options.nowFn ?? Date.now;
  }

  recordFailure(): RecoveryDecision {
    const now = this.nowFn();
    this.failures = this.failures.filter((ts) => now - ts <= this.windowMs);
    this.failures.push(now);
    const attemptCount = this.failures.length;
    return {
      shouldReload: attemptCount <= this.maxAttempts,
      attemptCount,
    };
  }

  reset(): void {
    this.failures = [];
  }
}

/**
 * 데스크톱 렌더러·GPU 크래시 진단 정보를 userData/logs/desktop-renderer.log(JSONL)에 기록합니다.
 * 로깅 실패가 앱 종료나 복구 흐름을 방해하지 않도록 예외를 삼킵니다.
 */
export function appendDesktopDiagnosticLog(
  userDataDir: string,
  event: string,
  detail: Record<string, unknown>,
): void {
  try {
    const logDir = path.join(userDataDir, "logs");
    const logPath = path.join(logDir, "desktop-renderer.log");
    fs.mkdirSync(logDir, { recursive: true });

    try {
      const stat = fs.statSync(logPath);
      if (stat.size >= MAX_LOG_BYTES) {
        const rotatedPath = `${logPath}.1`;
        try {
          fs.rmSync(rotatedPath, { force: true });
        } catch {
          // 기존 백업 파일 제거 실패는 무시하고 덮어쓰기를 시도합니다.
        }
        fs.renameSync(logPath, rotatedPath);
      }
    } catch {
      // 로그 파일이 아직 없는 경우 그대로 생성합니다.
    }

    const line = `${JSON.stringify({ ts: new Date().toISOString(), event, ...detail })}\n`;
    fs.appendFileSync(logPath, line, "utf8");
  } catch {
    // 진단 로그 기록 실패로 인해 복구 절차가 중단되면 안 됩니다.
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * 반복 크래시로 자동 재로드를 중단했을 때 빈 검은 화면 대신 보여줄 복구 안내 페이지 URL을 만듭니다.
 */
export function buildRecoveryPageDataUrl(
  originUrl: string,
  reason: string,
  scheme: "light" | "dark",
): string {
  const isDark = scheme === "dark";
  const bg = isDark ? "#14161b" : "#f4f4f6";
  const cardBg = isDark ? "#1c1f26" : "#ffffff";
  const border = isDark ? "#2d313b" : "#e4e4e7";
  const text = isDark ? "#f4f4f6" : "#14161b";
  const muted = isDark ? "#9ca3af" : "#6b7280";
  const btnBg = isDark ? "#f4f4f6" : "#14161b";
  const btnText = isDark ? "#14161b" : "#ffffff";
  const safeReason = escapeHtml(reason);
  const safeOrigin = escapeHtml(originUrl);

  const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>Fellow 복구 안내</title>
<style>
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; font-family: system-ui, -apple-system, "Pretendard", sans-serif; background: ${bg}; color: ${text}; }
  body { display: grid; place-items: center; padding: 24px; }
  .card { width: 100%; max-width: 420px; background: ${cardBg}; border: 1px solid ${border}; border-radius: 14px; padding: 28px 24px; text-align: center; }
  h1 { margin: 0 0 10px; font-size: 18px; font-weight: 600; letter-spacing: -0.02em; }
  p { margin: 0 0 16px; font-size: 13.5px; line-height: 1.55; color: ${muted}; word-break: keep-all; }
  .code { display: inline-block; margin-bottom: 20px; padding: 4px 10px; border-radius: 6px; background: ${bg}; border: 1px solid ${border}; font-size: 12px; color: ${muted}; font-family: ui-monospace, SFMono-Regular, monospace; }
  a.btn { display: inline-flex; align-items: center; justify-content: center; height: 38px; padding: 0 18px; border-radius: 9px; background: ${btnBg}; color: ${btnText}; text-decoration: none; font-size: 13.5px; font-weight: 500; }
  a.btn:hover { opacity: 0.9; }
</style>
</head>
<body>
  <main class="card">
    <h1>화면이 반복해서 중단되었어요</h1>
    <p>안전을 위해 자동 새로고침을 멈췄습니다. 아래 버튼을 눌러 Fellow를 다시 불러오거나, 문제가 계속되면 앱을 다시 실행해 주세요.</p>
    <div class="code">${safeReason}</div>
    <div><a class="btn" href="${safeOrigin}">다시 불러오기</a></div>
  </main>
</body>
</html>`;

  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

import type { ChildProcess } from "node:child_process";
import readline from "node:readline";
import type { ProcessTreeTracker } from "../../process/windows-job.js";

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export class JsonRpcError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(error: JsonRpcErrorObject) {
    super(error.message);
    this.name = "JsonRpcError";
    this.code = error.code;
    this.data = error.data;
  }
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export type JsonRpcNotificationHandler = (method: string, params: unknown) => void;
export type JsonRpcServerRequestHandler = (method: string, params: unknown) => Promise<unknown>;

/**
 * Codex `app-server`와 Antigravity `agy acp`가 공통으로 사용하는
 * 양방향 JSON-RPC 2.0 over stdio(JSONL) 클라이언트입니다.
 */
export class JsonRpcStdioClient {
  private readonly child: ChildProcess;
  private readonly tracker: ProcessTreeTracker | undefined;
  private readonly rl: readline.Interface | null;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly notificationHandlers = new Set<JsonRpcNotificationHandler>();
  private serverRequestHandler: JsonRpcServerRequestHandler | null = null;
  private nextId = 1;
  private closed = false;
  private closePromise: Promise<void> | null = null;
  private readonly stderrTail: string[] = [];

  constructor(child: ChildProcess, tracker?: ProcessTreeTracker) {
    this.child = child;
    this.tracker = tracker;
    this.rl = child.stdout ? readline.createInterface({ input: child.stdout }) : null;

    this.rl?.on("line", (line) => {
      this.handleLine(line);
    });

    child.stderr?.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8").trim();
      if (!text) return;
      this.stderrTail.push(text);
      if (this.stderrTail.length > 20) {
        this.stderrTail.shift();
      }
    });

    child.once("exit", (code, signal) => {
      const reason = signal
        ? `프로세스가 시그널(${signal})로 종료되었습니다.`
        : `프로세스가 종료되었습니다(code=${code ?? "unknown"}).`;
      this.failAllPending(new Error(reason));
    });

    child.once("error", (err) => {
      this.failAllPending(err);
    });
  }

  get isAlive(): boolean {
    return !this.closed && this.child.exitCode === null && !this.child.killed;
  }

  get lastStderr(): string {
    return this.stderrTail.join("\n").slice(-2_000);
  }

  onNotification(handler: JsonRpcNotificationHandler): () => void {
    this.notificationHandlers.add(handler);
    return () => {
      this.notificationHandlers.delete(handler);
    };
  }

  setServerRequestHandler(handler: JsonRpcServerRequestHandler | null): void {
    this.serverRequestHandler = handler;
  }

  request<T = unknown>(method: string, params?: unknown, timeoutMs = 30_000): Promise<T> {
    if (this.closed || !this.child.stdin || this.child.stdin.destroyed) {
      return Promise.reject(new Error(`JSON-RPC 연결이 이미 닫혀 있습니다(${method}).`));
    }

    const id = this.nextId;
    this.nextId += 1;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`JSON-RPC 요청 시간이 초과되었습니다(${method}, ${timeoutMs}ms).`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });

      this.writeMessage({
        jsonrpc: "2.0",
        id,
        method,
        ...(params !== undefined ? { params } : {}),
      });
    });
  }

  notify(method: string, params?: unknown): void {
    if (this.closed || !this.child.stdin || this.child.stdin.destroyed) return;
    this.writeMessage({
      jsonrpc: "2.0",
      method,
      ...(params !== undefined ? { params } : {}),
    });
  }

  close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closed = true;
    this.failAllPending(new Error("JSON-RPC 연결이 닫혔습니다."));
    this.rl?.close();

    this.closePromise = (async () => {
      try {
        this.child.stdin?.end();
      } catch {
        // 이미 닫힌 stdin은 무시합니다.
      }
      if (this.child.pid) {
        if (this.tracker) {
          await this.tracker.terminate(this.child.pid);
        } else {
          try {
            this.child.kill();
          } catch {
            // 이미 종료됨
          }
        }
      }
    })();

    return this.closePromise;
  }

  private writeMessage(message: Record<string, unknown>): void {
    try {
      this.child.stdin?.write(`${JSON.stringify(message)}\n`);
    } catch {
      // 파이프가 이미 닫힌 경우 exit 핸들러에서 정리합니다.
    }
  }

  private handleLine(rawLine: string): void {
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      // JSONL 이외 진단 로그는 무시합니다.
      return;
    }

    const hasId = "id" in parsed && (typeof parsed.id === "number" || typeof parsed.id === "string");
    const hasMethod = typeof parsed.method === "string";

    // 응답 (id만 있고 method 없음)
    if (hasId && !hasMethod && typeof parsed.id === "number") {
      const waiter = this.pending.get(parsed.id);
      if (!waiter) return;
      clearTimeout(waiter.timer);
      this.pending.delete(parsed.id);

      if (parsed.error && typeof parsed.error === "object") {
        const errObj = parsed.error as Partial<JsonRpcErrorObject>;
        waiter.reject(
          new JsonRpcError({
            code: typeof errObj.code === "number" ? errObj.code : -32603,
            message: typeof errObj.message === "string" ? errObj.message : "JSON-RPC 오류",
            data: errObj.data,
          }),
        );
      } else {
        waiter.resolve(parsed.result);
      }
      return;
    }

    // 서버→클라이언트 요청 (id + method)
    if (hasId && hasMethod) {
      const id = parsed.id;
      const method = parsed.method as string;
      const handler = this.serverRequestHandler;
      if (!handler) {
        this.writeMessage({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `지원하지 않는 요청입니다: ${method}` },
        });
        return;
      }
      void handler(method, parsed.params)
        .then((result) => {
          this.writeMessage({ jsonrpc: "2.0", id, result });
        })
        .catch((err: unknown) => {
          this.writeMessage({
            jsonrpc: "2.0",
            id,
            error: {
              code: -32000,
              message: err instanceof Error ? err.message : "클라이언트 요청 처리 실패",
            },
          });
        });
      return;
    }

    // 알림 (method만 존재)
    if (hasMethod) {
      const method = parsed.method as string;
      for (const handler of this.notificationHandlers) {
        try {
          handler(method, parsed.params);
        } catch {
          // 개별 알림 핸들러 예외가 전체 수신 루프를 깨지 않도록 격리합니다.
        }
      }
    }
  }

  private failAllPending(error: Error): void {
    this.closed = true;
    for (const [id, waiter] of this.pending.entries()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
      this.pending.delete(id);
    }
  }
}

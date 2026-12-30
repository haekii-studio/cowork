import { Notification, type BrowserWindow } from "electron";
import {
  DESKTOP_IPC_CHANNELS,
  type ConnectionCatalogDocument,
  type HostBackgroundStateMap,
  type HostBackgroundStatus,
  type HostProfile,
} from "@cowork/desktop-contract";
import type { HostIdentityGuard } from "./host-client.js";

const PING_INTERVAL_MS = 25_000;
const RECONNECT_DELAYS_MS = [2_000, 4_000, 8_000, 16_000, 30_000] as const;

interface HostWorker {
  readonly connectionId: string;
  key: string;
  disposed: boolean;
  attempt: number;
  socket: WebSocket | null;
  abortController: AbortController;
  pingTimer: ReturnType<typeof setInterval> | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
}

interface NotificationPayload {
  title?: string;
  body?: string;
  deepLinkPath?: string | null;
}

/**
 * 비활성 Cowork 호스트의 알림을 Electron Main 프로세스에서 경량 WebSocket(일회용 WS 티켓 인증)으로 수신해
 * 배지 상태 IPC와 OS 네이티브 알림을 전달합니다.
 */
export class BackgroundHostMonitor {
  private readonly workers = new Map<string, HostWorker>();
  private readonly states = new Map<string, HostBackgroundStatus>();
  private readonly hostGuard: HostIdentityGuard;
  private readonly getMainWindow: () => BrowserWindow | null;
  private readonly appVersion: string;
  private readonly onUnreadTotalChanged?: (total: number) => void;
  private readonly onNotificationShown?: () => void;
  private readonly iconPath?: string;
  private lastUnreadTotal = 0;
  private disposed = false;

  constructor(options: {
    hostGuard: HostIdentityGuard;
    getMainWindow: () => BrowserWindow | null;
    appVersion: string;
    iconPath?: string;
    onUnreadTotalChanged?: (total: number) => void;
    onNotificationShown?: () => void;
  }) {
    this.hostGuard = options.hostGuard;
    this.getMainWindow = options.getMainWindow;
    this.appVersion = options.appVersion;
    this.iconPath = options.iconPath;
    this.onUnreadTotalChanged = options.onUnreadTotalChanged;
    this.onNotificationShown = options.onNotificationShown;
  }

  getStateSnapshot(): HostBackgroundStateMap {
    const out: HostBackgroundStateMap = {};
    for (const [id, status] of this.states.entries()) {
      out[id] = status;
    }
    return out;
  }

  syncCatalog(catalog: ConnectionCatalogDocument): void {
    if (this.disposed) return;

    const activeId = catalog.activeConnectionId;
    const validIds = new Set(Object.keys(catalog.profiles));

    for (const id of Array.from(this.states.keys())) {
      if (!validIds.has(id)) {
        this.states.delete(id);
      }
    }

    for (const [id, worker] of Array.from(this.workers.entries())) {
      const profile = catalog.profiles[id];
      const credential = catalog.credentials[id];
      const nextKey = profile && credential ? `${profile.serverUrl}|${profile.hostId ?? ""}|${credential.accessToken}` : "";
      if (!profile || !credential?.accessToken || id === activeId || worker.key !== nextKey) {
        this.stopWorker(id);
      }
    }

    for (const profile of Object.values(catalog.profiles)) {
      const id = profile.connectionId;
      if (id === activeId) {
        this.setStatus(id, {
          state: "active",
          unreadNotifications: 0,
          lastNotificationTitle: null,
          lastError: null,
        });
        continue;
      }

      const credential = catalog.credentials[id];
      if (!credential?.accessToken) {
        this.setStatus(id, {
          state: "unauthorized",
          unreadNotifications: 0,
          lastNotificationTitle: null,
          lastError: null,
        });
        continue;
      }

      if (!this.workers.has(id)) {
        const key = `${profile.serverUrl}|${profile.hostId ?? ""}|${credential.accessToken}`;
        this.startWorker(profile, credential.accessToken, key);
      }
    }

    this.pushState();
  }

  dispose(): void {
    this.disposed = true;
    for (const id of Array.from(this.workers.keys())) {
      this.stopWorker(id);
    }
    this.states.clear();
    this.emitUnreadTotal();
  }

  private startWorker(profile: HostProfile, accessToken: string, key: string): void {
    const worker: HostWorker = {
      connectionId: profile.connectionId,
      key,
      disposed: false,
      attempt: 0,
      socket: null,
      abortController: new AbortController(),
      pingTimer: null,
      reconnectTimer: null,
    };
    this.workers.set(profile.connectionId, worker);
    void this.connectWorker(worker, profile, accessToken);
  }

  private stopWorker(connectionId: string): void {
    const worker = this.workers.get(connectionId);
    if (!worker) return;
    worker.disposed = true;
    worker.abortController.abort();
    if (worker.pingTimer) {
      clearInterval(worker.pingTimer);
      worker.pingTimer = null;
    }
    if (worker.reconnectTimer) {
      clearTimeout(worker.reconnectTimer);
      worker.reconnectTimer = null;
    }
    if (worker.socket) {
      try {
        worker.socket.close(1000, "Switched or stopped");
      } catch {
        // 이미 종료된 소켓의 예외는 무시합니다.
      }
      worker.socket = null;
    }
    this.workers.delete(connectionId);
  }

  private async connectWorker(
    worker: HostWorker,
    profile: HostProfile,
    accessToken: string,
  ): Promise<void> {
    if (worker.disposed || this.disposed) return;

    this.setStatus(profile.connectionId, { state: "connecting", lastError: null });
    this.pushState();

    // 저장된 토큰 전송 전에 hostId 일치를 먼저 검증합니다.
    const verified = await this.hostGuard.ensureVerifiedBeforeAuth(profile);
    if (worker.disposed || this.disposed) return;
    if (!verified.ok) {
      this.setStatus(profile.connectionId, {
        state: verified.reason === "HOST_MISMATCH" ? "host_mismatch" : "disconnected",
        lastError: verified.detail,
      });
      this.pushState();
      if (verified.reason !== "HOST_MISMATCH") {
        this.scheduleReconnect(worker, profile, accessToken);
      }
      return;
    }

    const authHeaders = {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      "User-Agent": `Cowork Desktop/${this.appVersion} (${process.platform})`,
    };

    try {
      const notifRes = await fetch(
        `${profile.serverUrl}/api/v1/notifications?unreadOnly=true&limit=1`,
        { headers: authHeaders, signal: worker.abortController.signal },
      );
      if (worker.disposed || this.disposed) return;
      if (notifRes.status === 401) {
        this.setStatus(profile.connectionId, {
          state: "unauthorized",
          lastError: "세션이 만료되었어요. 다시 로그인해 주세요.",
        });
        this.pushState();
        return;
      }
      if (notifRes.ok) {
        const data = (await notifRes.json()) as { unreadCount?: number };
        if (typeof data.unreadCount === "number" && Number.isFinite(data.unreadCount)) {
          this.setStatus(profile.connectionId, {
            unreadNotifications: Math.max(0, Math.floor(data.unreadCount)),
          });
        }
      }
    } catch {
      if (worker.disposed || this.disposed) return;
      this.setStatus(profile.connectionId, { state: "disconnected" });
      this.pushState();
      this.scheduleReconnect(worker, profile, accessToken);
      return;
    }

    let ticket: string;
    try {
      const ticketRes = await fetch(`${profile.serverUrl}/api/v1/auth/ws-ticket`, {
        method: "POST",
        headers: authHeaders,
        signal: worker.abortController.signal,
      });
      if (worker.disposed || this.disposed) return;
      if (ticketRes.status === 401) {
        this.setStatus(profile.connectionId, {
          state: "unauthorized",
          lastError: "세션이 만료되었어요. 다시 로그인해 주세요.",
        });
        this.pushState();
        return;
      }
      if (!ticketRes.ok) {
        throw new Error(`HTTP ${ticketRes.status}`);
      }
      const data = (await ticketRes.json()) as { ticket?: string };
      if (!data.ticket) {
        throw new Error("Missing WS ticket");
      }
      ticket = data.ticket;
    } catch (err: unknown) {
      if (worker.disposed || this.disposed) return;
      this.setStatus(profile.connectionId, {
        state: "disconnected",
        lastError: err instanceof Error ? err.message : "WS 티켓 발급 실패",
      });
      this.pushState();
      this.scheduleReconnect(worker, profile, accessToken);
      return;
    }

    const wsBase = profile.serverUrl.replace(/^http/i, "ws");
    const wsUrl = `${wsBase}/ws/messages?ticket=${encodeURIComponent(ticket)}`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch (err: unknown) {
      this.setStatus(profile.connectionId, {
        state: "disconnected",
        lastError: err instanceof Error ? err.message : "WebSocket 연결 실패",
      });
      this.pushState();
      this.scheduleReconnect(worker, profile, accessToken);
      return;
    }

    worker.socket = ws;

    ws.addEventListener("open", () => {
      if (worker.disposed || this.disposed) {
        ws.close();
        return;
      }
      worker.attempt = 0;
      this.setStatus(profile.connectionId, { state: "connected", lastError: null });
      this.pushState();
      worker.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping" }));
        }
      }, PING_INTERVAL_MS);
    });

    ws.addEventListener("message", (event) => {
      if (worker.disposed || typeof event.data !== "string") return;
      try {
        const payload = JSON.parse(event.data) as {
          type?: string;
          notification?: NotificationPayload;
        };
        if (payload.type === "notification.created" && payload.notification) {
          this.handleNotificationCreated(profile, payload.notification);
        }
      } catch {
        // 잘못된 프레임은 무시합니다.
      }
    });

    ws.addEventListener("close", (event) => {
      if (worker.pingTimer) {
        clearInterval(worker.pingTimer);
        worker.pingTimer = null;
      }
      if (worker.socket === ws) {
        worker.socket = null;
      }
      if (worker.disposed || this.disposed) return;

      if (event.code === 4001 || event.code === 4002) {
        this.setStatus(profile.connectionId, {
          state: "unauthorized",
          lastError: "다른 기기에서 로그아웃되었거나 세션이 만료되었어요.",
        });
        this.pushState();
        return;
      }

      this.setStatus(profile.connectionId, { state: "disconnected" });
      this.pushState();
      this.scheduleReconnect(worker, profile, accessToken);
    });

    ws.addEventListener("error", () => {
      // 재연결은 close 이벤트에서 일괄 처리합니다.
    });
  }

  private scheduleReconnect(
    worker: HostWorker,
    profile: HostProfile,
    accessToken: string,
  ): void {
    if (worker.disposed || this.disposed || worker.reconnectTimer) return;
    const delay =
      RECONNECT_DELAYS_MS[Math.min(worker.attempt, RECONNECT_DELAYS_MS.length - 1)] ?? 30_000;
    worker.attempt += 1;
    worker.reconnectTimer = setTimeout(() => {
      worker.reconnectTimer = null;
      void this.connectWorker(worker, profile, accessToken);
    }, delay);
  }

  private handleNotificationCreated(
    profile: HostProfile,
    notification: NotificationPayload,
  ): void {
    const prev = this.states.get(profile.connectionId);
    const title = notification.title?.trim() || "새 알림";
    const body = notification.body?.trim() || "";
    this.setStatus(profile.connectionId, {
      unreadNotifications: (prev?.unreadNotifications ?? 0) + 1,
      lastNotificationTitle: title,
    });
    this.pushState();

    if (Notification.isSupported()) {
      const osNotif = new Notification({
        title: `[${profile.label}] ${title}`,
        body,
        ...(this.iconPath ? { icon: this.iconPath } : {}),
      });
      osNotif.on("click", () => {
        const win = this.getMainWindow();
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
          win.webContents.send(DESKTOP_IPC_CHANNELS.hostsNotificationActivated, {
            connectionId: profile.connectionId,
            deepLinkPath: notification.deepLinkPath ?? null,
          });
        }
      });
      osNotif.show();
      this.onNotificationShown?.();
    }
  }

  private setStatus(
    connectionId: string,
    patch: Partial<Omit<HostBackgroundStatus, "connectionId" | "updatedAt">>,
  ): void {
    const prev = this.states.get(connectionId);
    this.states.set(connectionId, {
      connectionId,
      state: patch.state ?? prev?.state ?? "disconnected",
      unreadNotifications: patch.unreadNotifications ?? prev?.unreadNotifications ?? 0,
      lastNotificationTitle:
        patch.lastNotificationTitle !== undefined
          ? patch.lastNotificationTitle
          : (prev?.lastNotificationTitle ?? null),
      lastError: patch.lastError !== undefined ? patch.lastError : (prev?.lastError ?? null),
      updatedAt: new Date().toISOString(),
    });
  }

  private pushState(): void {
    this.emitUnreadTotal();
    const win = this.getMainWindow();
    if (!win || win.isDestroyed()) return;
    win.webContents.send(DESKTOP_IPC_CHANNELS.hostsBackgroundChanged, this.getStateSnapshot());
  }

  private emitUnreadTotal(): void {
    let total = 0;
    for (const status of this.states.values()) {
      if (status.state !== "active") {
        total += status.unreadNotifications;
      }
    }
    if (total !== this.lastUnreadTotal) {
      this.lastUnreadTotal = total;
      this.onUnreadTotalChanged?.(total);
    }
  }
}

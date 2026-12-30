export interface WebPushPayload {
  readonly title: string;
  readonly body: string;
  readonly tag: string;
  readonly deepLinkPath: string;
  readonly roomId?: string | null;
  readonly roomPublicId?: string | null;
  readonly unreadCount?: number;
  readonly kind: "chat_message" | "notification" | "test";
  readonly icon?: string | null;
  readonly silent?: boolean;
  readonly renotify?: boolean;
}

export interface VapidKeyPair {
  readonly publicKey: string;
  readonly privateKey: string;
}

export interface VapidCredentials {
  readonly publicKey: string;
  readonly privateKey: string;
  readonly subject: string;
}

export type WebPushSendResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly expired: boolean;
      readonly statusCode: number | null;
      readonly error: string;
    };

export interface WebPushGatewayPort {
  generateVapidKeys(): VapidKeyPair;
  send(params: {
    subscription: {
      readonly endpoint: string;
      readonly p256dh: string;
      readonly auth: string;
    };
    payload: WebPushPayload;
    vapid: VapidCredentials;
  }): Promise<WebPushSendResult>;
}

export const WEB_PUSH_GATEWAY_TOKEN = Symbol("WEB_PUSH_GATEWAY");

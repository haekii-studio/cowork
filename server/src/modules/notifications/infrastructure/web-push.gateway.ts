import { Injectable } from "@nestjs/common";
import * as webPush from "web-push";
import type {
  VapidCredentials,
  VapidKeyPair,
  WebPushGatewayPort,
  WebPushPayload,
  WebPushSendResult,
} from "../domain/push/web-push-gateway.port";

/**
 * web-push 라이브러리 기반 Web Push 발송 어댑터입니다.
 * 전역 VAPID 상태 경합을 피하기 위해 매 호출마다 options.vapidDetails로 자격 증명을 전달합니다.
 */
@Injectable()
export class WebPushGateway implements WebPushGatewayPort {
  private static readonly REQUEST_TIMEOUT_MS = 10_000;
  private static readonly DEFAULT_TTL_SECONDS = 60 * 60 * 24;

  generateVapidKeys(): VapidKeyPair {
    const pair = webPush.generateVAPIDKeys();
    return {
      publicKey: pair.publicKey,
      privateKey: pair.privateKey,
    };
  }

  async send(params: {
    subscription: {
      readonly endpoint: string;
      readonly p256dh: string;
      readonly auth: string;
    };
    payload: WebPushPayload;
    vapid: VapidCredentials;
  }): Promise<WebPushSendResult> {
    try {
      await webPush.sendNotification(
        {
          endpoint: params.subscription.endpoint,
          keys: {
            p256dh: params.subscription.p256dh,
            auth: params.subscription.auth,
          },
        },
        JSON.stringify(params.payload),
        {
          vapidDetails: {
            subject: params.vapid.subject,
            publicKey: params.vapid.publicKey,
            privateKey: params.vapid.privateKey,
          },
          timeout: WebPushGateway.REQUEST_TIMEOUT_MS,
          TTL: WebPushGateway.DEFAULT_TTL_SECONDS,
        },
      );
      return { ok: true };
    } catch (err: unknown) {
      const statusCode = WebPushGateway.extractStatusCode(err);
      const expired = statusCode === 404 || statusCode === 410;
      const message =
        err instanceof Error
          ? `${statusCode ? `[${statusCode}] ` : ""}${err.message}`
          : String(err);
      return {
        ok: false,
        expired,
        statusCode,
        error: message,
      };
    }
  }

  private static extractStatusCode(err: unknown): number | null {
    if (err instanceof webPush.WebPushError) {
      return err.statusCode;
    }
    if (typeof err === "object" && err !== null && "statusCode" in err) {
      const raw = (err as { statusCode?: unknown }).statusCode;
      if (typeof raw === "number" && Number.isFinite(raw)) {
        return raw;
      }
    }
    return null;
  }
}

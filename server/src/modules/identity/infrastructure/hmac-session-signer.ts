import crypto from "node:crypto";
import { Injectable } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";
import type { DeviceType } from "../domain/session/device-agent.policy";

@Injectable()
export class HmacSessionSigner {
  static readonly COOKIE_NAME = "den_session";
  static readonly DEVICE_COOKIE_NAME = "den_device";
  static readonly BEARER_PREFIX = "coop_ses_";
  private static readonly MFA_CHALLENGE_TTL_SECONDS = 5 * 60;
  private static readonly DEVICE_LIMIT_CHALLENGE_TTL_SECONDS = 5 * 60;

  static isBearerSessionToken(token: string): boolean {
    return token.startsWith(HmacSessionSigner.BEARER_PREFIX);
  }

  sign(userId: string, sessionId: string, now: Date): string {
    const env = getEnv();
    const exp = Math.floor(now.getTime() / 1000) + env.SESSION_TTL_HOURS * 3600;
    const payload: SessionPayload = { kind: "session", uid: userId, sid: sessionId, exp };
    return this.signPayload(payload, env.SESSION_SECRET);
  }

  signBearer(userId: string, sessionId: string, now: Date): { token: string; expiresAt: Date } {
    const env = getEnv();
    const expSeconds = Math.floor(now.getTime() / 1000) + env.SESSION_TTL_HOURS * 3600;
    const payload: SessionPayload = { kind: "session", uid: userId, sid: sessionId, exp: expSeconds };
    return {
      token: `${HmacSessionSigner.BEARER_PREFIX}${this.signPayload(payload, env.SESSION_SECRET)}`,
      expiresAt: new Date(expSeconds * 1000),
    };
  }

  verify(token: string, now: Date): SessionPayload | null {
    const raw = HmacSessionSigner.isBearerSessionToken(token)
      ? token.slice(HmacSessionSigner.BEARER_PREFIX.length)
      : token;
    const parsed = this.verifyRaw<SessionPayload>(raw, now);
    if (!parsed) return null;
    if (parsed.kind !== undefined && parsed.kind !== "session") {
      return null;
    }
    if (typeof parsed.uid !== "string" || typeof parsed.sid !== "string" || !parsed.sid) {
      return null;
    }
    return parsed;
  }

  signMfaChallenge(userId: string, email: string, now: Date): string {
    const env = getEnv();
    const exp = Math.floor(now.getTime() / 1000) + HmacSessionSigner.MFA_CHALLENGE_TTL_SECONDS;
    const payload: MfaChallengePayload = {
      kind: "mfa",
      uid: userId,
      email: email.trim().toLowerCase(),
      exp,
    };
    return this.signPayload(payload, env.SESSION_SECRET);
  }

  verifyMfaChallenge(token: string, now: Date): MfaChallengePayload | null {
    const parsed = this.verifyRaw<MfaChallengePayload>(token, now);
    if (!parsed || parsed.kind !== "mfa") {
      return null;
    }
    if (typeof parsed.uid !== "string" || typeof parsed.email !== "string") {
      return null;
    }
    return parsed;
  }

  signDeviceLimitChallenge(
    params: {
      userId: string;
      deviceId: string;
      deviceName: string;
      deviceType: DeviceType;
      os: string;
      browser: string;
      userAgent: string;
      ipAddress: string | null;
    },
    now: Date,
  ): string {
    const env = getEnv();
    const exp =
      Math.floor(now.getTime() / 1000) + HmacSessionSigner.DEVICE_LIMIT_CHALLENGE_TTL_SECONDS;
    const payload: DeviceLimitChallengePayload = {
      kind: "device_limit",
      uid: params.userId,
      deviceId: params.deviceId,
      deviceName: params.deviceName,
      deviceType: params.deviceType,
      os: params.os,
      browser: params.browser,
      userAgent: params.userAgent.slice(0, 320),
      ipAddress: params.ipAddress,
      exp,
    };
    return this.signPayload(payload, env.SESSION_SECRET);
  }

  verifyDeviceLimitChallenge(token: string, now: Date): DeviceLimitChallengePayload | null {
    const parsed = this.verifyRaw<DeviceLimitChallengePayload>(token, now);
    if (!parsed || parsed.kind !== "device_limit") {
      return null;
    }
    if (
      typeof parsed.uid !== "string" ||
      typeof parsed.deviceId !== "string" ||
      typeof parsed.deviceName !== "string"
    ) {
      return null;
    }
    return parsed;
  }

  private signPayload(payload: object, secret: string): string {
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = this.hmac(encoded, secret);
    return `${encoded}.${sig}`;
  }

  private verifyRaw<T extends { exp?: unknown }>(token: string, now: Date): T | null {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const encoded = parts[0];
    const sig = parts[1];
    if (!encoded || !sig) return null;

    const env = getEnv();
    const expectedSig = this.hmac(encoded, env.SESSION_SECRET);
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    try {
      const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
      if (typeof payload.exp !== "number") {
        return null;
      }
      if (payload.exp <= Math.floor(now.getTime() / 1000)) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  private hmac(data: string, secret: string): string {
    return crypto.createHmac("sha256", secret).update(data, "utf8").digest("base64url");
  }
}

export interface SessionPayload {
  kind?: "session";
  uid: string;
  sid: string;
  exp: number;
}

export interface MfaChallengePayload {
  kind: "mfa";
  uid: string;
  email: string;
  exp: number;
}

export interface DeviceLimitChallengePayload {
  kind: "device_limit";
  uid: string;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  os: string;
  browser: string;
  userAgent: string;
  ipAddress: string | null;
  exp: number;
}

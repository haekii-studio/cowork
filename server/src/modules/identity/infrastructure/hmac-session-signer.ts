import crypto from "node:crypto";
import { Injectable } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";

@Injectable()
export class HmacSessionSigner {
  static readonly COOKIE_NAME = "den_session";
  private static readonly MFA_CHALLENGE_TTL_SECONDS = 5 * 60;

  sign(userId: string, now: Date): string {
    const env = getEnv();
    const exp = Math.floor(now.getTime() / 1000) + env.SESSION_TTL_HOURS * 3600;
    const payload: SessionPayload = { kind: "session", uid: userId, exp };
    return this.signPayload(payload, env.SESSION_SECRET);
  }

  verify(token: string, now: Date): SessionPayload | null {
    const parsed = this.verifyRaw<SessionPayload>(token, now);
    if (!parsed) return null;
    if (parsed.kind !== undefined && parsed.kind !== "session") {
      return null;
    }
    if (typeof parsed.uid !== "string") {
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
  exp: number;
}

export interface MfaChallengePayload {
  kind: "mfa";
  uid: string;
  email: string;
  exp: number;
}

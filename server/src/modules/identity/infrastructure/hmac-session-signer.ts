import crypto from "node:crypto";
import { Injectable } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";

@Injectable()
export class HmacSessionSigner {
  static readonly COOKIE_NAME = "den_session";

  sign(userId: string, now: Date): string {
    const env = getEnv();
    const exp = Math.floor(now.getTime() / 1000) + env.SESSION_TTL_HOURS * 3600;
    const payload: SessionPayload = { uid: userId, exp };
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = this.hmac(encoded, env.SESSION_SECRET);
    return `${encoded}.${sig}`;
  }

  verify(token: string, now: Date): SessionPayload | null {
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
      const payload = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8"),
      ) as SessionPayload;
      if (typeof payload.uid !== "string" || typeof payload.exp !== "number") {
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
  uid: string;
  exp: number;
}

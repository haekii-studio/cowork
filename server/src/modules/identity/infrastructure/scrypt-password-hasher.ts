import crypto from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { PasswordHasher } from "../domain/password-hasher";

@Injectable()
export class ScryptPasswordHasher implements PasswordHasher {
  private static readonly KEY_LEN = 64;

  hash(plain: string): string {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(plain, salt, ScryptPasswordHasher.KEY_LEN).toString("hex");
    return `scrypt:${salt}:${derived}`;
  }

  verify(plain: string, storedHash: string): boolean {
    const parts = storedHash.split(":");
    if (parts.length !== 3 || parts[0] !== "scrypt") {
      return false;
    }
    const salt = parts[1];
    const hexKey = parts[2];
    if (!salt || !hexKey) return false;
    const derived = crypto.scryptSync(plain, salt, ScryptPasswordHasher.KEY_LEN);
    const expected = Buffer.from(hexKey, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
}

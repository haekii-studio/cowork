import crypto from "node:crypto";

export function sha256Hex(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

export function generateOpaqueToken(prefix: string, byteLength = 32): string {
  return `${prefix}${crypto.randomBytes(byteLength).toString("base64url")}`;
}

export function generateNumericOtp(digits = 6): string {
  const max = 10 ** digits;
  return String(crypto.randomInt(0, max)).padStart(digits, "0");
}

export function computeS256Challenge(verifier: string): string {
  return crypto.createHash("sha256").update(verifier, "ascii").digest("base64url");
}

export function verifyPkceS256(verifier: string, expectedChallenge: string): boolean {
  if (!verifier || verifier.length < 43 || verifier.length > 128) {
    return false;
  }
  const actual = Buffer.from(computeS256Challenge(verifier), "utf8");
  const expected = Buffer.from(expectedChallenge, "utf8");
  if (actual.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(actual, expected);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

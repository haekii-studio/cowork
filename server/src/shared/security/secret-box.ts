import crypto from "node:crypto";

const VERSION_PREFIX = "v1";
const IV_BYTES = 12;
const KEY_BYTES = 32;
// v1 암호문 하위 호환을 위해 HKDF salt/info 값은 변경하지 않습니다.
const HKDF_SALT = Buffer.from("den-secret-box-salt-v1", "utf8");
const HKDF_INFO = Buffer.from("den-aes-256-gcm-v1", "utf8");

function deriveKey(masterSecret: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync("sha256", Buffer.from(masterSecret, "utf8"), HKDF_SALT, HKDF_INFO, KEY_BYTES),
  );
}

/**
 * 민감 자격 증명(조직 LLM API 키 등)을 AES-256-GCM으로 암복호화합니다.
 * 마스터 시크릿은 `COWORK_SECRET_KEY ?? SESSION_SECRET`을 주입받습니다.
 */
export function encryptSecret(plaintext: string, masterSecret: string): string {
  const key = deriveKey(masterSecret);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    VERSION_PREFIX,
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptSecret(envelope: string, masterSecret: string): string {
  const parts = envelope.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error("올바르지 않은 암호화 비밀 포맷입니다.");
  }
  const key = deriveKey(masterSecret);
  const iv = Buffer.from(parts[1]!, "base64url");
  const tag = Buffer.from(parts[2]!, "base64url");
  const ciphertext = Buffer.from(parts[3]!, "base64url");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString("utf8");
}

/**
 * API 키 평문을 UI 표시용 마스킹 힌트로 변환합니다(예: `sk-p...9a2f`).
 */
export function maskSecretHint(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 8) {
    return "••••••••";
  }
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

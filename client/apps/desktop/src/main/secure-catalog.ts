import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { app, safeStorage } from "electron";
import {
  ConnectionCatalogDocumentSchema,
  createEmptyConnectionCatalog,
  type ConnectionCatalogDocument,
} from "@coop/desktop-contract";

interface EncryptedCatalogEnvelope {
  version: 1;
  encrypted: boolean;
  payload: string;
}

const KNOWN_KEYRING_DESKTOPS = new Set(["gnome", "ubuntu", "kde", "plasma", "unity", "cinnamon", "mate"]);

/**
 * Linux의 미인식 데스크톱(LXQt 등)에서 Chromium이 평문 폴백으로 빠지는 것을 막기 위해
 * `app.whenReady()` 전에 libsecret 백엔드를 강제합니다.
 */
export function configureLinuxSecretStore(): void {
  if (process.platform !== "linux") return;
  const rawDesktop = process.env.XDG_CURRENT_DESKTOP ?? "";
  const tokens = rawDesktop
    .toLowerCase()
    .split(":")
    .map((token) => token.trim())
    .filter(Boolean);
  const recognized = tokens.some((token) => KNOWN_KEYRING_DESKTOPS.has(token));
  if (!recognized) {
    app.commandLine.appendSwitch("password-store", "gnome-libsecret");
  }
}

function atomicWriteFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tempPath, content, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tempPath, filePath);
}

function backupUnreadableFile(filePath: string, suffix: string, rawBytes: Buffer): void {
  const hash = crypto.createHash("sha256").update(rawBytes).digest("hex").slice(0, 12);
  const backupPath = `${filePath}.${suffix}-${hash}`;
  if (!fs.existsSync(backupPath)) {
    fs.writeFileSync(backupPath, rawBytes, { mode: 0o600 });
  }
}

/**
 * OS 보안 저장소(`safeStorage`)로 다중 호스트 카탈로그 전체를 암호화·복호화해 저장합니다.
 * 키링 초기화·손상 시 기존 파일을 내용 해시 접미사로 백업하고 빈 카탈로그로 안전 복구합니다.
 */
export class SecureCatalogStore {
  private readonly filePath: string;
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, "connection-catalog.enc.json");
  }

  get isEncryptionAvailable(): boolean {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  async load(): Promise<ConnectionCatalogDocument> {
    if (!fs.existsSync(this.filePath)) {
      return createEmptyConnectionCatalog();
    }

    const rawBytes = fs.readFileSync(this.filePath);
    let envelope: EncryptedCatalogEnvelope;
    try {
      envelope = JSON.parse(rawBytes.toString("utf8")) as EncryptedCatalogEnvelope;
      if (envelope.version !== 1 || typeof envelope.payload !== "string") {
        throw new Error("Invalid envelope");
      }
    } catch {
      backupUnreadableFile(this.filePath, "unreadable", rawBytes);
      return createEmptyConnectionCatalog();
    }

    let jsonText: string;
    try {
      if (envelope.encrypted) {
        if (!this.isEncryptionAvailable) {
          throw new Error("safeStorage unavailable");
        }
        const encryptedBuf = Buffer.from(envelope.payload, "base64");
        jsonText = safeStorage.decryptString(encryptedBuf);
      } else {
        jsonText = Buffer.from(envelope.payload, "base64").toString("utf8");
      }
    } catch {
      backupUnreadableFile(this.filePath, "undecryptable", rawBytes);
      return createEmptyConnectionCatalog();
    }

    try {
      const parsed = JSON.parse(jsonText) as unknown;
      return ConnectionCatalogDocumentSchema.parse(parsed);
    } catch {
      backupUnreadableFile(this.filePath, "invalid-schema", rawBytes);
      return createEmptyConnectionCatalog();
    }
  }

  save(document: ConnectionCatalogDocument): Promise<ConnectionCatalogDocument> {
    const validated = ConnectionCatalogDocumentSchema.parse(document);
    const task = this.writeChain.then(() => {
      const serialized = JSON.stringify(validated);
      const canEncrypt = this.isEncryptionAvailable;
      const envelope: EncryptedCatalogEnvelope = {
        version: 1,
        encrypted: canEncrypt,
        payload: canEncrypt
          ? safeStorage.encryptString(serialized).toString("base64")
          : Buffer.from(serialized, "utf8").toString("base64"),
      };
      if (!canEncrypt) {
        console.warn("[coop:desktop] safeStorage를 사용할 수 없어 기본 인코딩으로 카탈로그를 저장합니다.");
      }
      atomicWriteFile(this.filePath, JSON.stringify(envelope));
      return validated;
    });
    this.writeChain = task.catch(() => undefined);
    return task;
  }
}

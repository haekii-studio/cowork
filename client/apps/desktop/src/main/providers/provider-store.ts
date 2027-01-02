import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { safeStorage } from "electron";
import { z } from "zod";
import {
  LocalProviderAuthMethodSchema,
  LocalProviderKindSchema,
  SavedLocalMcpServerSchema,
  type LocalProviderAuthMethod,
  type LocalProviderKind,
  type SavedLocalMcpServer,
} from "@fellow/desktop-contract";

export const StoredProviderInstanceSchema = z.object({
  instanceId: z.string().min(1).max(64),
  kind: LocalProviderKindSchema,
  label: z.string().min(1).max(80),
  accentColor: z.string().min(1).max(32).nullable(),
  enabled: z.boolean().default(true),
  binaryPath: z.string().default(""),
  homePath: z.string().default(""),
  shadowHomePath: z.string().default(""),
  launchArgs: z.string().default(""),
  authMethod: LocalProviderAuthMethodSchema.nullable().default(null),
  env: z.record(z.string(), z.string()).default({}),
  customModels: z.array(z.string()).default([]),
  favoriteModelIds: z.array(z.string()).default([]),
  hiddenModelIds: z.array(z.string()).default([]),
  isBuiltIn: z.boolean().default(false),
});

export type StoredProviderInstance = z.infer<typeof StoredProviderInstanceSchema>;

const ProviderStoreDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  instances: z.record(z.string(), StoredProviderInstanceSchema),
  mcpServers: z.record(z.string(), SavedLocalMcpServerSchema).default({}),
});

export type ProviderStoreDocument = z.infer<typeof ProviderStoreDocumentSchema>;

interface EncryptedEnvelope {
  version: 1;
  encrypted: boolean;
  payload: string;
}

export const DEFAULT_PROVIDER_ACCENTS: Record<LocalProviderKind, string> = {
  claude: "#d97757",
  codex: "#10a37f",
  antigravity: "#4f8df9",
};

export const DEFAULT_PROVIDER_LABELS: Record<LocalProviderKind, string> = {
  claude: "Claude Code",
  codex: "Codex",
  antigravity: "Antigravity",
};

export const DEFAULT_AUTH_METHODS: Record<LocalProviderKind, LocalProviderAuthMethod> = {
  claude: "claudeai",
  codex: "chatgpt",
  antigravity: "oauth-personal",
};

function createSeedDocument(): ProviderStoreDocument {
  const builtIns: LocalProviderKind[] = ["claude", "codex", "antigravity"];
  const instances: Record<string, StoredProviderInstance> = {};
  for (const kind of builtIns) {
    instances[kind] = {
      instanceId: kind,
      kind,
      label: DEFAULT_PROVIDER_LABELS[kind],
      accentColor: DEFAULT_PROVIDER_ACCENTS[kind],
      enabled: true,
      binaryPath: "",
      homePath: "",
      shadowHomePath: "",
      launchArgs: "",
      authMethod: DEFAULT_AUTH_METHODS[kind],
      env: {},
      customModels: [],
      favoriteModelIds: [],
      hiddenModelIds: [],
      isBuiltIn: true,
    };
  }
  return {
    schemaVersion: 1,
    instances,
    mcpServers: {},
  };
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

export interface SecretCodec {
  readonly isEncryptionAvailable: boolean;
  encrypt(plain: string): string;
  decrypt(encoded: string): string;
}

const defaultSafeStorageCodec: SecretCodec = {
  get isEncryptionAvailable(): boolean {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  },
  encrypt(plain: string): string {
    return safeStorage.encryptString(plain).toString("base64");
  },
  decrypt(encoded: string): string {
    return safeStorage.decryptString(Buffer.from(encoded, "base64"));
  },
};

/**
 * 로컬 프로바이더 인스턴스 설정(환경변수 시크릿 포함)과 가져온 로컬 MCP 서버 목록을
 * OS 보안 저장소(`safeStorage`)로 암호화해 원자적으로 저장합니다.
 */
export class ProviderStore {
  private readonly filePath: string;
  private readonly codec: SecretCodec;
  private writeChain: Promise<unknown> = Promise.resolve();
  private cached: ProviderStoreDocument | null = null;

  constructor(userDataDir: string, codec: SecretCodec = defaultSafeStorageCodec) {
    this.filePath = path.join(userDataDir, "local-providers.enc.json");
    this.codec = codec;
  }

  async load(): Promise<ProviderStoreDocument> {
    if (!fs.existsSync(this.filePath)) {
      const seeded = createSeedDocument();
      this.cached = seeded;
      await this.save(seeded);
      return seeded;
    }

    const rawBytes = fs.readFileSync(this.filePath);
    let envelope: EncryptedEnvelope;
    try {
      envelope = JSON.parse(rawBytes.toString("utf8")) as EncryptedEnvelope;
      if (envelope.version !== 1 || typeof envelope.payload !== "string") {
        throw new Error("Invalid envelope");
      }
    } catch {
      backupUnreadableFile(this.filePath, "unreadable", rawBytes);
      const fallback = createSeedDocument();
      this.cached = fallback;
      return fallback;
    }

    let jsonText: string;
    try {
      if (envelope.encrypted) {
        if (!this.codec.isEncryptionAvailable) {
          throw new Error("safeStorage unavailable");
        }
        jsonText = this.codec.decrypt(envelope.payload);
      } else {
        jsonText = Buffer.from(envelope.payload, "base64").toString("utf8");
      }
    } catch {
      backupUnreadableFile(this.filePath, "undecryptable", rawBytes);
      const fallback = createSeedDocument();
      this.cached = fallback;
      return fallback;
    }

    try {
      const parsed = ProviderStoreDocumentSchema.parse(JSON.parse(jsonText));
      // 내장 기본 3종이 완전히 누락된 경우에만 안전 복구합니다.
      if (Object.keys(parsed.instances).length === 0) {
        const seeded = createSeedDocument();
        parsed.instances = seeded.instances;
      }
      this.cached = parsed;
      return parsed;
    } catch {
      backupUnreadableFile(this.filePath, "invalid-schema", rawBytes);
      const fallback = createSeedDocument();
      this.cached = fallback;
      return fallback;
    }
  }

  async getSnapshot(): Promise<ProviderStoreDocument> {
    if (this.cached) return this.cached;
    return this.load();
  }

  save(doc: ProviderStoreDocument): Promise<ProviderStoreDocument> {
    const validated = ProviderStoreDocumentSchema.parse(doc);
    const task = this.writeChain.then(() => {
      const serialized = JSON.stringify(validated);
      const canEncrypt = this.codec.isEncryptionAvailable;
      const envelope: EncryptedEnvelope = {
        version: 1,
        encrypted: canEncrypt,
        payload: canEncrypt
          ? this.codec.encrypt(serialized)
          : Buffer.from(serialized, "utf8").toString("base64"),
      };
      if (!canEncrypt) {
        console.warn("[fellow:desktop] safeStorage를 사용할 수 없어 기본 인코딩으로 로컬 프로바이더 설정을 저장합니다.");
      }
      atomicWriteFile(this.filePath, JSON.stringify(envelope));
      this.cached = validated;
      return validated;
    });
    this.writeChain = task.catch(() => undefined);
    return task;
  }

  async listInstances(): Promise<StoredProviderInstance[]> {
    const doc = await this.getSnapshot();
    return Object.values(doc.instances);
  }

  async getInstance(instanceId: string): Promise<StoredProviderInstance | null> {
    const doc = await this.getSnapshot();
    return doc.instances[instanceId] ?? null;
  }

  async upsertInstance(instance: StoredProviderInstance): Promise<StoredProviderInstance> {
    const doc = await this.getSnapshot();
    const next: ProviderStoreDocument = {
      ...doc,
      instances: {
        ...doc.instances,
        [instance.instanceId]: instance,
      },
    };
    await this.save(next);
    return instance;
  }

  async deleteInstance(instanceId: string): Promise<boolean> {
    const doc = await this.getSnapshot();
    if (!doc.instances[instanceId]) return false;
    const nextInstances = { ...doc.instances };
    delete nextInstances[instanceId];
    await this.save({ ...doc, instances: nextInstances });
    return true;
  }

  async listMcpServers(): Promise<SavedLocalMcpServer[]> {
    const doc = await this.getSnapshot();
    return Object.values(doc.mcpServers);
  }

  async saveMcpServer(server: SavedLocalMcpServer): Promise<SavedLocalMcpServer> {
    const validated = SavedLocalMcpServerSchema.parse(server);
    const doc = await this.getSnapshot();
    await this.save({
      ...doc,
      mcpServers: {
        ...doc.mcpServers,
        [validated.id]: validated,
      },
    });
    return validated;
  }

  async removeMcpServer(id: string): Promise<boolean> {
    const doc = await this.getSnapshot();
    if (!doc.mcpServers[id]) return false;
    const next = { ...doc.mcpServers };
    delete next[id];
    await this.save({ ...doc, mcpServers: next });
    return true;
  }
}

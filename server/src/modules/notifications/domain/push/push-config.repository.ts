export interface StoredPushConfig {
  readonly id: string;
  readonly vapidPublicKey: string;
  readonly vapidPrivateKeyEncrypted: string;
  readonly vapidSubject: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PushConfigRepository {
  findDefault(): Promise<StoredPushConfig | null>;
  insertIfAbsent(config: StoredPushConfig): Promise<void>;
}

export const PUSH_CONFIG_REPOSITORY_TOKEN = Symbol("PUSH_CONFIG_REPOSITORY");

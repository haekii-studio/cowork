import type { WorkspaceStorageSettings } from "./storage-settings";

export interface StorageSettingsRepository {
  findSingleton(): Promise<WorkspaceStorageSettings | null>;
  save(settings: WorkspaceStorageSettings): Promise<void>;
}

export const STORAGE_SETTINGS_REPOSITORY_TOKEN = Symbol("STORAGE_SETTINGS_REPOSITORY");

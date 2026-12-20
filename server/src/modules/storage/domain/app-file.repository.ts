import type { AppFile } from "./app-file";

export interface AppFileRepository {
  findActiveById(id: string): Promise<AppFile | null>;
  listActiveByApp(appSlug: string, limit: number): Promise<AppFile[]>;
  save(file: AppFile): Promise<void>;
}

export const APP_FILE_REPOSITORY_TOKEN = Symbol("APP_FILE_REPOSITORY");

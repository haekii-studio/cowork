import type { PersonalAccessToken } from "./personal-access-token";

export interface PatRepository {
  findById(id: string): Promise<PersonalAccessToken | null>;
  findByTokenHash(tokenHash: string): Promise<PersonalAccessToken | null>;
  save(token: PersonalAccessToken): Promise<void>;
  touchLastUsedAt(id: string, usedAt: Date): Promise<void>;
}

export const PAT_REPOSITORY_TOKEN = Symbol("PAT_REPOSITORY");

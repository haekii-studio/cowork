import type { User } from "./user";

export interface UserRepository {
  countActive(): Promise<number>;
  findById(id: string): Promise<User | null>;
  findByIds(ids: ReadonlyArray<string>): Promise<User[]>;
  findByEmail(email: string): Promise<User | null>;
  updatePrimaryRoleByIds(ids: ReadonlyArray<string>, role: User["role"], now: Date): Promise<void>;
  save(user: User): Promise<void>;
}

export const USER_REPOSITORY_TOKEN = Symbol("USER_REPOSITORY");

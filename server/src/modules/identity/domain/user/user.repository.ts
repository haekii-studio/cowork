import type { User } from "./user";

export interface UserRepository {
  countActive(): Promise<number>;
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  save(user: User): Promise<void>;
}

export const USER_REPOSITORY_TOKEN = Symbol("USER_REPOSITORY");

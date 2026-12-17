export interface PasswordHasher {
  hash(plain: string): string;
  verify(plain: string, storedHash: string): boolean;
}

export const PASSWORD_HASHER_TOKEN = Symbol("PASSWORD_HASHER");

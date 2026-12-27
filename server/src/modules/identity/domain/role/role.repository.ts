import type { PermissionKey } from "./permission-key";
import type { Role } from "./role";

export interface RoleRepository {
  findById(id: string): Promise<Role | null>;
  findByIds(ids: ReadonlyArray<string>): Promise<Role[]>;
  findBySlug(slug: string): Promise<Role | null>;
  listActive(): Promise<Role[]>;
  listMemberIdsByRoleIds(roleIds: ReadonlyArray<string>): Promise<Map<string, string[]>>;
  listRolesByUserId(userId: string): Promise<Role[]>;
  listRolesByUserIds(userIds: ReadonlyArray<string>): Promise<Map<string, Role[]>>;
  replaceMembers(roleId: string, userIds: ReadonlyArray<string>): Promise<void>;
  replaceUserRoles(userId: string, roleIds: ReadonlyArray<string>): Promise<void>;
  replaceUsersRole(userIds: ReadonlyArray<string>, roleId: string | null): Promise<void>;
  countActiveUsersWithRoleSlug(slug: string): Promise<number>;
  save(role: Role): Promise<void>;
}

export interface UserEffectiveAccess {
  readonly roleIds: string[];
  readonly roleSlugs: string[];
  readonly permissions: PermissionKey[];
  readonly primaryRole: "owner" | "admin" | "member";
}

export const ROLE_REPOSITORY_TOKEN = Symbol("ROLE_REPOSITORY");

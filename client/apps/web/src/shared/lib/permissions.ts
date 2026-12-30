import type { PermissionKey, UserRole, UserView } from "@/shared/api/types";

export const ADMIN_ACCESS_PERMISSIONS: readonly PermissionKey[] = [
  "settings.read",
  "directory.read",
  "roles.read",
  "audit.read",
  "agents.manage",
];

export function isAdminRole(role: UserRole): boolean {
  return role === "owner" || role === "admin";
}

export function hasPermission(
  user: Pick<UserView, "role" | "permissions"> | null | undefined,
  key: PermissionKey,
): boolean {
  if (!user) return false;
  if (user.role === "owner") return true;
  if (!user.permissions || user.permissions.length === 0) {
    return isAdminRole(user.role);
  }
  return user.permissions.includes(key);
}

export function canViewBuilderSources(
  user: Pick<UserView, "role" | "permissions"> | null | undefined,
): boolean {
  return hasPermission(user, "apps.publish") || hasPermission(user, "apps.approve");
}

export function hasAnyAdminPermission(
  user: Pick<UserView, "role" | "permissions"> | null | undefined,
): boolean {
  if (!user) return false;
  if (user.role === "owner") return true;
  return ADMIN_ACCESS_PERMISSIONS.some((key) => hasPermission(user, key));
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case "owner":
      return "소유자";
    case "admin":
      return "관리자";
    case "member":
      return "멤버";
  }
}

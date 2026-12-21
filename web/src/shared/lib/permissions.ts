import type { PermissionKey, UserRole, UserView } from "@/shared/api/types";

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

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case "owner":
      return "오너";
    case "admin":
      return "관리자";
    case "member":
      return "멤버";
  }
}

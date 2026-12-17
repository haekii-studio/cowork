import type { UserRole } from "@/shared/api/types";

export function isAdminRole(role: UserRole): boolean {
  return role === "owner" || role === "admin";
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case "owner":
      return "오너";
    case "admin":
      return "관리자";
    case "member":
      return "팀원";
  }
}

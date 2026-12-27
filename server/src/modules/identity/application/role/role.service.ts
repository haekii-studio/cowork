import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import {
  derivePrimarySystemRole,
  normalizePermissions,
  PERMISSION_DEFINITIONS,
  PERMISSION_DOMAINS,
  PERMISSION_GROUPS,
  SYSTEM_ROLE_IDS,
  type PermissionDefinition,
  type PermissionDomainMeta,
  type PermissionGroupMeta,
  type PermissionKey,
} from "../../domain/role/permission-key";
import { Role } from "../../domain/role/role";
import { ROLE_REPOSITORY_TOKEN, type RoleRepository } from "../../domain/role/role.repository";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../../domain/user/user.repository";
import type { AuthPrincipal } from "../../identity.facade";
import { IdentityErrorCode } from "../identity.error-code";
import type { RoleView } from "../identity.views";
import type { CreateRoleRequest, UpdateRoleRequest } from "./role.requests";

@Injectable()
export class RoleService {
  constructor(
    @Inject(ROLE_REPOSITORY_TOKEN) private readonly roleRepo: RoleRepository,
    @Inject(USER_REPOSITORY_TOKEN) private readonly userRepo: UserRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Optional() @Inject(AUDIT_FACADE_TOKEN) private readonly audit?: AuditFacade,
  ) {}

  getPermissionCatalog(): {
    domains: readonly PermissionDomainMeta[];
    groups: readonly PermissionGroupMeta[];
    permissions: readonly PermissionDefinition[];
  } {
    return {
      domains: PERMISSION_DOMAINS,
      groups: PERMISSION_GROUPS,
      permissions: PERMISSION_DEFINITIONS,
    };
  }

  async listRoles(): Promise<RoleView[]> {
    return this.tx.inReadTx(async () => {
      const list = await this.roleRepo.listActive();
      const memberMap = await this.roleRepo.listMemberIdsByRoleIds(list.map((r) => r.id));
      return list.map((role) => RoleService.toView(role, memberMap.get(role.id) ?? []));
    });
  }

  async createRole(input: CreateRoleRequest, actor?: AuthPrincipal): Promise<RoleView> {
    const normalized = normalizePermissions(input.permissions);
    RoleService.assertNoPrivilegeEscalation(actor, normalized);

    const role = await this.tx.inWriteTx(async () => {
      const existing = await this.roleRepo.findBySlug(input.slug);
      if (existing) {
        throw new BusinessException(IdentityErrorCode.ROLE_ALREADY_EXISTS);
      }
      const created = Role.create({
        id: crypto.randomUUID(),
        slug: input.slug,
        name: input.name,
        description: input.description,
        position: input.position ?? 10,
        isSystem: false,
        permissions: normalized,
        now: this.clock.now(),
      });
      await this.roleRepo.save(created);
      return created;
    });

    await this.safeAudit({
      actorUserId: actor?.userId ?? null,
      action: "admin.role.created",
      targetType: "role",
      targetId: role.id,
      metadata: { slug: role.slug, name: role.name, permissions: [...role.permissions] },
    });

    return RoleService.toView(role, []);
  }

  async updateRole(id: string, input: UpdateRoleRequest, actor?: AuthPrincipal): Promise<RoleView> {
    const normalizedPatch =
      input.permissions !== undefined ? normalizePermissions(input.permissions) : undefined;
    if (normalizedPatch !== undefined) {
      RoleService.assertNoPrivilegeEscalation(actor, normalizedPatch);
    }

    const updated = await this.tx.inWriteTx(async () => {
      const role = await this.roleRepo.findById(id);
      if (!role) {
        throw new BusinessException(IdentityErrorCode.ROLE_NOT_FOUND);
      }
      if (normalizedPatch !== undefined && actor && actor.role !== "owner") {
        const actorRoles = await this.roleRepo.listRolesByUserId(actor.userId);
        const actorHoldsTargetRole = actorRoles.some((r) => r.id === role.id);
        if (actorHoldsTargetRole && !normalizedPatch.includes("roles.manage")) {
          throw new BusinessException(IdentityErrorCode.SELF_ROLE_LOCKOUT_DENIED);
        }
      }
      role.update(
        {
          name: input.name,
          description: input.description,
          position: input.position,
          permissions: normalizedPatch,
        },
        this.clock.now(),
      );
      await this.roleRepo.save(role);
      const memberMap = await this.roleRepo.listMemberIdsByRoleIds([role.id]);
      return { role, memberIds: memberMap.get(role.id) ?? [] };
    });

    await this.safeAudit({
      actorUserId: actor?.userId ?? null,
      action: "admin.role.updated",
      targetType: "role",
      targetId: updated.role.id,
      metadata: {
        slug: updated.role.slug,
        name: updated.role.name,
        permissions: [...updated.role.permissions],
      },
    });

    return RoleService.toView(updated.role, updated.memberIds);
  }

  async replaceMembers(
    id: string,
    userIds: ReadonlyArray<string>,
    actor?: AuthPrincipal,
  ): Promise<RoleView> {
    const now = this.clock.now();
    const updated = await this.tx.inWriteTx(async () => {
      const role = await this.roleRepo.findById(id);
      if (!role) {
        throw new BusinessException(IdentityErrorCode.ROLE_NOT_FOUND);
      }
      if (role.isOwnerSystemRole() && actor && actor.role !== "owner") {
        throw new BusinessException(IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED);
      }
      RoleService.assertNoPrivilegeEscalation(actor, role.permissions);

      const prevMemberMap = await this.roleRepo.listMemberIdsByRoleIds([role.id]);
      const prevIds = prevMemberMap.get(role.id) ?? [];
      const nextIds = Array.from(new Set(userIds));
      const nextSet = new Set(nextIds);

      // 마지막 활성 owner 계정이 해제되지 않도록 트랜잭션 안에서 배치 검증합니다.
      if (role.isOwnerSystemRole()) {
        const candidateUsers = await this.userRepo.findByIds(nextIds);
        const remainingActiveOwners = candidateUsers.filter((user) => user.isActive).length;
        if (remainingActiveOwners === 0) {
          throw new BusinessException(IdentityErrorCode.LAST_OWNER_REQUIRED);
        }
      }

      if (actor && actor.role !== "owner") {
        const removingSelf = prevIds.includes(actor.userId) && !nextSet.has(actor.userId);
        if (removingSelf && role.hasPermission("roles.manage")) {
          throw new BusinessException(IdentityErrorCode.SELF_ROLE_LOCKOUT_DENIED);
        }
      }

      // 1인 1역할 모델: 새로 배정된 멤버는 이 역할만 보유하도록 일괄 교체합니다.
      await this.roleRepo.replaceUsersRole(nextIds, role.id);

      // 해제된 멤버는 고아 계정이 되지 않도록 기본 '멤버' 역할로 일괄 전환합니다.
      const fallbackRole =
        role.id === SYSTEM_ROLE_IDS.member
          ? null
          : await this.roleRepo.findById(SYSTEM_ROLE_IDS.member);
      const removedIds = prevIds.filter((uid) => !nextSet.has(uid));
      if (removedIds.length > 0) {
        await this.roleRepo.replaceUsersRole(removedIds, fallbackRole?.id ?? null);
      }

      const affectedIds = Array.from(new Set([...prevIds, ...nextIds]));
      const affectedUsers = await this.userRepo.findByIds(affectedIds);
      const rolesByUser = await this.roleRepo.listRolesByUserIds(affectedUsers.map((u) => u.id));
      const idsByDerivedRole = new Map<"owner" | "admin" | "member", string[]>();
      for (const user of affectedUsers) {
        const userRoles = rolesByUser.get(user.id) ?? [];
        const derived = derivePrimarySystemRole(
          userRoles.filter((r) => r.isSystem).map((r) => r.slug),
        );
        if (user.role === derived) continue;
        const bucket = idsByDerivedRole.get(derived) ?? [];
        bucket.push(user.id);
        idsByDerivedRole.set(derived, bucket);
      }
      for (const [derived, ids] of idsByDerivedRole.entries()) {
        await this.userRepo.updatePrimaryRoleByIds(ids, derived, now);
      }

      return { role, memberIds: nextIds };
    });

    await this.safeAudit({
      actorUserId: actor?.userId ?? null,
      action: "admin.role.members_updated",
      targetType: "role",
      targetId: updated.role.id,
      metadata: { slug: updated.role.slug, memberCount: updated.memberIds.length },
    });

    return RoleService.toView(updated.role, updated.memberIds);
  }

  async deleteRole(
    id: string,
    actor?: AuthPrincipal,
    fallbackRoleId?: string,
  ): Promise<void> {
    const now = this.clock.now();
    const deleted = await this.tx.inWriteTx(async () => {
      const role = await this.roleRepo.findById(id);
      if (!role) {
        throw new BusinessException(IdentityErrorCode.ROLE_NOT_FOUND);
      }
      if (role.isSystem) {
        throw new BusinessException(IdentityErrorCode.SYSTEM_ROLE_PROTECTED);
      }

      const memberMap = await this.roleRepo.listMemberIdsByRoleIds([role.id]);
      const prevIds = memberMap.get(role.id) ?? [];

      const targetFallbackId = fallbackRoleId ?? SYSTEM_ROLE_IDS.member;
      if (targetFallbackId === role.id) {
        throw new BusinessException(IdentityErrorCode.INVALID_FALLBACK_ROLE);
      }
      const fallbackRole = await this.roleRepo.findById(targetFallbackId);
      if (!fallbackRole || fallbackRole.isOwnerSystemRole()) {
        throw new BusinessException(IdentityErrorCode.INVALID_FALLBACK_ROLE);
      }

      if (prevIds.length > 0) {
        RoleService.assertNoPrivilegeEscalation(actor, fallbackRole.permissions);
        if (
          actor &&
          actor.role !== "owner" &&
          prevIds.includes(actor.userId) &&
          !fallbackRole.hasPermission("roles.manage")
        ) {
          throw new BusinessException(IdentityErrorCode.SELF_ROLE_LOCKOUT_DENIED);
        }
        const derived = derivePrimarySystemRole(fallbackRole.isSystem ? [fallbackRole.slug] : []);
        await this.roleRepo.replaceUsersRole(prevIds, fallbackRole.id);
        await this.userRepo.updatePrimaryRoleByIds(prevIds, derived, now);
      }

      role.softDelete(now);
      await this.roleRepo.save(role);
      return { role, migratedCount: prevIds.length, fallbackSlug: fallbackRole.slug };
    });

    await this.safeAudit({
      actorUserId: actor?.userId ?? null,
      action: "admin.role.deleted",
      targetType: "role",
      targetId: deleted.role.id,
      metadata: {
        slug: deleted.role.slug,
        migratedCount: deleted.migratedCount,
        fallbackSlug: deleted.fallbackSlug,
      },
    });
  }

  listUserRoleIds(userId: string): Promise<string[]> {
    return this.tx.inReadTx(async () => {
      const list = await this.roleRepo.listRolesByUserId(userId);
      return list.map((r) => r.id);
    });
  }

  listUserRoleSlugs(userId: string): Promise<string[]> {
    return this.tx.inReadTx(async () => {
      const list = await this.roleRepo.listRolesByUserId(userId);
      return list.map((r) => r.slug);
    });
  }

  async listRoleMemberUserIds(roleIds: ReadonlyArray<string>): Promise<string[]> {
    if (roleIds.length === 0) return [];
    const map = await this.tx.inReadTx(() => this.roleRepo.listMemberIdsByRoleIds(roleIds));
    const unique = new Set<string>();
    for (const ids of map.values()) {
      for (const userId of ids) unique.add(userId);
    }
    return Array.from(unique);
  }

  private static assertNoPrivilegeEscalation(
    actor: AuthPrincipal | undefined,
    permissions: ReadonlyArray<PermissionKey>,
  ): void {
    if (!actor || actor.role === "owner") return;
    const held = new Set<string>(actor.permissions ?? []);
    const exceeded = permissions.some((key) => !held.has(key));
    if (exceeded) {
      throw new BusinessException(IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED);
    }
  }

  private async safeAudit(input: {
    actorUserId?: string | null;
    action: string;
    targetType?: string | null;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    if (!this.audit) return;
    try {
      await this.audit.record(input);
    } catch {
      // 감사 로그 실패가 역할 관리 흐름을 중단시키지 않도록 보호합니다.
    }
  }

  private static toView(role: Role, memberIds: string[]): RoleView {
    return {
      id: role.id,
      slug: role.slug,
      name: role.name,
      description: role.description,
      position: role.position,
      isSystem: role.isSystem,
      permissions: [...role.permissions],
      memberIds,
      memberCount: memberIds.length,
      createdAt: role.createdAt.toISOString(),
      updatedAt: role.updatedAt.toISOString(),
    };
  }
}

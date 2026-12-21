import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import {
  derivePrimarySystemRole,
  PERMISSION_DEFINITIONS,
  PERMISSION_GROUPS,
  type PermissionDefinition,
  type PermissionGroupMeta,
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
    groups: readonly PermissionGroupMeta[];
    permissions: readonly PermissionDefinition[];
  } {
    return {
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
        permissions: input.permissions,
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
    const updated = await this.tx.inWriteTx(async () => {
      const role = await this.roleRepo.findById(id);
      if (!role) {
        throw new BusinessException(IdentityErrorCode.ROLE_NOT_FOUND);
      }
      role.update(input, this.clock.now());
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

      const prevMemberMap = await this.roleRepo.listMemberIdsByRoleIds([role.id]);
      const prevIds = prevMemberMap.get(role.id) ?? [];
      const nextIds = Array.from(new Set(userIds));

      // 마지막 활성 owner 계정이 해제되지 않도록 트랜잭션 안에서 검증합니다.
      if (role.isOwnerSystemRole()) {
        const nextSet = new Set(nextIds);
        let remainingActiveOwners = 0;
        for (const uid of nextSet) {
          const user = await this.userRepo.findById(uid);
          if (user && user.isActive) remainingActiveOwners += 1;
        }
        if (remainingActiveOwners === 0) {
          throw new BusinessException(IdentityErrorCode.LAST_OWNER_REQUIRED);
        }
      }

      await this.roleRepo.replaceMembers(role.id, nextIds);

      // 변경된 멤버들의 하위 호환용 users.role 컬럼을 동기화합니다.
      const affectedIds = Array.from(new Set([...prevIds, ...nextIds]));
      for (const uid of affectedIds) {
        const user = await this.userRepo.findById(uid);
        if (!user) continue;
        const userRoles = await this.roleRepo.listRolesByUserId(uid);
        const derived = derivePrimarySystemRole(
          userRoles.filter((r) => r.isSystem).map((r) => r.slug),
        );
        user.syncPrimaryRole(derived, now);
        await this.userRepo.save(user);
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

  async deleteRole(id: string, actor?: AuthPrincipal): Promise<void> {
    const deleted = await this.tx.inWriteTx(async () => {
      const role = await this.roleRepo.findById(id);
      if (!role) {
        throw new BusinessException(IdentityErrorCode.ROLE_NOT_FOUND);
      }
      if (role.isSystem) {
        throw new BusinessException(IdentityErrorCode.SYSTEM_ROLE_PROTECTED);
      }
      role.softDelete(this.clock.now());
      await this.roleRepo.save(role);
      return role;
    });

    await this.safeAudit({
      actorUserId: actor?.userId ?? null,
      action: "admin.role.deleted",
      targetType: "role",
      targetId: deleted.id,
      metadata: { slug: deleted.slug },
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

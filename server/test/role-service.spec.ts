import { describe, expect, it } from "vitest";
import { BusinessException } from "../src/shared/error/business-exception";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { IdentityErrorCode } from "../src/modules/identity/application/identity.error-code";
import { RoleService } from "../src/modules/identity/application/role/role.service";
import {
  ALL_PERMISSION_KEYS,
  DEFAULT_MEMBER_PERMISSIONS,
  SYSTEM_ROLE_IDS,
} from "../src/modules/identity/domain/role/permission-key";
import { Role } from "../src/modules/identity/domain/role/role";
import type { RoleRepository } from "../src/modules/identity/domain/role/role.repository";
import { User } from "../src/modules/identity/domain/user/user";
import type { UserRepository } from "../src/modules/identity/domain/user/user.repository";
import type { AuthPrincipal } from "../src/modules/identity/identity.facade";

const NOW = new Date("2026-12-24T04:00:00.000Z");

function makeHarness() {
  const roles = new Map<string, Role>();
  const users = new Map<string, User>();
  const assignments = new Map<string, Set<string>>();

  const memberRole = Role.create({
    id: SYSTEM_ROLE_IDS.member,
    slug: "member",
    name: "멤버",
    isSystem: true,
    position: 2,
    permissions: DEFAULT_MEMBER_PERMISSIONS,
    now: NOW,
  });
  const ownerRole = Role.create({
    id: SYSTEM_ROLE_IDS.owner,
    slug: "owner",
    name: "소유자",
    isSystem: true,
    position: 0,
    permissions: [],
    now: NOW,
  });
  const adminRole = Role.create({
    id: SYSTEM_ROLE_IDS.admin,
    slug: "admin",
    name: "관리자",
    isSystem: true,
    position: 1,
    permissions: ALL_PERMISSION_KEYS,
    now: NOW,
  });
  roles.set(memberRole.id, memberRole);
  roles.set(ownerRole.id, ownerRole);
  roles.set(adminRole.id, adminRole);

  const seedUser = (id: string, email: string, role: "owner" | "admin" | "member", roleId: string) => {
    const user = User.create({
      id,
      email,
      displayName: email.split("@")[0] ?? id,
      passwordHash: "hash",
      role,
      now: NOW,
    });
    users.set(id, user);
    assignments.set(id, new Set([roleId]));
    return user;
  };

  seedUser("u-owner", "owner@coop.example", "owner", ownerRole.id);
  seedUser("u-bob", "bob@coop.example", "member", memberRole.id);

  const roleRepo: RoleRepository = {
    findById: async (id) => {
      const r = roles.get(id);
      return r && !r.deletedAt ? r : null;
    },
    findByIds: async (ids) => ids.map((id) => roles.get(id)).filter((r): r is Role => Boolean(r && !r.deletedAt)),
    findBySlug: async (slug) =>
      [...roles.values()].find((r) => !r.deletedAt && r.slug === slug.trim().toLowerCase()) ?? null,
    listActive: async () => [...roles.values()].filter((r) => !r.deletedAt),
    listMemberIdsByRoleIds: async (roleIds) => {
      const out = new Map<string, string[]>();
      for (const rid of roleIds) {
        const list: string[] = [];
        for (const [uid, set] of assignments.entries()) {
          if (set.has(rid)) list.push(uid);
        }
        out.set(rid, list);
      }
      return out;
    },
    listRolesByUserId: async (uid) => {
      const set = assignments.get(uid) ?? new Set();
      return [...set].map((rid) => roles.get(rid)).filter((r): r is Role => Boolean(r && !r.deletedAt));
    },
    listRolesByUserIds: async (uids) => {
      const out = new Map<string, Role[]>();
      for (const uid of uids) {
        const set = assignments.get(uid) ?? new Set();
        out.set(
          uid,
          [...set].map((rid) => roles.get(rid)).filter((r): r is Role => Boolean(r && !r.deletedAt)),
        );
      }
      return out;
    },
    replaceMembers: async (roleId, userIds) => {
      for (const set of assignments.values()) set.delete(roleId);
      for (const uid of userIds) {
        const set = assignments.get(uid) ?? new Set();
        set.add(roleId);
        assignments.set(uid, set);
      }
    },
    replaceUserRoles: async (uid, roleIds) => {
      assignments.set(uid, new Set(roleIds));
    },
    replaceUsersRole: async (uids, roleId) => {
      for (const uid of uids) {
        assignments.set(uid, roleId ? new Set([roleId]) : new Set());
      }
    },
    countActiveUsersWithRoleSlug: async (slug) => {
      let count = 0;
      for (const [uid, set] of assignments.entries()) {
        const u = users.get(uid);
        if (!u || !u.isActive) continue;
        if ([...set].some((rid) => roles.get(rid)?.slug === slug)) count += 1;
      }
      return count;
    },
    save: async (role) => {
      roles.set(role.id, role);
    },
  };

  const userRepo: UserRepository = {
    countActive: async () => [...users.values()].filter((u) => u.isActive).length,
    findById: async (id) => users.get(id) ?? null,
    findByIds: async (ids) =>
      ids.map((id) => users.get(id)).filter((u): u is User => Boolean(u)),
    findByEmail: async (email) => [...users.values()].find((u) => u.email === email) ?? null,
    updatePrimaryRoleByIds: async (ids, role, now) => {
      for (const id of ids) {
        const user = users.get(id);
        if (user) user.syncPrimaryRole(role, now);
      }
    },
    save: async (u) => {
      users.set(u.id, u);
    },
  };

  const tx: TxManager = {
    inReadTx: async (fn) => fn(),
    inWriteTx: async (fn) => fn(),
    current: () => {
      throw new Error("unused in unit test");
    },
  };

  const service = new RoleService(roleRepo, userRepo, tx, { now: () => NOW });
  const ownerActor: AuthPrincipal = {
    userId: "u-owner",
    email: "owner@coop.example",
    displayName: "소유자",
    role: "owner",
    authType: "session",
    scopes: [],
    allowedProjectIds: [],
    permissions: [],
  };

  return { service, roles, users, assignments, ownerActor, seedUser };
}

describe("RoleService (1인 1역할 · 안전장치 3종)", () => {
  it("자신이 없는 권한을 다른 역할에 부여하려는 승격 시도를 차단한다", async () => {
    const { service } = makeHarness();
    const limitedActor: AuthPrincipal = {
      userId: "u-manager",
      email: "mgr@coop.example",
      displayName: "매니저",
      role: "member",
      authType: "session",
      scopes: [],
      allowedProjectIds: [],
      permissions: ["roles.read", "roles.manage", "agents.use"],
    };

    await expect(
      service.createRole(
        { slug: "hack-admin", name: "권한 승격", permissions: ["settings.manage"] },
        limitedActor,
      ),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED });
  });

  it("본인이 보유한 역할에서 roles.manage를 스스로 해제하지 못하게 막는다", async () => {
    const { service, ownerActor, seedUser } = makeHarness();
    const mgrRole = await service.createRole(
      { slug: "role-mgr", name: "역할 매니저", permissions: ["roles.manage", "agents.use"] },
      ownerActor,
    );
    seedUser("u-mgr", "mgr@coop.example", "member", mgrRole.id);
    const mgrActor: AuthPrincipal = {
      userId: "u-mgr",
      email: "mgr@coop.example",
      displayName: "매니저",
      role: "member",
      authType: "session",
      scopes: [],
      allowedProjectIds: [],
      permissions: ["roles.read", "roles.manage", "agents.use"],
    };

    await expect(
      service.updateRole(mgrRole.id, { permissions: ["agents.use"] }, mgrActor),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.SELF_ROLE_LOCKOUT_DENIED });
  });

  it("역할 멤버 해제 시 기본 멤버로 안전 전환하고, 역할 삭제 시 지정한 대체 역할로 이관한다", async () => {
    const { service, ownerActor, assignments } = makeHarness();
    const agentRole = await service.createRole(
      { slug: "agent-ops", name: "에이전트 운영자", permissions: ["agents.manage"] },
      ownerActor,
    );
    const editorRole = await service.createRole(
      { slug: "knowledge-ed", name: "지식 편집자", permissions: ["knowledge.write"] },
      ownerActor,
    );

    // 배정 시 기존 멤버 역할은 제거되고 단일 역할만 남는다
    await service.replaceMembers(agentRole.id, ["u-bob"], ownerActor);
    expect([...assignments.get("u-bob")!]).toEqual([agentRole.id]);

    // 해제 시 고아 계정이 되지 않고 기본 멤버 역할로 전환된다
    await service.replaceMembers(agentRole.id, [], ownerActor);
    expect([...assignments.get("u-bob")!]).toEqual([SYSTEM_ROLE_IDS.member]);

    // 다시 배정 후 역할 삭제 시 지정한 대체 역할로 일괄 이관된다
    await service.replaceMembers(agentRole.id, ["u-bob"], ownerActor);
    await service.deleteRole(agentRole.id, ownerActor, editorRole.id);
    expect([...assignments.get("u-bob")!]).toEqual([editorRole.id]);

    // 삭제 대상 자신을 대체 역할로 지정하면 거부된다
    await expect(service.deleteRole(editorRole.id, ownerActor, editorRole.id)).rejects.toBeInstanceOf(
      BusinessException,
    );
  });

  it("다른 역할 배정으로 유일한 활성 소유자를 덮어쓰는 시도를 차단한다", async () => {
    const { service, ownerActor, assignments, users } = makeHarness();

    await expect(
      service.replaceMembers(SYSTEM_ROLE_IDS.admin, ["u-owner"], ownerActor),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.LAST_OWNER_REQUIRED });

    expect([...assignments.get("u-owner")!]).toEqual([SYSTEM_ROLE_IDS.owner]);
    expect(users.get("u-owner")!.role).toBe("owner");
  });

  it("비소유자 관리자는 소유자를 다른 역할로 옮기거나 본인 권한 관리 권한을 스스로 해제할 수 없다", async () => {
    const { service, seedUser } = makeHarness();
    seedUser("u-admin", "admin@coop.example", "admin", SYSTEM_ROLE_IDS.admin);
    const adminActor: AuthPrincipal = {
      userId: "u-admin",
      email: "admin@coop.example",
      displayName: "관리자",
      role: "admin",
      authType: "session",
      scopes: [],
      allowedProjectIds: [],
      permissions: ALL_PERMISSION_KEYS,
    };

    await expect(
      service.replaceMembers(SYSTEM_ROLE_IDS.admin, ["u-admin", "u-owner"], adminActor),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED });

    await expect(
      service.replaceMembers(SYSTEM_ROLE_IDS.member, ["u-admin"], adminActor),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.SELF_ROLE_LOCKOUT_DENIED });
  });

  it("transferOwnership은 소유자 권한을 원자적으로 이전하고 잘못된 대상·권한을 차단한다", async () => {
    const { service, ownerActor, assignments, users, seedUser } = makeHarness();
    seedUser("u-admin", "admin@coop.example", "admin", SYSTEM_ROLE_IDS.admin);
    const inactiveUser = seedUser("u-inactive", "off@coop.example", "member", SYSTEM_ROLE_IDS.member);
    inactiveUser.deactivate(NOW);

    const adminActor: AuthPrincipal = {
      userId: "u-admin",
      email: "admin@coop.example",
      displayName: "관리자",
      role: "admin",
      authType: "session",
      scopes: [],
      allowedProjectIds: [],
      permissions: ALL_PERMISSION_KEYS,
    };

    await expect(
      service.transferOwnership({ targetUserId: "u-bob" }, adminActor),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED });

    await expect(
      service.transferOwnership({ targetUserId: "u-owner" }, ownerActor),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.INVALID_OWNER_TRANSFER });

    await expect(
      service.transferOwnership({ targetUserId: "u-inactive" }, ownerActor),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.INVALID_OWNER_TRANSFER });

    await expect(
      service.transferOwnership(
        { targetUserId: "u-bob", previousOwnerNextRoleId: SYSTEM_ROLE_IDS.owner },
        ownerActor,
      ),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.INVALID_FALLBACK_ROLE });

    const res = await service.transferOwnership({ targetUserId: "u-bob" }, ownerActor);
    expect(res.newOwnerUserId).toBe("u-bob");
    expect(res.previousOwnerUserId).toBe("u-owner");
    expect(res.previousOwnerNextRoleId).toBe(SYSTEM_ROLE_IDS.admin);
    expect([...assignments.get("u-bob")!]).toEqual([SYSTEM_ROLE_IDS.owner]);
    expect(users.get("u-bob")!.role).toBe("owner");
    expect([...assignments.get("u-owner")!]).toEqual([SYSTEM_ROLE_IDS.admin]);
    expect(users.get("u-owner")!.role).toBe("admin");
    expect(res.ownerRole.memberIds).toEqual(["u-bob"]);
  });
});

import fs from "node:fs";
import path from "node:path";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import {
  generatePublicId,
  isPublicId,
  isPublicIdUniqueConflict,
  isUuid,
  PUBLIC_ID_ALPHABET,
  PUBLIC_ID_LENGTH,
  withPublicIdRetry,
} from "../src/shared/domain/public-id";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { ProjectService } from "../src/modules/identity/application/project/project.service";
import { RoleService } from "../src/modules/identity/application/role/role.service";
import { TeamService } from "../src/modules/identity/application/team/team.service";
import type { IdentityQuery } from "../src/modules/identity/application/identity.query";
import { Project } from "../src/modules/identity/domain/project/project";
import type { ProjectRepository } from "../src/modules/identity/domain/project/project.repository";
import {
  ALL_PERMISSION_KEYS,
  DEFAULT_MEMBER_PERMISSIONS,
  SYSTEM_ROLE_IDS,
} from "../src/modules/identity/domain/role/permission-key";
import { Role } from "../src/modules/identity/domain/role/role";
import type { RoleRepository } from "../src/modules/identity/domain/role/role.repository";
import { Team } from "../src/modules/identity/domain/team/team";
import type { TeamRepository } from "../src/modules/identity/domain/team/team.repository";
import { User } from "../src/modules/identity/domain/user/user";
import type { UserRepository } from "../src/modules/identity/domain/user/user.repository";
import type { AuthPrincipal } from "../src/modules/identity/identity.facade";
import { DrizzleProjectRepository } from "../src/modules/identity/infrastructure/drizzle-project.repository";
import { DrizzleRoleRepository } from "../src/modules/identity/infrastructure/drizzle-role.repository";
import { DrizzleTeamRepository } from "../src/modules/identity/infrastructure/drizzle-team.repository";
import { DrizzleUserRepository } from "../src/modules/identity/infrastructure/drizzle-user.repository";

const NOW = new Date("2026-12-29T08:00:00.000Z");

function makePgUniqueError(constraint: string, detail?: string): Error {
  const cause = Object.assign(new Error("duplicate key value violates unique constraint"), {
    code: "23505",
    constraint,
    detail,
  });
  return Object.assign(new Error("Failed query"), { cause });
}

function makeInspectingTx(rowsByTable: {
  publicIdRow?: Record<string, unknown> | null;
  uuidRow?: Record<string, unknown> | null;
}) {
  const dialect = new PgDialect();
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const fakeDb = {
    select: () => ({
      from: () => ({
        where: (condition: SQL) => {
          const compiled = dialect.sqlToQuery(condition);
          calls.push({ sql: compiled.sql, params: compiled.params });
          return {
            limit: async () => {
              if (compiled.sql.includes('"public_id"')) {
                return rowsByTable.publicIdRow ? [rowsByTable.publicIdRow] : [];
              }
              return rowsByTable.uuidRow ? [rowsByTable.uuidRow] : [];
            },
          };
        },
      }),
    }),
  };
  const tx: TxManager = {
    inReadTx: async (fn) => fn(),
    inWriteTx: async (fn) => fn(),
    current: () => fakeDb as unknown as ReturnType<TxManager["current"]>,
  };
  return { tx, calls };
}

describe("public-id 기반 유틸", () => {
  it("generatePublicId는 12자 Base62 문자열을 생성하고 UUID와 구분된다", () => {
    const sample = generatePublicId();
    expect(sample).toHaveLength(PUBLIC_ID_LENGTH);
    expect(isPublicId(sample)).toBe(true);
    expect(isUuid(sample)).toBe(false);
    expect(isPublicId("Ab09Zz12Xy34")).toBe(true);
    expect(isPublicId("Ab09Zz12Xy3")).toBe(false);
    expect(isPublicId("Ab09Zz12Xy345")).toBe(false);
    expect(isPublicId("Ab09Zz12-y34")).toBe(false);
    expect(isPublicId("Ab09Zz12_y34")).toBe(false);
    expect(isUuid(SYSTEM_ROLE_IDS.owner)).toBe(true);
    expect(isUuid("550E8400-E29B-41D4-A716-446655440000")).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);
  });

  it("rejection sampling으로 248~255 바이트를 폐기해 모듈러 편향 없이 매핑한다", () => {
    const bytes = new Uint8Array([
      248, 249, 250, 251, 252, 253, 254, 255,
      0, 10, 36, 61, 62, 72, 98, 123,
      247, 1, 2, 3, 248, 4, 5, 6,
    ]);
    let calls = 0;
    const id = generatePublicId(() => {
      calls += 1;
      return bytes;
    });
    expect(calls).toBe(1);
    expect(id).toBe(
      `${PUBLIC_ID_ALPHABET[0]}${PUBLIC_ID_ALPHABET[10]}${PUBLIC_ID_ALPHABET[36]}${PUBLIC_ID_ALPHABET[61]}` +
        `${PUBLIC_ID_ALPHABET[0]}${PUBLIC_ID_ALPHABET[10]}${PUBLIC_ID_ALPHABET[36]}${PUBLIC_ID_ALPHABET[61]}` +
        `${PUBLIC_ID_ALPHABET[61]}${PUBLIC_ID_ALPHABET[1]}${PUBLIC_ID_ALPHABET[2]}${PUBLIC_ID_ALPHABET[3]}`,
    );
    expect(isPublicId(id)).toBe(true);
  });

  it("다량 생성 시 높은 고유성과 3종 문자군(숫자·대문자·소문자) 분포를 유지한다", () => {
    const generated = new Set<string>();
    for (let i = 0; i < 2000; i += 1) {
      const id = generatePublicId();
      expect(isPublicId(id)).toBe(true);
      generated.add(id);
    }
    expect(generated.size).toBe(2000);
    const joined = [...generated].join("");
    expect(/[0-9]/.test(joined)).toBe(true);
    expect(/[A-Z]/.test(joined)).toBe(true);
    expect(/[a-z]/.test(joined)).toBe(true);
  });

  it("withPublicIdRetry는 public_id 충돌에 한해 최대 5회 재시도(총 6회)하고 다른 UNIQUE 오류는 즉시 던진다", async () => {
    const seen: string[] = [];
    const ids = ["id0000000001", "id0000000002", "id0000000003", "id0000000004", "id0000000005", "id0000000006"];
    let cursor = 0;

    const succeeded = await withPublicIdRetry(
      async (publicId, attempt) => {
        seen.push(publicId);
        if (attempt < 6) {
          throw makePgUniqueError("uq_users_public_id");
        }
        return publicId;
      },
      { generateId: () => ids[cursor++]! },
    );

    expect(succeeded).toBe("id0000000006");
    expect(seen).toEqual(ids);

    let exhaustedAttempts = 0;
    await expect(
      withPublicIdRetry(async () => {
        exhaustedAttempts += 1;
        throw makePgUniqueError("users_public_id_key");
      }),
    ).rejects.toThrow();
    expect(exhaustedAttempts).toBe(6);

    let emailConflictAttempts = 0;
    const emailErr = makePgUniqueError("uq_users_email_active", "Key (lower(email))=(a@b.c) already exists.");
    expect(isPublicIdUniqueConflict(emailErr)).toBe(false);
    await expect(
      withPublicIdRetry(async () => {
        emailConflictAttempts += 1;
        throw emailErr;
      }),
    ).rejects.toBe(emailErr);
    expect(emailConflictAttempts).toBe(1);
  });
});

describe("identity 애그리거트·리포지토리·서비스 public_id 및 UUID 하위호환", () => {
  it("User·Team·Role·Project 생성 시 12자 publicId를 자동 발급하고 잘못된 형식은 거부한다", () => {
    const user = User.create({
      id: "11111111-1111-4111-8111-111111111111",
      email: "user@example.com",
      displayName: "사용자",
      passwordHash: null,
      role: "member",
      now: NOW,
    });
    const team = Team.create({
      id: "22222222-2222-4222-8222-222222222222",
      slug: "platform",
      name: "플랫폼",
      now: NOW,
    });
    const role = Role.create({
      id: SYSTEM_ROLE_IDS.member,
      slug: "member",
      name: "멤버",
      isSystem: true,
      permissions: DEFAULT_MEMBER_PERMISSIONS,
      now: NOW,
    });
    const project = Project.create({
      id: "33333333-3333-4333-8333-333333333333",
      slug: "cowork",
      name: "Cowork",
      repoSlug: null,
      ontologyProductKey: null,
      visibility: "private",
      now: NOW,
    });

    expect(isPublicId(user.publicId)).toBe(true);
    expect(isPublicId(team.publicId)).toBe(true);
    expect(isPublicId(role.publicId)).toBe(true);
    expect(isPublicId(project.publicId)).toBe(true);

    expect(() =>
      User.create({
        id: "11111111-1111-4111-8111-111111111111",
        publicId: "bad-id",
        email: "bad@example.com",
        displayName: "잘못됨",
        passwordHash: null,
        role: "member",
        now: NOW,
      }),
    ).toThrow(DomainRuleViolation);
  });

  it("Drizzle 4종 리포지토리는 public_id를 우선 매칭하고 UUID 하위호환 및 비정상 ID 조기 차단을 지원한다", async () => {
    const userRow = {
      id: "11111111-1111-4111-8111-111111111111",
      publicId: "Usr123Abc456",
      email: "user@example.com",
      displayName: "사용자",
      title: "",
      phone: "",
      birthDate: "",
      note: "",
      avatarMember: null,
      avatarStyle: "3d" as const,
      avatarBgColor: null,
      avatarUrl: null,
      avatarDominantColor: null,
      passwordHash: null,
      role: "member" as const,
      isActive: true,
      monthlyTokenLimit: null,
      quotaEnforceHardBlock: false,
      quotaWarn80Month: null,
      quotaWarn100Month: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };
    const teamRow = {
      id: "22222222-2222-4222-8222-222222222222",
      publicId: "Tem123Abc456",
      slug: "platform",
      name: "플랫폼",
      description: "",
      colorHex: "#2563EB",
      icon: null,
      parentId: null,
      leadUserId: null,
      position: 0,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };
    const roleRow = {
      id: SYSTEM_ROLE_IDS.owner,
      publicId: "Rol123Abc456",
      slug: "owner",
      name: "소유자",
      description: "",
      position: 0,
      isSystem: true,
      permissions: [...ALL_PERMISSION_KEYS],
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };
    const projectRow = {
      id: "33333333-3333-4333-8333-333333333333",
      publicId: "Prj123Abc456",
      slug: "cowork",
      name: "Cowork",
      repoSlug: null,
      ontologyProductKey: null,
      visibility: "private" as const,
      isActive: true,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };

    const userTx = makeInspectingTx({ publicIdRow: userRow, uuidRow: userRow });
    const userRepo = new DrizzleUserRepository(userTx.tx);
    expect((await userRepo.findById(userRow.publicId))?.id).toBe(userRow.id);
    expect((await userRepo.findById(userRow.id))?.publicId).toBe(userRow.publicId);
    expect(await userRepo.findById("invalid-id")).toBeNull();
    expect(userTx.calls).toHaveLength(2);
    expect(userTx.calls[0]!.sql).toContain('"public_id"');
    expect(userTx.calls[1]!.sql).toContain('"id"');

    const teamTx = makeInspectingTx({ publicIdRow: teamRow, uuidRow: teamRow });
    const teamRepo = new DrizzleTeamRepository(teamTx.tx);
    expect((await teamRepo.findById(teamRow.publicId))?.id).toBe(teamRow.id);
    expect((await teamRepo.findById(teamRow.id))?.publicId).toBe(teamRow.publicId);
    expect(await teamRepo.findById("invalid-id")).toBeNull();
    expect(teamTx.calls).toHaveLength(2);
    expect(teamTx.calls[0]!.sql).toContain('"public_id"');
    expect(teamTx.calls[1]!.sql).toContain('"id"');

    const roleTx = makeInspectingTx({ publicIdRow: roleRow, uuidRow: roleRow });
    const roleRepo = new DrizzleRoleRepository(roleTx.tx);
    expect((await roleRepo.findById(roleRow.publicId))?.id).toBe(roleRow.id);
    expect((await roleRepo.findById(SYSTEM_ROLE_IDS.owner))?.publicId).toBe(roleRow.publicId);
    expect(await roleRepo.findById("invalid-id")).toBeNull();
    expect(roleTx.calls).toHaveLength(2);
    expect(roleTx.calls[0]!.sql).toContain('"public_id"');
    expect(roleTx.calls[1]!.sql).toContain('"id"');

    const projectTx = makeInspectingTx({ publicIdRow: projectRow, uuidRow: projectRow });
    const projectRepo = new DrizzleProjectRepository(projectTx.tx);
    expect((await projectRepo.findById(projectRow.publicId))?.id).toBe(projectRow.id);
    expect((await projectRepo.findById(projectRow.id))?.publicId).toBe(projectRow.publicId);
    expect(await projectRepo.findById("invalid-id")).toBeNull();
    expect(projectTx.calls).toHaveLength(2);
    expect(projectTx.calls[0]!.sql).toContain('"public_id"');
    expect(projectTx.calls[1]!.sql).toContain('"id"');
  });

  it("RoleService·TeamService·ProjectService는 publicId 충돌 재시도 및 듀얼 리드 조회·응답 노출을 수행한다", async () => {
    const rolesMap = new Map<string, Role>();
    const teamsMap = new Map<string, Team>();
    const projectsMap = new Map<string, Project>();
    let roleSaveAttempts = 0;
    let projectSaveAttempts = 0;

    const findDual = <T extends { id: string; publicId: string; deletedAt: Date | null }>(
      map: Map<string, T>,
      id: string,
    ): T | null => {
      const items = [...map.values()].filter((v) => !v.deletedAt);
      return items.find((v) => v.publicId === id) ?? items.find((v) => v.id === id) ?? null;
    };

    const roleRepo: RoleRepository = {
      findById: async (id) => findDual(rolesMap, id),
      findByIds: async (ids) => ids.map((id) => rolesMap.get(id)).filter((r): r is Role => Boolean(r)),
      findBySlug: async (slug) =>
        [...rolesMap.values()].find((r) => !r.deletedAt && r.slug === slug) ?? null,
      listActive: async () => [...rolesMap.values()].filter((r) => !r.deletedAt),
      listMemberIdsByRoleIds: async () => new Map(),
      listRolesByUserId: async () => [],
      listRolesByUserIds: async () => new Map(),
      replaceMembers: async () => {},
      replaceUserRoles: async () => {},
      replaceUsersRole: async () => {},
      countActiveUsersWithRoleSlug: async () => 1,
      save: async (role) => {
        roleSaveAttempts += 1;
        if (roleSaveAttempts === 1) {
          throw makePgUniqueError("uq_roles_public_id");
        }
        rolesMap.set(role.id, role);
      },
    };

    const userRepo: UserRepository = {
      countActive: async () => 1,
      findById: async () => null,
      findByIds: async () => [],
      findByEmail: async () => null,
      updatePrimaryRoleByIds: async () => {},
      save: async () => {},
    };

    const teamRepo: TeamRepository = {
      findById: async (id) => findDual(teamsMap, id),
      findBySlug: async (slug) =>
        [...teamsMap.values()].find((t) => !t.deletedAt && t.slug === slug) ?? null,
      listActive: async () => [...teamsMap.values()].filter((t) => !t.deletedAt),
      listMembersByTeamIds: async () => new Map(),
      listMembershipsByUserIds: async () => new Map(),
      listMembershipsByUserId: async () => [],
      replaceMembers: async () => {},
      addMemberIfMissing: async () => {},
      replaceUserTeams: async () => {},
      reparentChildren: async () => {},
      save: async (team) => {
        teamsMap.set(team.id, team);
      },
    };

    const projectRepo: ProjectRepository = {
      findById: async (id) => findDual(projectsMap, id),
      findBySlug: async (slug) =>
        [...projectsMap.values()].find((p) => !p.deletedAt && p.slug === slug) ?? null,
      save: async (project) => {
        projectSaveAttempts += 1;
        if (projectSaveAttempts === 1) {
          throw makePgUniqueError("uq_projects_public_id");
        }
        projectsMap.set(project.id, project);
      },
      addMember: async () => {},
      hasMember: async () => true,
      countMembers: async () => 1,
      listMemberProjectIds: async () => [],
      listProjectIdsWithMembers: async () => [],
    };

    const identityQuery: IdentityQuery = {
      listUsers: async () => [],
      findUserSummariesByIds: async () => new Map(),
      findUserNotificationPrefsByIds: async () => new Map(),
      getMonthlyTokenUsageByUserIds: async () => new Map(),
      listPatsByUser: async () => [],
      listProjects: async () => [],
      findProjectBySlug: async () => null,
    };

    const tx: TxManager = {
      inReadTx: async (fn) => fn(),
      inWriteTx: async (fn) => fn(),
      current: () => {
        throw new Error("unused");
      },
    };

    const clock = { now: () => NOW };
    const ownerActor: AuthPrincipal = {
      userId: "11111111-1111-4111-8111-111111111111",
      email: "owner@example.com",
      displayName: "소유자",
      role: "owner",
      authType: "session",
      scopes: ["projects:write"],
      allowedProjectIds: null,
      permissions: [...ALL_PERMISSION_KEYS],
    };

    const roleService = new RoleService(roleRepo, userRepo, tx, clock);
    const createdRole = await roleService.createRole(
      { slug: "reviewer", name: "리뷰어", permissions: ["knowledge.read"] },
      ownerActor,
    );
    expect(roleSaveAttempts).toBe(2);
    expect(isPublicId(createdRole.publicId!)).toBe(true);
    expect(isUuid(createdRole.id)).toBe(true);

    const updatedRoleByPublicId = await roleService.updateRole(
      createdRole.publicId!,
      { name: "시니어 리뷰어" },
      ownerActor,
    );
    expect(updatedRoleByPublicId.id).toBe(createdRole.id);
    expect(updatedRoleByPublicId.name).toBe("시니어 리뷰어");

    const teamService = new TeamService(teamRepo, roleRepo, identityQuery, tx, clock);
    const createdTeam = await teamService.createTeam(
      { slug: "design", name: "디자인" },
      ownerActor,
    );
    expect(isPublicId(createdTeam.publicId!)).toBe(true);

    const updatedByPublicId = await teamService.updateTeam(
      createdTeam.publicId!,
      { name: "프로덕트 디자인" },
      ownerActor,
    );
    expect(updatedByPublicId.id).toBe(createdTeam.id);
    expect(updatedByPublicId.name).toBe("프로덕트 디자인");

    const updatedByLegacyUuid = await teamService.updateTeam(
      createdTeam.id,
      { description: "UUID 하위호환" },
      ownerActor,
    );
    expect(updatedByLegacyUuid.description).toBe("UUID 하위호환");

    const orgSnapshot = await teamService.getFoundationOrgSnapshot();
    expect(orgSnapshot.teams[0]?.publicId).toBe(createdTeam.publicId);

    const projectService = new ProjectService(projectRepo, identityQuery, tx, clock);
    const createdProject = await projectService.createProject(ownerActor, {
      slug: "cowork-core",
      name: "Cowork 코어",
      visibility: "private",
    });
    expect(projectSaveAttempts).toBe(2);
    expect(isPublicId(createdProject.publicId!)).toBe(true);
    expect(isUuid(createdProject.id)).toBe(true);
  });

  it("0025_nanoid_public_ids.sql은 pgcrypto 없이 PostgreSQL 기본 함수로 6종 테이블을 멱등 마이그레이션한다", () => {
    const sqlPath = path.resolve(__dirname, "../drizzle/0025_nanoid_public_ids.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");
    const tables = [
      "users",
      "teams",
      "roles",
      "projects",
      "chat_rooms",
      "assistant_profiles",
    ];

    const sqlWithoutComments = sql
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");

    expect(sqlWithoutComments.toLowerCase()).not.toContain("gen_random_bytes");
    expect(sqlWithoutComments.toLowerCase()).not.toContain("pgcrypto");
    expect(sqlWithoutComments).toContain("gen_random_uuid()");
    expect(sqlWithoutComments).toContain("v_byte < 248");
    expect(sqlWithoutComments).toContain("unique_violation");
    for (const table of tables) {
      expect(sql).toContain(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS public_id text;`);
      expect(sql).toContain(`CREATE UNIQUE INDEX IF NOT EXISTS uq_${table}_public_id ON ${table} (public_id);`);
      expect(sql).toContain(`ALTER TABLE ${table} ALTER COLUMN public_id SET NOT NULL;`);
    }
  });
});

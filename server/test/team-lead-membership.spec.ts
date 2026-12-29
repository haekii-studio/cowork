import { describe, expect, it } from "vitest";
import { FixedClock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import type { IdentityQuery } from "../src/modules/identity/application/identity.query";
import { TeamService } from "../src/modules/identity/application/team/team.service";
import type { RoleRepository } from "../src/modules/identity/domain/role/role.repository";
import type { Team } from "../src/modules/identity/domain/team/team";
import type {
  TeamMembershipRow,
  TeamRepository,
} from "../src/modules/identity/domain/team/team.repository";
import type { AuthPrincipal } from "../src/modules/identity/identity.facade";

const NOW = new Date("2026-12-29T06:45:00.000Z");

const ownerPrincipal: AuthPrincipal = {
  userId: "u-owner",
  email: "owner@example.org",
  displayName: "고래밥",
  role: "owner",
  authType: "session",
  scopes: [],
  allowedProjectIds: null,
};

function makeHarness() {
  const teams = new Map<string, Team>();
  const memberships: TeamMembershipRow[] = [];

  const teamRepo: TeamRepository = {
    findById: async (id) => {
      const t = teams.get(id);
      return t && !t.deletedAt ? t : null;
    },
    findBySlug: async (slug) =>
      [...teams.values()].find((t) => !t.deletedAt && t.slug === slug.trim().toLowerCase()) ?? null,
    listActive: async () => [...teams.values()].filter((t) => !t.deletedAt),
    listMembersByTeamIds: async (teamIds) => {
      const map = new Map<string, TeamMembershipRow[]>();
      for (const tid of teamIds) {
        map.set(
          tid,
          memberships.filter((m) => m.teamId === tid),
        );
      }
      return map;
    },
    listMembershipsByUserIds: async (userIds) => {
      const map = new Map<string, TeamMembershipRow[]>();
      for (const uid of userIds) {
        map.set(
          uid,
          memberships.filter((m) => m.userId === uid),
        );
      }
      return map;
    },
    listMembershipsByUserId: async (userId) => memberships.filter((m) => m.userId === userId),
    replaceMembers: async (teamId, next) => {
      for (let i = memberships.length - 1; i >= 0; i -= 1) {
        if (memberships[i]!.teamId === teamId) memberships.splice(i, 1);
      }
      for (const m of next) {
        memberships.push({ teamId, userId: m.userId, isPrimary: m.isPrimary });
      }
    },
    addMemberIfMissing: async (teamId, userId, isPrimary) => {
      if (memberships.some((m) => m.teamId === teamId && m.userId === userId)) return;
      if (isPrimary) {
        for (let i = 0; i < memberships.length; i += 1) {
          if (memberships[i]!.userId === userId && memberships[i]!.isPrimary) {
            memberships[i] = { ...memberships[i]!, isPrimary: false };
          }
        }
      }
      memberships.push({ teamId, userId, isPrimary });
    },
    replaceUserTeams: async () => undefined,
    reparentChildren: async () => undefined,
    save: async (team) => {
      teams.set(team.id, team);
    },
  };

  const identityQuery = {
    findUserSummariesByIds: async (ids: ReadonlyArray<string>) =>
      new Map(
        ids.map((id) => [
          id,
          { id, displayName: id === "u-owner" ? "고래밥" : "팀원", email: `${id}@example.org` },
        ]),
      ),
  } as unknown as IdentityQuery;

  const tx: TxManager = {
    inReadTx: async (fn) => fn(),
    inWriteTx: async (fn) => fn(),
    current: () => {
      throw new Error("unused in unit test");
    },
  };

  const service = new TeamService(
    teamRepo,
    {} as RoleRepository,
    identityQuery,
    tx,
    new FixedClock(NOW),
  );

  return { service, teams, memberships };
}

describe("TeamService 리더 자동 소속 및 삭제 시 정리", () => {
  it("팀 생성 시 지정한 리더가 주 소속이 없으면 isPrimary=true로 자동 추가되고, 이미 주 소속이 있으면 겸직으로 추가된다", async () => {
    const { service, memberships } = makeHarness();

    const first = await service.createTeam(
      { slug: "osteam", name: "운영팀", leadUserId: "u-owner" },
      ownerPrincipal,
    );
    expect(first.members).toHaveLength(1);
    expect(first.members[0]).toMatchObject({ userId: "u-owner", isPrimary: true });

    const second = await service.createTeam(
      { slug: "design", name: "디자인팀", leadUserId: "u-owner" },
      ownerPrincipal,
    );
    expect(second.members).toHaveLength(1);
    expect(second.members[0]).toMatchObject({ userId: "u-owner", isPrimary: false });
    expect(memberships.filter((m) => m.isPrimary)).toHaveLength(1);
  });

  it("팀 수정 시 새 리더를 지정하면 미소속일 때만 자동 추가한다", async () => {
    const { service, memberships } = makeHarness();

    const team = await service.createTeam({ slug: "product", name: "제품팀" }, ownerPrincipal);
    expect(team.members).toHaveLength(0);

    const updated = await service.updateTeam(team.id, { leadUserId: "u-bob" }, ownerPrincipal);
    expect(updated.members).toHaveLength(1);
    expect(updated.members[0]).toMatchObject({ userId: "u-bob", isPrimary: true });

    // 이미 소속된 리더로 다시 저장해도 중복 행이 생기지 않는다.
    await service.updateTeam(team.id, { leadUserId: "u-bob", name: "제품팀 개편" }, ownerPrincipal);
    expect(memberships.filter((m) => m.teamId === team.id && m.userId === "u-bob")).toHaveLength(1);
  });

  it("팀 삭제 시 해당 팀의 team_members 잔존 행을 모두 정리한다", async () => {
    const { service, memberships } = makeHarness();

    const team = await service.createTeam(
      { slug: "temp", name: "임시팀", leadUserId: "u-owner" },
      ownerPrincipal,
    );
    expect(memberships).toHaveLength(1);

    await service.deleteTeam(team.id, ownerPrincipal);
    expect(memberships).toHaveLength(0);
  });
});

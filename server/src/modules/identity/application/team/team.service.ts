import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { withPublicIdRetry } from "../../../../shared/domain/public-id";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import { Team } from "../../domain/team/team";
import { TeamHierarchyPolicy } from "../../domain/team/team-hierarchy.policy";
import { TEAM_REPOSITORY_TOKEN, type TeamRepository } from "../../domain/team/team.repository";
import { ROLE_REPOSITORY_TOKEN, type RoleRepository } from "../../domain/role/role.repository";
import type { AuthPrincipal, TeamSummary } from "../../identity.facade";
import { IdentityErrorCode } from "../identity.error-code";
import { IDENTITY_QUERY_TOKEN, type IdentityQuery } from "../identity.query";
import type {
  FoundationOrgMemberView,
  FoundationOrgSnapshotView,
  FoundationOrgTeamView,
  TeamsListView,
  TeamView,
} from "../identity.views";
import type { CreateTeamRequest, UpdateTeamRequest } from "./team.requests";

@Injectable()
export class TeamService {
  constructor(
    @Inject(TEAM_REPOSITORY_TOKEN) private readonly teamRepo: TeamRepository,
    @Inject(ROLE_REPOSITORY_TOKEN) private readonly roleRepo: RoleRepository,
    @Inject(IDENTITY_QUERY_TOKEN) private readonly identityQuery: IdentityQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Optional() @Inject(AUDIT_FACADE_TOKEN) private readonly audit?: AuditFacade,
  ) {}

  async listTeams(): Promise<TeamsListView> {
    return this.tx.inReadTx(async () => {
      const activeTeams = await this.teamRepo.listActive();
      if (activeTeams.length === 0) {
        return { teamsEnabled: false, items: [] };
      }

      const flattened = TeamHierarchyPolicy.flattenWithDepth(activeTeams);
      const memberMap = await this.teamRepo.listMembersByTeamIds(activeTeams.map((t) => t.id));
      const userIdSet = new Set<string>();
      for (const t of activeTeams) {
        if (t.leadUserId) userIdSet.add(t.leadUserId);
      }
      for (const rows of memberMap.values()) {
        for (const r of rows) userIdSet.add(r.userId);
      }
      const userMap = await this.identityQuery.findUserSummariesByIds(Array.from(userIdSet));

      const items: TeamView[] = flattened.map(({ team, depth }) =>
        TeamService.buildTeamView(team, depth, memberMap.get(team.id) ?? [], userMap),
      );

      return { teamsEnabled: true, items };
    });
  }

  async createTeam(input: CreateTeamRequest, actor?: AuthPrincipal): Promise<TeamView> {
    const created = await withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const existing = await this.teamRepo.findBySlug(input.slug);
        if (existing) {
          throw new BusinessException(IdentityErrorCode.TEAM_ALREADY_EXISTS);
        }
        if (input.parentId) {
          const parent = await this.teamRepo.findById(input.parentId);
          if (!parent) {
            throw new BusinessException(
              IdentityErrorCode.TEAM_NOT_FOUND,
              "지정한 상위 팀을 찾을 수 없습니다.",
            );
          }
        }
        const team = Team.create({
          id: crypto.randomUUID(),
          publicId,
          slug: input.slug,
          name: input.name,
          description: input.description,
          colorHex: input.colorHex,
          icon: input.icon,
          parentId: input.parentId ?? null,
          leadUserId: input.leadUserId ?? null,
          position: input.position ?? 0,
          now: this.clock.now(),
        });
        await this.teamRepo.save(team);
        if (team.leadUserId) {
          const existingMemberships = await this.teamRepo.listMembershipsByUserId(team.leadUserId);
          const hasPrimary = existingMemberships.some((m) => m.isPrimary);
          await this.teamRepo.addMemberIfMissing(team.id, team.leadUserId, !hasPrimary);
        }
        return team;
      }),
    );

    await this.safeAudit({
      actorUserId: actor?.userId ?? null,
      action: "admin.team.created",
      targetType: "team",
      targetId: created.id,
      metadata: { slug: created.slug, name: created.name, parentId: created.parentId },
    });

    return this.getTeamViewById(created.id);
  }

  async updateTeam(id: string, input: UpdateTeamRequest, actor?: AuthPrincipal): Promise<TeamView> {
    const updated = await this.tx.inWriteTx(async () => {
      const activeTeams = await this.teamRepo.listActive();
      const target =
        activeTeams.find((t) => t.publicId === id) ?? activeTeams.find((t) => t.id === id);
      if (!target) {
        throw new BusinessException(IdentityErrorCode.TEAM_NOT_FOUND);
      }
      if (input.parentId !== undefined) {
        if (input.parentId !== null && !activeTeams.some((t) => t.id === input.parentId)) {
          throw new BusinessException(
            IdentityErrorCode.TEAM_NOT_FOUND,
            "지정한 상위 팀을 찾을 수 없습니다.",
          );
        }
        TeamHierarchyPolicy.assertNoCycle(activeTeams, target.id, input.parentId);
      }
      target.update(input, this.clock.now());
      await this.teamRepo.save(target);
      if (input.leadUserId) {
        const existingMemberships = await this.teamRepo.listMembershipsByUserId(input.leadUserId);
        if (!existingMemberships.some((m) => m.teamId === target.id)) {
          const hasPrimary = existingMemberships.some((m) => m.isPrimary);
          await this.teamRepo.addMemberIfMissing(target.id, input.leadUserId, !hasPrimary);
        }
      }
      return target;
    });

    await this.safeAudit({
      actorUserId: actor?.userId ?? null,
      action: "admin.team.updated",
      targetType: "team",
      targetId: updated.id,
      metadata: {
        slug: updated.slug,
        name: updated.name,
        parentId: updated.parentId,
        leadUserId: updated.leadUserId,
      },
    });

    return this.getTeamViewById(updated.id);
  }

  async replaceMembers(
    id: string,
    members: ReadonlyArray<{ userId: string; isPrimary: boolean }>,
    actor?: AuthPrincipal,
  ): Promise<TeamView> {
    const team = await this.tx.inWriteTx(async () => {
      const found = await this.teamRepo.findById(id);
      if (!found) {
        throw new BusinessException(IdentityErrorCode.TEAM_NOT_FOUND);
      }
      await this.teamRepo.replaceMembers(found.id, members);
      return found;
    });

    await this.safeAudit({
      actorUserId: actor?.userId ?? null,
      action: "admin.team.members_updated",
      targetType: "team",
      targetId: team.id,
      metadata: { slug: team.slug, memberCount: members.length },
    });

    return this.getTeamViewById(team.id);
  }

  async deleteTeam(id: string, actor?: AuthPrincipal): Promise<void> {
    const now = this.clock.now();
    const deleted = await this.tx.inWriteTx(async () => {
      const found = await this.teamRepo.findById(id);
      if (!found) {
        throw new BusinessException(IdentityErrorCode.TEAM_NOT_FOUND);
      }
      // 하위 팀이 고아가 되지 않도록 삭제 팀의 상위 팀으로 승격 연결하고, 소속 잔존 행을 함께 정리합니다.
      await this.teamRepo.reparentChildren(found.id, found.parentId, now);
      await this.teamRepo.replaceMembers(found.id, []);
      found.softDelete(now);
      await this.teamRepo.save(found);
      return found;
    });

    await this.safeAudit({
      actorUserId: actor?.userId ?? null,
      action: "admin.team.deleted",
      targetType: "team",
      targetId: deleted.id,
      metadata: { slug: deleted.slug },
    });
  }

  async listTeamMemberUserIds(teamIds: ReadonlyArray<string>): Promise<string[]> {
    if (teamIds.length === 0) return [];
    const map = await this.tx.inReadTx(() => this.teamRepo.listMembersByTeamIds(teamIds));
    const unique = new Set<string>();
    for (const rows of map.values()) {
      for (const row of rows) unique.add(row.userId);
    }
    return Array.from(unique);
  }

  async listUserTeamIds(userId: string): Promise<string[]> {
    if (!userId) return [];
    const rows = await this.tx.inReadTx(() => this.teamRepo.listMembershipsByUserId(userId));
    return Array.from(new Set(rows.map((r) => r.teamId)));
  }

  async listAllTeams(): Promise<TeamSummary[]> {
    const activeTeams = await this.tx.inReadTx(() => this.teamRepo.listActive());
    return activeTeams.map((t) => ({ id: t.id, publicId: t.publicId, slug: t.slug, name: t.name }));
  }

  /**
   * 외부 인앱(org:read 스코프)에 멤버 목록·팀 트리·대표 소속 팀을 제공합니다.
   */
  async getFoundationOrgSnapshot(): Promise<FoundationOrgSnapshotView> {
    return this.tx.inReadTx(async () => {
      // 단일 읽기 트랜잭션 안에서 pg.Client 동시 쿼리를 피하려고 순차 조회합니다.
      const usersList = await this.identityQuery.listUsers();
      const activeTeams = await this.teamRepo.listActive();

      const userIds = usersList.map((u) => u.id);
      const rolesByUser = await this.roleRepo.listRolesByUserIds(userIds);
      const membershipsByUser = await this.teamRepo.listMembershipsByUserIds(userIds);
      const teamMemberMap = await this.teamRepo.listMembersByTeamIds(activeTeams.map((t) => t.id));

      const activeById = new Map(usersList.map((u) => [u.id, u.isActive]));

      const members: FoundationOrgMemberView[] = usersList.map((u) => {
        const assignedRoles = rolesByUser.get(u.id) ?? [];
        const memberships = membershipsByUser.get(u.id) ?? [];
        const primary = memberships.find((m) => m.isPrimary) ?? null;
        return {
          id: u.id,
          publicId: u.publicId,
          name: u.displayName,
          displayName: u.displayName,
          email: u.email,
          title: u.title,
          status: u.isActive ? "active" : "inactive",
          isActive: u.isActive,
          roleIds: assignedRoles.map((r) => r.id),
          roles: assignedRoles.map((r) => r.slug),
          primaryTeamId: primary?.teamId ?? null,
          teamIds: memberships.map((m) => m.teamId),
        };
      });

      const flattened = TeamHierarchyPolicy.flattenWithDepth(activeTeams);
      const teams: FoundationOrgTeamView[] = flattened.map(({ team }) => ({
        id: team.id,
        publicId: team.publicId,
        slug: team.slug,
        name: team.name,
        description: team.description,
        colorHex: team.colorHex,
        icon: team.icon,
        parentId: team.parentId,
        leadUserId: team.leadUserId,
        leadUserActive: team.leadUserId ? (activeById.get(team.leadUserId) ?? false) : null,
        position: team.position,
        memberCount: (teamMemberMap.get(team.id) ?? []).length,
      }));

      return {
        teamsEnabled: activeTeams.length > 0,
        members,
        teams,
      };
    });
  }

  private async getTeamViewById(teamId: string): Promise<TeamView> {
    return this.tx.inReadTx(async () => {
      const team = await this.teamRepo.findById(teamId);
      if (!team) {
        throw new BusinessException(IdentityErrorCode.TEAM_NOT_FOUND);
      }

      let depth = 0;
      if (team.parentId !== null) {
        const activeTeams = await this.teamRepo.listActive();
        const byId = new Map(activeTeams.map((t) => [t.id, t]));
        const visited = new Set<string>([team.id]);
        let cursor: string | null = team.parentId;
        while (cursor && !visited.has(cursor)) {
          visited.add(cursor);
          const parent = byId.get(cursor);
          if (!parent) break;
          depth += 1;
          cursor = parent.parentId;
        }
      }

      const memberMap = await this.teamRepo.listMembersByTeamIds([team.id]);
      const rawMembers = memberMap.get(team.id) ?? [];
      const userIdSet = new Set<string>();
      if (team.leadUserId) userIdSet.add(team.leadUserId);
      for (const row of rawMembers) userIdSet.add(row.userId);
      const userMap = await this.identityQuery.findUserSummariesByIds(Array.from(userIdSet));
      return TeamService.buildTeamView(team, depth, rawMembers, userMap);
    });
  }

  private static buildTeamView(
    team: Team,
    depth: number,
    rawMembers: ReadonlyArray<{ userId: string; isPrimary: boolean }>,
    userMap: Map<
      string,
      {
        id: string;
        displayName: string;
        email: string;
        title?: string;
        isActive?: boolean;
        avatarMember?: string | null;
        avatarStyle?: "3d" | "2d" | "pixel";
        avatarBgColor?: string | null;
        avatarUrl?: string | null;
        avatarDominantColor?: string | null;
      }
    >,
  ): TeamView {
    const members = rawMembers
      .map((m) => {
        const u = userMap.get(m.userId);
        if (!u) return null;
        return {
          userId: u.id,
          displayName: u.displayName,
          email: u.email,
          title: u.title ?? "",
          isActive: u.isActive ?? true,
          isPrimary: m.isPrimary,
          avatarMember: u.avatarMember ?? null,
          avatarStyle: u.avatarStyle ?? "3d",
          avatarBgColor: u.avatarBgColor ?? null,
          avatarUrl: u.avatarUrl ?? null,
          avatarDominantColor: u.avatarDominantColor ?? null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort(
        (a, b) =>
          Number(b.isPrimary) - Number(a.isPrimary) || a.displayName.localeCompare(b.displayName, "ko"),
      );

    const leadSummary = team.leadUserId ? userMap.get(team.leadUserId) : undefined;
    return {
      id: team.id,
      publicId: team.publicId,
      slug: team.slug,
      name: team.name,
      description: team.description,
      colorHex: team.colorHex,
      icon: team.icon,
      parentId: team.parentId,
      leadUserId: team.leadUserId,
      leadUser: leadSummary
        ? {
            id: leadSummary.id,
            displayName: leadSummary.displayName,
            email: leadSummary.email,
            title: leadSummary.title ?? "",
            isActive: leadSummary.isActive ?? true,
            avatarMember: leadSummary.avatarMember ?? null,
            avatarStyle: leadSummary.avatarStyle ?? "3d",
            avatarBgColor: leadSummary.avatarBgColor ?? null,
            avatarUrl: leadSummary.avatarUrl ?? null,
            avatarDominantColor: leadSummary.avatarDominantColor ?? null,
          }
        : null,
      position: team.position,
      depth,
      members,
      memberIds: members.map((m) => m.userId),
      memberCount: members.length,
      createdAt: team.createdAt.toISOString(),
      updatedAt: team.updatedAt.toISOString(),
    };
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
      // 감사 로그 실패가 팀 관리 흐름을 중단시키지 않도록 보호합니다.
    }
  }
}

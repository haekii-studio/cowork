import type { Team } from "./team";

export interface TeamMembershipRow {
  readonly teamId: string;
  readonly userId: string;
  readonly isPrimary: boolean;
}

export interface TeamRepository {
  findById(id: string): Promise<Team | null>;
  findBySlug(slug: string): Promise<Team | null>;
  listActive(): Promise<Team[]>;
  listMembersByTeamIds(teamIds: ReadonlyArray<string>): Promise<Map<string, TeamMembershipRow[]>>;
  listMembershipsByUserIds(userIds: ReadonlyArray<string>): Promise<Map<string, TeamMembershipRow[]>>;
  listMembershipsByUserId(userId: string): Promise<TeamMembershipRow[]>;
  replaceMembers(teamId: string, members: ReadonlyArray<{ userId: string; isPrimary: boolean }>): Promise<void>;
  addMemberIfMissing(teamId: string, userId: string, isPrimary: boolean): Promise<void>;
  replaceUserTeams(
    userId: string,
    teamIds: ReadonlyArray<string>,
    primaryTeamId: string | null,
  ): Promise<void>;
  reparentChildren(deletedTeamId: string, nextParentId: string | null, now: Date): Promise<void>;
  save(team: Team): Promise<void>;
}

export const TEAM_REPOSITORY_TOKEN = Symbol("TEAM_REPOSITORY");

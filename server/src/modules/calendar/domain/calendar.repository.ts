import type { Calendar } from "./calendar";

export interface CalendarRepository {
  findById(id: string): Promise<Calendar | null>;
  findDefaultWorkspace(): Promise<Calendar | null>;
  findDefaultPersonal(userId: string): Promise<Calendar | null>;
  findBySourceAppSlug(appSlug: string): Promise<Calendar | null>;
  findByTeamId(teamId: string): Promise<Calendar | null>;
  listAccessible(params: {
    userId: string;
    teamIds: ReadonlyArray<string>;
    isAdmin: boolean;
  }): Promise<Calendar[]>;
  listPersonalByOwnerIds(ownerUserIds: ReadonlyArray<string>): Promise<Calendar[]>;
  ensureDefaultWorkspace(calendar: Calendar): Promise<Calendar>;
  ensureDefaultPersonal(calendar: Calendar): Promise<Calendar>;
  ensureExternal(calendar: Calendar): Promise<Calendar>;
  save(calendar: Calendar): Promise<void>;
}

export const CALENDAR_REPOSITORY_TOKEN = Symbol("CALENDAR_REPOSITORY");

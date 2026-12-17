import type { UserSummary } from "../identity.facade";
import type { PatView, ProjectView, UserView } from "./identity.views";

export interface IdentityQuery {
  listUsers(): Promise<UserView[]>;
  findUserSummariesByIds(ids: ReadonlyArray<string>): Promise<Map<string, UserSummary>>;
  listPatsByUser(userId: string): Promise<PatView[]>;
  listProjects(options?: { activeOnly?: boolean }): Promise<ProjectView[]>;
  findProjectBySlug(slug: string): Promise<ProjectView | null>;
}

export const IDENTITY_QUERY_TOKEN = Symbol("IDENTITY_QUERY");

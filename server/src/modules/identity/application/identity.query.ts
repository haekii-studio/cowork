import type { UserNotificationPrefsSnapshot, UserSummary } from "../identity.facade";
import type { PatView, ProjectView, UserView } from "./identity.views";

export interface MonthlyBillingTotals {
  readonly orgInputTokens: number;
  readonly orgOutputTokens: number;
  readonly orgTotalTokens: number;
  readonly orgEstimatedCostUsd: number;
  readonly personalInputTokens: number;
  readonly personalOutputTokens: number;
  readonly personalTotalTokens: number;
  readonly personalEstimatedCostUsd: number;
}

export interface IdentityQuery {
  listUsers(): Promise<UserView[]>;
  findUserSummariesByIds(ids: ReadonlyArray<string>): Promise<Map<string, UserSummary>>;
  findUserNotificationPrefsByIds(
    userIds: ReadonlyArray<string>,
  ): Promise<Map<string, UserNotificationPrefsSnapshot>>;
  getMonthlyTokenUsageByUserIds(
    userIds: ReadonlyArray<string>,
    monthStartUtc: Date,
  ): Promise<Map<string, MonthlyBillingTotals>>;
  listPatsByUser(userId: string): Promise<PatView[]>;
  listProjects(options?: { activeOnly?: boolean }): Promise<ProjectView[]>;
  findProjectBySlug(slug: string): Promise<ProjectView | null>;
}

export const IDENTITY_QUERY_TOKEN = Symbol("IDENTITY_QUERY");

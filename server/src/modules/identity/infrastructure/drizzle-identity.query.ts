import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { resolveEffectivePresence } from "../../../shared/security/presence-tracker";
import {
  assistantMessages,
  assistantThreads,
  chatBotRuns,
  chatMessages,
  personalAccessTokens,
  projects,
  userPreferences,
  users,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { UserPreferences } from "../domain/preferences/user-preferences";
import type {
  PatScope,
  UserNotificationPrefsSnapshot,
  UserSummary,
} from "../identity.facade";
import type { IdentityQuery, MonthlyBillingTotals } from "../application/identity.query";
import type { PatView, ProjectView, UserView } from "../application/identity.views";

@Injectable()
export class DrizzleIdentityQuery implements IdentityQuery {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async listUsers(): Promise<UserView[]> {
    const rows = await this.tx
      .current()
      .select({
        user: users,
        presenceStatus: userPreferences.presenceStatus,
        statusMessage: userPreferences.statusMessage,
        statusClearLabel: userPreferences.statusClearLabel,
      })
      .from(users)
      .leftJoin(userPreferences, eq(userPreferences.userId, users.id))
      .where(isNull(users.deletedAt))
      .orderBy(asc(users.createdAt));

    return rows.map(({ user: row, presenceStatus, statusMessage, statusClearLabel }) => ({
      id: row.id,
      publicId: row.publicId,
      email: row.email,
      displayName: row.displayName,
      title: row.title ?? "",
      phone: row.phone ?? "",
      birthDate: row.birthDate ?? "",
      note: row.note ?? "",
      avatarMember: row.avatarMember ?? null,
      avatarStyle: row.avatarStyle === "2d" ? "2d" : row.avatarStyle === "pixel" ? "pixel" : "3d",
      avatarBgColor: row.avatarBgColor ?? null,
      avatarUrl: row.avatarUrl ?? null,
      avatarDominantColor: row.avatarDominantColor ?? null,
      presenceStatus: resolveEffectivePresence(row.id, presenceStatus),
      statusMessage: statusMessage ?? "",
      statusClearLabel: statusClearLabel ?? "지우지 않음",
      role: row.role,
      isActive: row.isActive,
      monthlyTokenLimit: row.monthlyTokenLimit ?? null,
      quotaEnforceHardBlock: Boolean(row.quotaEnforceHardBlock),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async findUserSummariesByIds(ids: ReadonlyArray<string>): Promise<Map<string, UserSummary>> {
    const uniqueIds = [...new Set(ids.filter((id) => id.length > 0))];
    if (uniqueIds.length === 0) {
      return new Map();
    }
    const rows = await this.tx
      .current()
      .select({
        id: users.id,
        publicId: users.publicId,
        email: users.email,
        displayName: users.displayName,
        title: users.title,
        role: users.role,
        isActive: users.isActive,
        avatarMember: users.avatarMember,
        avatarStyle: users.avatarStyle,
        avatarBgColor: users.avatarBgColor,
        avatarUrl: users.avatarUrl,
        avatarDominantColor: users.avatarDominantColor,
        presenceStatus: userPreferences.presenceStatus,
        statusMessage: userPreferences.statusMessage,
        statusClearLabel: userPreferences.statusClearLabel,
      })
      .from(users)
      .leftJoin(userPreferences, eq(userPreferences.userId, users.id))
      .where(and(inArray(users.id, uniqueIds), isNull(users.deletedAt)));

    const map = new Map<string, UserSummary>();
    for (const row of rows) {
      map.set(row.id, {
        id: row.id,
        publicId: row.publicId,
        email: row.email,
        displayName: row.displayName,
        title: row.title ?? "",
        role: row.role,
        isActive: row.isActive,
        avatarMember: row.avatarMember ?? null,
        avatarStyle: row.avatarStyle === "2d" ? "2d" : row.avatarStyle === "pixel" ? "pixel" : "3d",
        avatarBgColor: row.avatarBgColor ?? null,
        avatarUrl: row.avatarUrl ?? null,
        avatarDominantColor: row.avatarDominantColor ?? null,
        presenceStatus: resolveEffectivePresence(row.id, row.presenceStatus),
        statusMessage: row.statusMessage ?? "",
        statusClearLabel: row.statusClearLabel ?? "지우지 않음",
      });
    }
    return map;
  }

  async findUserNotificationPrefsByIds(
    userIds: ReadonlyArray<string>,
  ): Promise<Map<string, UserNotificationPrefsSnapshot>> {
    const map = new Map<string, UserNotificationPrefsSnapshot>();
    const uniqueIds = [...new Set(userIds.filter((id) => id.length > 0))];
    if (uniqueIds.length === 0) {
      return map;
    }

    const rows = await this.tx
      .current()
      .select({
        userId: userPreferences.userId,
        timezone: userPreferences.timezone,
        notificationPrefsJson: userPreferences.notificationPrefsJson,
      })
      .from(userPreferences)
      .where(inArray(userPreferences.userId, uniqueIds));

    const byUserId = new Map(rows.map((row) => [row.userId, row]));
    for (const userId of uniqueIds) {
      const row = byUserId.get(userId);
      const defaults = UserPreferences.DEFAULT_NOTIFICATION_PREFS;
      map.set(userId, {
        timezone: row?.timezone?.trim() || UserPreferences.DEFAULT_TIMEZONE,
        notificationPrefs: {
          ...defaults,
          ...(row?.notificationPrefsJson ?? {}),
          mobilePushDelaySeconds: UserPreferences.normalizeMobilePushDelay(
            row?.notificationPrefsJson?.mobilePushDelaySeconds,
          ),
          keywords: Array.isArray(row?.notificationPrefsJson?.keywords)
            ? [...row.notificationPrefsJson.keywords]
            : [...defaults.keywords],
        },
      });
    }
    return map;
  }

  /**
   * 당월 AI 토큰 사용량을 billing_source('org' | 'personal')별로 집계합니다.
   * 순환 모듈 의존 없이 단일 DB에서 읽기 전용 조인으로 개인 비서·채팅 봇 호출량을 합산합니다.
   */
  async getMonthlyTokenUsageByUserIds(
    userIds: ReadonlyArray<string>,
    monthStartUtc: Date,
  ): Promise<Map<string, MonthlyBillingTotals>> {
    const result = new Map<string, MonthlyBillingTotals>();
    const uniqueIds = [...new Set(userIds.filter(Boolean))];
    if (uniqueIds.length === 0) return result;

    const ensure = (uid: string) => {
      let current = result.get(uid);
      if (!current) {
        current = {
          orgInputTokens: 0,
          orgOutputTokens: 0,
          orgTotalTokens: 0,
          orgEstimatedCostUsd: 0,
          personalInputTokens: 0,
          personalOutputTokens: 0,
          personalTotalTokens: 0,
          personalEstimatedCostUsd: 0,
        };
        result.set(uid, current);
      }
      return current;
    };

    for (const uid of uniqueIds) ensure(uid);

    const [assistantRows, chatRunRows] = await Promise.all([
      this.tx
        .current()
        .select({
          userId: assistantThreads.ownerUserId,
          billingSource: assistantMessages.billingSource,
          inputTokens: sql<number>`COALESCE(SUM(${assistantMessages.inputTokens}), 0)::bigint`,
          outputTokens: sql<number>`COALESCE(SUM(${assistantMessages.outputTokens}), 0)::bigint`,
          costUsd: sql<number>`COALESCE(SUM(${assistantMessages.estimatedCostUsd}), 0)::float8`,
        })
        .from(assistantMessages)
        .innerJoin(assistantThreads, eq(assistantMessages.threadId, assistantThreads.id))
        .where(
          and(
            inArray(assistantThreads.ownerUserId, uniqueIds),
            eq(assistantMessages.role, "assistant"),
            gte(assistantMessages.createdAt, monthStartUtc),
          ),
        )
        .groupBy(assistantThreads.ownerUserId, assistantMessages.billingSource),
      this.tx
        .current()
        .select({
          userId: chatMessages.senderUserId,
          billingSource: chatBotRuns.billingSource,
          inputTokens: sql<number>`COALESCE(SUM(${chatBotRuns.inputTokens}), 0)::bigint`,
          outputTokens: sql<number>`COALESCE(SUM(${chatBotRuns.outputTokens}), 0)::bigint`,
          costUsd: sql<number>`COALESCE(SUM(${chatBotRuns.estimatedCostUsd}), 0)::float8`,
        })
        .from(chatBotRuns)
        .innerJoin(chatMessages, eq(chatBotRuns.triggerMessageId, chatMessages.id))
        .where(
          and(
            inArray(chatMessages.senderUserId, uniqueIds),
            eq(chatBotRuns.status, "completed"),
            gte(chatBotRuns.startedAt, monthStartUtc),
          ),
        )
        .groupBy(chatMessages.senderUserId, chatBotRuns.billingSource),
    ]);

    const applyRow = (
      userId: string | null,
      billingSource: string,
      inputRaw: number | string,
      outputRaw: number | string,
      costRaw: number | string,
    ) => {
      if (!userId) return;
      const inp = Number(inputRaw ?? 0);
      const out = Number(outputRaw ?? 0);
      const cost = Number(costRaw ?? 0);
      const prev = ensure(userId);
      if (billingSource === "personal") {
        result.set(userId, {
          ...prev,
          personalInputTokens: prev.personalInputTokens + inp,
          personalOutputTokens: prev.personalOutputTokens + out,
          personalTotalTokens: prev.personalTotalTokens + inp + out,
          personalEstimatedCostUsd:
            Math.round((prev.personalEstimatedCostUsd + cost) * 1_000_000) / 1_000_000,
        });
      } else {
        result.set(userId, {
          ...prev,
          orgInputTokens: prev.orgInputTokens + inp,
          orgOutputTokens: prev.orgOutputTokens + out,
          orgTotalTokens: prev.orgTotalTokens + inp + out,
          orgEstimatedCostUsd:
            Math.round((prev.orgEstimatedCostUsd + cost) * 1_000_000) / 1_000_000,
        });
      }
    };

    for (const row of assistantRows) {
      applyRow(row.userId, row.billingSource, row.inputTokens, row.outputTokens, row.costUsd);
    }
    for (const row of chatRunRows) {
      applyRow(row.userId, row.billingSource, row.inputTokens, row.outputTokens, row.costUsd);
    }

    return result;
  }

  async listPatsByUser(userId: string): Promise<PatView[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.userId, userId))
      .orderBy(desc(personalAccessTokens.createdAt));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      tokenPrefix: row.tokenPrefix,
      scopes: row.scopes as PatScope[],
      allowedProjectIds: row.allowedProjectIds,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      revokedAt: row.revokedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listProjects(options?: { activeOnly?: boolean }): Promise<ProjectView[]> {
    const conditions = [isNull(projects.deletedAt)];
    if (options?.activeOnly) {
      conditions.push(eq(projects.isActive, true));
    }
    const rows = await this.tx
      .current()
      .select()
      .from(projects)
      .where(and(...conditions))
      .orderBy(asc(projects.slug));

    return rows.map(this.toProjectView);
  }

  async findProjectBySlug(slug: string): Promise<ProjectView | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(projects)
      .where(and(eq(projects.slug, slug.trim().toLowerCase()), isNull(projects.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? this.toProjectView(row) : null;
  }

  private toProjectView(row: typeof projects.$inferSelect): ProjectView {
    return {
      id: row.id,
      publicId: row.publicId,
      slug: row.slug,
      name: row.name,
      repoSlug: row.repoSlug,
      ontologyProductKey: row.ontologyProductKey,
      markerToken: row.markerToken,
      visibility: row.visibility,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}

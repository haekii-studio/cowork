import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { calendars } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { Calendar } from "../domain/calendar";
import type { CalendarRepository } from "../domain/calendar.repository";

@Injectable()
export class DrizzleCalendarRepository implements CalendarRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<Calendar | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(calendars)
      .where(and(eq(calendars.id, id), isNull(calendars.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleCalendarRepository.toDomain(row) : null;
  }

  async findDefaultWorkspace(): Promise<Calendar | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(calendars)
      .where(
        and(
          eq(calendars.scopeType, "workspace"),
          eq(calendars.isDefault, true),
          isNull(calendars.deletedAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? DrizzleCalendarRepository.toDomain(row) : null;
  }

  async findDefaultPersonal(userId: string): Promise<Calendar | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(calendars)
      .where(
        and(
          eq(calendars.scopeType, "personal"),
          eq(calendars.ownerUserId, userId),
          eq(calendars.isDefault, true),
          isNull(calendars.deletedAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? DrizzleCalendarRepository.toDomain(row) : null;
  }

  async findBySourceAppSlug(appSlug: string): Promise<Calendar | null> {
    const normalized = appSlug.trim().toLowerCase();
    const rows = await this.tx
      .current()
      .select()
      .from(calendars)
      .where(
        and(eq(calendars.sourceAppSlug, normalized), isNull(calendars.deletedAt)),
      )
      .limit(1);
    const row = rows[0];
    return row ? DrizzleCalendarRepository.toDomain(row) : null;
  }

  async findByTeamId(teamId: string): Promise<Calendar | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(calendars)
      .where(
        and(
          eq(calendars.scopeType, "team"),
          eq(calendars.teamId, teamId),
          isNull(calendars.deletedAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? DrizzleCalendarRepository.toDomain(row) : null;
  }

  async listAccessible(params: {
    userId: string;
    teamIds: ReadonlyArray<string>;
    isAdmin: boolean;
  }): Promise<Calendar[]> {
    const scopePredicates: Array<SQL | undefined> = [
      eq(calendars.scopeType, "workspace"),
      eq(calendars.scopeType, "external"),
    ];

    if (params.userId) {
      scopePredicates.push(
        and(eq(calendars.scopeType, "personal"), eq(calendars.ownerUserId, params.userId)),
      );
    }

    if (params.isAdmin) {
      scopePredicates.push(eq(calendars.scopeType, "team"));
    } else if (params.teamIds.length > 0) {
      scopePredicates.push(
        and(eq(calendars.scopeType, "team"), inArray(calendars.teamId, [...params.teamIds])),
      );
    }

    const rows = await this.tx
      .current()
      .select()
      .from(calendars)
      .where(and(isNull(calendars.deletedAt), or(...scopePredicates)))
      .orderBy(asc(calendars.createdAt));

    return rows.map((row) => DrizzleCalendarRepository.toDomain(row));
  }

  async listPersonalByOwnerIds(ownerUserIds: ReadonlyArray<string>): Promise<Calendar[]> {
    const unique = Array.from(new Set(ownerUserIds.filter(Boolean)));
    if (unique.length === 0) return [];
    const rows = await this.tx
      .current()
      .select()
      .from(calendars)
      .where(
        and(
          eq(calendars.scopeType, "personal"),
          inArray(calendars.ownerUserId, unique),
          isNull(calendars.deletedAt),
        ),
      );
    return rows.map((row) => DrizzleCalendarRepository.toDomain(row));
  }

  async ensureDefaultWorkspace(calendar: Calendar): Promise<Calendar> {
    await this.insertIgnore(calendar);
    const existing = await this.findDefaultWorkspace();
    return existing ?? calendar;
  }

  async ensureDefaultPersonal(calendar: Calendar): Promise<Calendar> {
    await this.insertIgnore(calendar);
    const existing = calendar.ownerUserId
      ? await this.findDefaultPersonal(calendar.ownerUserId)
      : null;
    return existing ?? calendar;
  }

  async ensureExternal(calendar: Calendar): Promise<Calendar> {
    await this.insertIgnore(calendar);
    const existing = calendar.sourceAppSlug
      ? await this.findBySourceAppSlug(calendar.sourceAppSlug)
      : null;
    return existing ?? calendar;
  }

  async save(calendar: Calendar): Promise<void> {
    await this.tx
      .current()
      .insert(calendars)
      .values(DrizzleCalendarRepository.toValues(calendar))
      .onConflictDoUpdate({
        target: calendars.id,
        set: {
          name: calendar.name,
          description: calendar.description,
          colorToken: calendar.colorToken,
          isReadOnly: calendar.isReadOnly,
          updatedAt: calendar.updatedAt,
          deletedAt: calendar.deletedAt,
        },
      });
  }

  private async insertIgnore(calendar: Calendar): Promise<void> {
    // 부분 유니크 인덱스 경합 시 에러 대신 기존 행을 재조회하도록 ON CONFLICT DO NOTHING을 사용한다.
    await this.tx
      .current()
      .insert(calendars)
      .values(DrizzleCalendarRepository.toValues(calendar))
      .onConflictDoNothing();
  }

  private static toValues(calendar: Calendar): typeof calendars.$inferInsert {
    return {
      id: calendar.id,
      scopeType: calendar.scopeType,
      name: calendar.name,
      description: calendar.description,
      colorToken: calendar.colorToken,
      ownerUserId: calendar.ownerUserId,
      teamId: calendar.teamId,
      sourceAppSlug: calendar.sourceAppSlug,
      isDefault: calendar.isDefault,
      isReadOnly: calendar.isReadOnly,
      createdBy: calendar.createdBy,
      createdAt: calendar.createdAt,
      updatedAt: calendar.updatedAt,
      deletedAt: calendar.deletedAt,
    };
  }

  private static toDomain(row: typeof calendars.$inferSelect): Calendar {
    return Calendar.reconstitute({
      id: row.id,
      scopeType: row.scopeType,
      name: row.name,
      description: row.description,
      colorToken: row.colorToken,
      ownerUserId: row.ownerUserId,
      teamId: row.teamId,
      sourceAppSlug: row.sourceAppSlug,
      isDefault: row.isDefault,
      isReadOnly: row.isReadOnly,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
    });
  }
}

import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { calendarLayerPrefs } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { CalendarLayerPref } from "../domain/calendar-layer-pref";
import type { CalendarLayerPrefRepository } from "../domain/calendar-layer-pref.repository";

@Injectable()
export class DrizzleCalendarLayerPrefRepository implements CalendarLayerPrefRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async listByUserId(userId: string): Promise<CalendarLayerPref[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(calendarLayerPrefs)
      .where(eq(calendarLayerPrefs.userId, userId));
    return rows.map((row) =>
      CalendarLayerPref.reconstitute({
        userId: row.userId,
        layerKey: row.layerKey,
        visible: row.visible,
        colorToken: row.colorToken,
        updatedAt: row.updatedAt,
      }),
    );
  }

  async upsertMany(prefs: ReadonlyArray<CalendarLayerPref>): Promise<void> {
    if (prefs.length === 0) return;
    for (const pref of prefs) {
      await this.tx
        .current()
        .insert(calendarLayerPrefs)
        .values({
          userId: pref.userId,
          layerKey: pref.layerKey,
          visible: pref.visible,
          colorToken: pref.colorToken,
          updatedAt: pref.updatedAt,
        })
        .onConflictDoUpdate({
          target: [calendarLayerPrefs.userId, calendarLayerPrefs.layerKey],
          set: {
            visible: pref.visible,
            colorToken: pref.colorToken,
            updatedAt: pref.updatedAt,
          },
        });
    }
  }
}

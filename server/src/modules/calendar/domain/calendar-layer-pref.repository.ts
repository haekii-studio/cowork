import type { CalendarLayerPref } from "./calendar-layer-pref";

export interface CalendarLayerPrefRepository {
  listByUserId(userId: string): Promise<CalendarLayerPref[]>;
  upsertMany(prefs: ReadonlyArray<CalendarLayerPref>): Promise<void>;
}

export const CALENDAR_LAYER_PREF_REPOSITORY_TOKEN = Symbol("CALENDAR_LAYER_PREF_REPOSITORY");

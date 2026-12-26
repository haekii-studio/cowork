import type { ComboboxOption } from "@haekii-studio/ui-react";
import type { TeamView, UserView } from "@/shared/api/types";
import { buildTeamTreeRows } from "./team-extras-adapter";

/**
 * 선택 해제(미지정·없음)를 표현하는 콤보박스 센티널 값.
 * @haekii-studio/ui-react Combobox는 빈 문자열("")을 선택 값으로 다루지 않으므로
 * 값이 선택된 상태에서만 이 항목을 맨 앞에 노출하고 선택 시 빈 문자열로 정규화합니다.
 */
export const COMBOBOX_NONE_VALUE = "__none__";

export function normalizeComboboxOptionalValue(next: string | null): string {
  return !next || next === COMBOBOX_NONE_VALUE ? "" : next;
}

export function buildTeamComboboxOptions(params: {
  teams: readonly TeamView[];
  currentValue: string;
  noneLabel: string;
  excludeTeamId?: string;
  disabledTeamIds?: ReadonlySet<string>;
}): ComboboxOption[] {
  const options: ComboboxOption[] = [];

  if (params.currentValue) {
    options.push({ value: COMBOBOX_NONE_VALUE, label: params.noneLabel });
  }

  for (const row of buildTeamTreeRows(params.teams)) {
    if (params.excludeTeamId && row.team.id === params.excludeTeamId) continue;
    const isDisabled = Boolean(params.disabledTeamIds?.has(row.team.id));
    options.push({
      value: row.team.id,
      label: isDisabled
        ? `${row.team.name} (@${row.team.slug}) · 하위`
        : `${row.team.name} (@${row.team.slug})`,
      disabled: isDisabled,
    });
  }

  return options;
}

export function buildUserComboboxOptions(params: {
  users: readonly UserView[];
  currentValue: string;
  noneLabel?: string;
}): ComboboxOption[] {
  const activeUsers = params.users
    .filter((u) => u.isActive)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "ko"));

  const nameCounts = new Map<string, number>();
  for (const user of activeUsers) {
    nameCounts.set(user.displayName, (nameCounts.get(user.displayName) ?? 0) + 1);
  }

  const options: ComboboxOption[] = [];
  if (params.currentValue) {
    options.push({ value: COMBOBOX_NONE_VALUE, label: params.noneLabel ?? "미지정" });
  }

  for (const user of activeUsers) {
    const isDuplicateName = (nameCounts.get(user.displayName) ?? 0) > 1;
    const trimmedTitle = user.title?.trim() ?? "";
    const label = isDuplicateName
      ? `${user.displayName} (${user.email})`
      : trimmedTitle
        ? `${user.displayName} · ${trimmedTitle}`
        : user.displayName;
    options.push({ value: user.id, label });
  }

  return options;
}

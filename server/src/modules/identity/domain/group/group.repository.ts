import type { Group } from "./group";

export interface GroupRepository {
  findById(id: string): Promise<Group | null>;
  findBySlug(slug: string): Promise<Group | null>;
  listActive(): Promise<Group[]>;
  listMemberIdsByGroupIds(groupIds: ReadonlyArray<string>): Promise<Map<string, string[]>>;
  listGroupIdsByUserId(userId: string): Promise<string[]>;
  listGroupSlugsByUserId(userId: string): Promise<string[]>;
  replaceMembers(groupId: string, userIds: ReadonlyArray<string>): Promise<void>;
  save(group: Group): Promise<void>;
}

export const GROUP_REPOSITORY_TOKEN = Symbol("GROUP_REPOSITORY");

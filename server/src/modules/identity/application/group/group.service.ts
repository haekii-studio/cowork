import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { Group } from "../../domain/group/group";
import { GROUP_REPOSITORY_TOKEN, type GroupRepository } from "../../domain/group/group.repository";
import { IdentityErrorCode } from "../identity.error-code";
import type { GroupView } from "../identity.views";
import type { CreateGroupRequest, UpdateGroupRequest } from "./group.requests";

@Injectable()
export class GroupService {
  constructor(
    @Inject(GROUP_REPOSITORY_TOKEN) private readonly groupRepo: GroupRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async listGroups(): Promise<GroupView[]> {
    return this.tx.inReadTx(async () => {
      const list = await this.groupRepo.listActive();
      const memberMap = await this.groupRepo.listMemberIdsByGroupIds(list.map((g) => g.id));
      return list.map((g) => this.toView(g, memberMap.get(g.id) ?? []));
    });
  }

  async createGroup(input: CreateGroupRequest): Promise<GroupView> {
    return this.tx.inWriteTx(async () => {
      const existing = await this.groupRepo.findBySlug(input.slug);
      if (existing) {
        throw new BusinessException(IdentityErrorCode.GROUP_ALREADY_EXISTS);
      }
      const group = Group.create({
        id: crypto.randomUUID(),
        slug: input.slug,
        name: input.name,
        description: input.description,
        now: this.clock.now(),
      });
      await this.groupRepo.save(group);
      return this.toView(group, []);
    });
  }

  async updateGroup(id: string, input: UpdateGroupRequest): Promise<GroupView> {
    return this.tx.inWriteTx(async () => {
      const group = await this.groupRepo.findById(id);
      if (!group) {
        throw new BusinessException(IdentityErrorCode.GROUP_NOT_FOUND);
      }
      group.update(input, this.clock.now());
      await this.groupRepo.save(group);
      const memberMap = await this.groupRepo.listMemberIdsByGroupIds([group.id]);
      return this.toView(group, memberMap.get(group.id) ?? []);
    });
  }

  async replaceMembers(id: string, userIds: ReadonlyArray<string>): Promise<GroupView> {
    return this.tx.inWriteTx(async () => {
      const group = await this.groupRepo.findById(id);
      if (!group) {
        throw new BusinessException(IdentityErrorCode.GROUP_NOT_FOUND);
      }
      await this.groupRepo.replaceMembers(group.id, userIds);
      const memberMap = await this.groupRepo.listMemberIdsByGroupIds([group.id]);
      return this.toView(group, memberMap.get(group.id) ?? []);
    });
  }

  async deleteGroup(id: string): Promise<void> {
    await this.tx.inWriteTx(async () => {
      const group = await this.groupRepo.findById(id);
      if (!group) {
        throw new BusinessException(IdentityErrorCode.GROUP_NOT_FOUND);
      }
      group.softDelete(this.clock.now());
      await this.groupRepo.save(group);
    });
  }

  listUserGroupIds(userId: string): Promise<string[]> {
    return this.tx.inReadTx(() => this.groupRepo.listGroupIdsByUserId(userId));
  }

  listUserGroupSlugs(userId: string): Promise<string[]> {
    return this.tx.inReadTx(() => this.groupRepo.listGroupSlugsByUserId(userId));
  }

  async listGroupMemberUserIds(groupIds: ReadonlyArray<string>): Promise<string[]> {
    if (groupIds.length === 0) return [];
    const map = await this.tx.inReadTx(() => this.groupRepo.listMemberIdsByGroupIds(groupIds));
    const unique = new Set<string>();
    for (const ids of map.values()) {
      for (const userId of ids) unique.add(userId);
    }
    return Array.from(unique);
  }

  private toView(group: Group, memberIds: string[]): GroupView {
    return {
      id: group.id,
      slug: group.slug,
      name: group.name,
      description: group.description,
      memberIds,
      memberCount: memberIds.length,
      createdAt: group.createdAt.toISOString(),
      updatedAt: group.updatedAt.toISOString(),
    };
  }
}

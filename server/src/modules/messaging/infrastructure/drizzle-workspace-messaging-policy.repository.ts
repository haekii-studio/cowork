import { Inject, Injectable } from "@nestjs/common";
import { and, eq, gte, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  assistantMessages,
  chatBotRuns,
  workspaceMessagingPolicy,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { WorkspaceMessagingPolicy } from "../domain/policy/workspace-messaging-policy";
import type { WorkspaceMessagingPolicyRepository } from "../domain/policy/workspace-messaging-policy.repository";

@Injectable()
export class DrizzleWorkspaceMessagingPolicyRepository
  implements WorkspaceMessagingPolicyRepository
{
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findSingleton(): Promise<WorkspaceMessagingPolicy | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(workspaceMessagingPolicy)
      .where(eq(workspaceMessagingPolicy.id, WorkspaceMessagingPolicy.SINGLETON_ID))
      .limit(1);
    const row = rows[0];
    return row ? WorkspaceMessagingPolicy.reconstitute(row) : null;
  }

  async save(policy: WorkspaceMessagingPolicy): Promise<void> {
    await this.tx
      .current()
      .insert(workspaceMessagingPolicy)
      .values({
        id: policy.id,
        defaultChannelIds: [...policy.defaultChannelIds],
        editWindowHours: policy.editWindowHours,
        maxAttachmentMb: policy.maxAttachmentMb,
        linkPreviewEnabled: policy.linkPreviewEnabled,
        approvalRoles: [...policy.approvalRoles],
        monthlyBudgetUsd: policy.monthlyBudgetUsd,
        allowModelOverride: policy.allowModelOverride,
        updatedByUserId: policy.updatedByUserId,
        updatedAt: policy.updatedAt,
      })
      .onConflictDoUpdate({
        target: workspaceMessagingPolicy.id,
        set: {
          defaultChannelIds: [...policy.defaultChannelIds],
          editWindowHours: policy.editWindowHours,
          maxAttachmentMb: policy.maxAttachmentMb,
          linkPreviewEnabled: policy.linkPreviewEnabled,
          approvalRoles: [...policy.approvalRoles],
          monthlyBudgetUsd: policy.monthlyBudgetUsd,
          allowModelOverride: policy.allowModelOverride,
          updatedByUserId: policy.updatedByUserId,
          updatedAt: policy.updatedAt,
        },
      });
  }

  /**
   * 순환 모듈 의존 없이 단일 DB에서 읽기 전용으로 당월 채팅 실행·어시스턴트 비용을 합산합니다.
   */
  async getCurrentMonthUsageUsd(monthStartUtc: Date): Promise<number> {
    const [chatRows, assistantRows] = await Promise.all([
      this.tx
        .current()
        .select({
          total: sql<number>`COALESCE(SUM(${chatBotRuns.estimatedCostUsd}), 0)::float8`,
        })
        .from(chatBotRuns)
        .where(
          and(eq(chatBotRuns.status, "completed"), gte(chatBotRuns.startedAt, monthStartUtc)),
        ),
      this.tx
        .current()
        .select({
          total: sql<number>`COALESCE(SUM(${assistantMessages.estimatedCostUsd}), 0)::float8`,
        })
        .from(assistantMessages)
        .where(
          and(
            eq(assistantMessages.role, "assistant"),
            gte(assistantMessages.createdAt, monthStartUtc),
          ),
        ),
    ]);
    const total = Number(chatRows[0]?.total ?? 0) + Number(assistantRows[0]?.total ?? 0);
    return Math.round(total * 100) / 100;
  }
}

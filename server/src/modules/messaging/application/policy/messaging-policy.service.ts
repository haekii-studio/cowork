import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import type { AuthPrincipal } from "../../../identity";
import { WorkspaceMessagingPolicy } from "../../domain/policy/workspace-messaging-policy";
import {
  WORKSPACE_MESSAGING_POLICY_REPOSITORY,
  type WorkspaceMessagingPolicyRepository,
} from "../../domain/policy/workspace-messaging-policy.repository";
import type { AdminMessagingPolicyView } from "../messaging.views";
import type { UpdateMessagingPolicyRequest } from "./messaging-policy.requests";

@Injectable()
export class MessagingPolicyService {
  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(WORKSPACE_MESSAGING_POLICY_REPOSITORY)
    private readonly repo: WorkspaceMessagingPolicyRepository,
  ) {}

  async getPolicy(): Promise<AdminMessagingPolicyView> {
    const now = this.clock.now();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [existing, currentMonthUsageUsd] = await this.tx.inReadTx(() =>
      Promise.all([this.repo.findSingleton(), this.repo.getCurrentMonthUsageUsd(monthStart)]),
    );
    const policy = existing ?? WorkspaceMessagingPolicy.createDefault(now);
    return MessagingPolicyService.toView(policy, currentMonthUsageUsd);
  }

  async updatePolicy(
    principal: AuthPrincipal,
    body: UpdateMessagingPolicyRequest,
  ): Promise<AdminMessagingPolicyView> {
    const now = this.clock.now();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const saved = await this.tx.inWriteTx(async () => {
      const current =
        (await this.repo.findSingleton()) ?? WorkspaceMessagingPolicy.createDefault(now);
      current.update(body, principal.userId, now);
      await this.repo.save(current);
      return current;
    });
    const currentMonthUsageUsd = await this.tx.inReadTx(() =>
      this.repo.getCurrentMonthUsageUsd(monthStart),
    );
    return MessagingPolicyService.toView(saved, currentMonthUsageUsd);
  }

  private static toView(
    policy: WorkspaceMessagingPolicy,
    currentMonthUsageUsd: number,
  ): AdminMessagingPolicyView {
    return {
      defaultChannelIds: [...policy.defaultChannelIds],
      editWindowHours: policy.editWindowHours,
      maxAttachmentMb: policy.maxAttachmentMb,
      linkPreviewEnabled: policy.linkPreviewEnabled,
      approvalRoles: [...policy.approvalRoles],
      monthlyBudgetUsd: policy.monthlyBudgetUsd,
      currentMonthUsageUsd,
      allowModelOverride: policy.allowModelOverride,
      updatedAt: policy.updatedAt.toISOString(),
    };
  }
}

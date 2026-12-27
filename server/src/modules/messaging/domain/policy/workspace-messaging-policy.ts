import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class WorkspaceMessagingPolicy {
  static readonly SINGLETON_ID = 1;
  static readonly DEFAULT_APPROVAL_ROLES: ReadonlyArray<string> = ["소유자", "관리자"];

  readonly id!: number;
  readonly defaultChannelIds!: ReadonlyArray<string>;
  readonly editWindowHours!: number;
  readonly maxAttachmentMb!: number;
  readonly linkPreviewEnabled!: boolean;
  readonly approvalRoles!: ReadonlyArray<string>;
  readonly monthlyBudgetUsd!: number;
  readonly allowModelOverride!: boolean;
  readonly updatedByUserId!: string | null;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<WorkspaceMessagingPolicy>) {
    Object.assign(this, data);
  }

  static createDefault(now: Date): WorkspaceMessagingPolicy {
    return new WorkspaceMessagingPolicy({
      id: WorkspaceMessagingPolicy.SINGLETON_ID,
      defaultChannelIds: [],
      editWindowHours: 24,
      maxAttachmentMb: 25,
      linkPreviewEnabled: true,
      approvalRoles: [...WorkspaceMessagingPolicy.DEFAULT_APPROVAL_ROLES],
      monthlyBudgetUsd: 250,
      allowModelOverride: true,
      updatedByUserId: null,
      updatedAt: now,
    });
  }

  static reconstitute(row: EntityData<WorkspaceMessagingPolicy>): WorkspaceMessagingPolicy {
    return new WorkspaceMessagingPolicy({
      ...row,
      defaultChannelIds: Array.isArray(row.defaultChannelIds) ? [...row.defaultChannelIds] : [],
      approvalRoles: Array.isArray(row.approvalRoles)
        ? [...row.approvalRoles]
        : [...WorkspaceMessagingPolicy.DEFAULT_APPROVAL_ROLES],
    });
  }

  update(patch: MessagingPolicyPatch, actorUserId: string, now: Date): void {
    const monthlyBudgetUsd =
      patch.monthlyBudgetUsd !== undefined
        ? Math.round(patch.monthlyBudgetUsd)
        : this.monthlyBudgetUsd;
    if (monthlyBudgetUsd < 10 || monthlyBudgetUsd > 10_000) {
      throw new DomainRuleViolation("월간 토큰 예산은 $10~$10,000 사이여야 합니다.");
    }

    const maxAttachmentMb =
      patch.maxAttachmentMb !== undefined ? Math.round(patch.maxAttachmentMb) : this.maxAttachmentMb;
    if (maxAttachmentMb < 1 || maxAttachmentMb > 500) {
      throw new DomainRuleViolation("첨부 파일 최대 용량은 1~500 MB 사이여야 합니다.");
    }

    const editWindowHours =
      patch.editWindowHours !== undefined
        ? Math.max(0, Math.round(patch.editWindowHours))
        : this.editWindowHours;

    this.assign({
      defaultChannelIds:
        patch.defaultChannelIds !== undefined
          ? Array.from(new Set(patch.defaultChannelIds.filter(Boolean)))
          : this.defaultChannelIds,
      editWindowHours,
      maxAttachmentMb,
      linkPreviewEnabled:
        patch.linkPreviewEnabled !== undefined
          ? patch.linkPreviewEnabled
          : this.linkPreviewEnabled,
      approvalRoles:
        patch.approvalRoles !== undefined
          ? Array.from(new Set(patch.approvalRoles.map((r) => r.trim()).filter(Boolean)))
          : this.approvalRoles,
      monthlyBudgetUsd,
      allowModelOverride:
        patch.allowModelOverride !== undefined
          ? patch.allowModelOverride
          : this.allowModelOverride,
      updatedByUserId: actorUserId,
      updatedAt: now,
    });
  }

  /** 수정 가능 시간(0이면 무제한)이 지났는지 판정합니다. */
  isEditWindowExpired(createdAt: Date, now: Date): boolean {
    if (this.editWindowHours <= 0) return false;
    return now.getTime() - createdAt.getTime() > this.editWindowHours * 60 * 60 * 1000;
  }

  private assign(patch: Partial<EntityData<WorkspaceMessagingPolicy>>): void {
    Object.assign(this, patch);
  }
}

export interface MessagingPolicyPatch {
  defaultChannelIds?: ReadonlyArray<string>;
  editWindowHours?: number;
  maxAttachmentMb?: number;
  linkPreviewEnabled?: boolean;
  approvalRoles?: ReadonlyArray<string>;
  monthlyBudgetUsd?: number;
  allowModelOverride?: boolean;
}

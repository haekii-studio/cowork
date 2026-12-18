import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import {
  evaluateDriftStatus,
  type ContextBindingMode,
  type ContextDriftStatus,
} from "./context-delivery.policy";

/**
 * 특정 프로젝트가 채택한 카탈로그 규칙·스킬의 버전 및 드리프트 추적 상태입니다.
 */
export class ProjectContextBinding {
  readonly id!: string;
  readonly projectId!: string;
  readonly catalogItemId!: string;
  readonly targetPath!: string;
  readonly lockedVersion!: string;
  readonly baseHash!: string;
  readonly lastObservedHash!: string | null;
  readonly mode!: ContextBindingMode;
  readonly frozenReason!: string | null;
  readonly driftStatus!: ContextDriftStatus;
  readonly lastSyncedAt!: Date;
  readonly lastCheckedAt!: Date | null;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<ProjectContextBinding>) {
    Object.assign(this, data);
  }

  static createSynced(params: {
    id: string;
    projectId: string;
    catalogItemId: string;
    targetPath: string;
    version: string;
    baseHash: string;
    now: Date;
  }): ProjectContextBinding {
    return new ProjectContextBinding({
      id: params.id,
      projectId: params.projectId,
      catalogItemId: params.catalogItemId,
      targetPath: params.targetPath.trim(),
      lockedVersion: params.version.trim(),
      baseHash: params.baseHash,
      lastObservedHash: params.baseHash,
      mode: "tracked",
      frozenReason: null,
      driftStatus: "up_to_date",
      lastSyncedAt: params.now,
      lastCheckedAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(row: EntityData<ProjectContextBinding>): ProjectContextBinding {
    return new ProjectContextBinding(row);
  }

  markSynced(params: {
    targetPath: string;
    version: string;
    baseHash: string;
    now: Date;
  }): void {
    this.assign({
      targetPath: params.targetPath.trim(),
      lockedVersion: params.version.trim(),
      baseHash: params.baseHash,
      lastObservedHash: params.baseHash,
      mode: "tracked",
      frozenReason: null,
      driftStatus: "up_to_date",
      lastSyncedAt: params.now,
      lastCheckedAt: params.now,
      updatedAt: params.now,
    });
  }

  recordCheck(params: {
    lockedVersion: string;
    latestVersion: string;
    baseHash: string;
    observedHash: string | null;
    mode?: ContextBindingMode;
    now: Date;
  }): ContextDriftStatus {
    const nextMode = params.mode ?? this.mode;
    const status = evaluateDriftStatus({
      mode: nextMode,
      lockedVersion: params.lockedVersion,
      latestVersion: params.latestVersion,
      baseHash: params.baseHash,
      observedHash: params.observedHash,
    });
    this.assign({
      lockedVersion: params.lockedVersion,
      baseHash: params.baseHash,
      lastObservedHash: params.observedHash,
      mode: nextMode,
      driftStatus: status,
      lastCheckedAt: params.now,
      updatedAt: params.now,
    });
    return status;
  }

  freeze(reason: string, now: Date): void {
    const trimmed = reason.trim();
    if (trimmed.length < 2 || trimmed.length > 300) {
      throw new DomainRuleViolation("프리징 사유는 2자 이상 300자 이하로 입력해야 합니다.", [
        { field: "reason", message: "프리징 사유를 2자 이상 입력하세요." },
      ]);
    }
    this.assign({
      mode: "frozen",
      frozenReason: trimmed,
      driftStatus: "frozen",
      updatedAt: now,
    });
  }

  unfreeze(latestVersion: string, now: Date): void {
    const status = evaluateDriftStatus({
      mode: "tracked",
      lockedVersion: this.lockedVersion,
      latestVersion,
      baseHash: this.baseHash,
      observedHash: this.lastObservedHash,
    });
    this.assign({
      mode: "tracked",
      frozenReason: null,
      driftStatus: status,
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<ProjectContextBinding>>): void {
    Object.assign(this, patch);
  }
}

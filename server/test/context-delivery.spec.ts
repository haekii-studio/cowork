import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resetEnvCacheForTest } from "../src/shared/config/env";
import type { Clock } from "../src/shared/domain/clock";
import type { DbExecutor } from "../src/shared/persistence/database.tokens";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { toOpenApiSchema } from "../src/shared/web/zod-validation";
import type { IdentityFacade } from "../src/modules/identity";
import { CatalogErrorCode } from "../src/modules/catalog/application/catalog.error-code";
import { ContextDeliveryController } from "../src/modules/catalog/application/delivery/context-delivery.controller";
import type {
  CatalogProposalDetailView,
  CatalogProposalSummaryView,
  CatalogRevisionView,
  ContextDeliveryQuery,
  DeliverableCatalogCandidate,
  ProjectContextBindingView,
} from "../src/modules/catalog/application/delivery/context-delivery.query";
import { RollbackCatalogRevisionRequest } from "../src/modules/catalog/application/delivery/context-delivery.requests";
import { ContextDeliveryService } from "../src/modules/catalog/application/delivery/context-delivery.service";
import { CatalogItemController } from "../src/modules/catalog/application/item/catalog-item.controller";
import { catalogItemTypeSchema } from "../src/modules/catalog/application/item/catalog-item.requests";
import { CatalogItemService } from "../src/modules/catalog/application/item/catalog-item.service";
import type { CatalogProposalStatus } from "../src/modules/catalog/catalog.facade";
import type { CatalogItemRevision } from "../src/modules/catalog/domain/delivery/catalog-item-revision";
import type { CatalogProposal } from "../src/modules/catalog/domain/delivery/catalog-proposal";
import {
  buildContextSymlinkGuide,
  computeAggregateContentHash,
  evaluateDriftStatus,
  isRuntimeCompatibleWith,
  normalizeAndValidateRelPath,
  normalizeCatalogCanonicalKey,
  pickRollbackVersion,
  renderAgentsManagedBlock,
  resolveDefaultTargetPath,
  type ContextRevisionFile,
} from "../src/modules/catalog/domain/delivery/context-delivery.policy";
import { PluginMcpServer } from "../src/modules/catalog/domain/item/plugin-mcp-server";
import type { PluginPackageRepository } from "../src/modules/catalog/domain/item/plugin-package.repository";
import { PluginSkill, type PluginSkillFile } from "../src/modules/catalog/domain/item/plugin-skill";
import type { ContextDeliveryRepository } from "../src/modules/catalog/domain/delivery/context-delivery.repository";
import type { ProjectContextBinding } from "../src/modules/catalog/domain/delivery/project-context-binding";
import { CatalogItem } from "../src/modules/catalog/domain/item/catalog-item";
import type {
  CatalogItemRepository,
  EntityRefInput,
  SkillFileInput,
} from "../src/modules/catalog/domain/item/catalog-item.repository";
import type {
  ArtifactBlobStoragePort,
  StoredArtifactBlob,
} from "../src/modules/catalog/domain/storage/artifact-blob-storage.port";
import { LocalCasBlobStorage } from "../src/modules/catalog/infrastructure/local-cas-blob.storage";

class InMemoryArtifactBlobStorage implements ArtifactBlobStoragePort {
  blobs = new Map<string, Buffer>();

  async putBlob(buffer: Buffer): Promise<StoredArtifactBlob> {
    const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
    if (!this.blobs.has(sha256)) {
      this.blobs.set(sha256, Buffer.from(buffer));
    }
    return { sha256, sizeBytes: buffer.length };
  }

  async getBlob(sha256: string): Promise<Buffer | null> {
    return this.blobs.get(sha256) ?? null;
  }

  async hasBlob(sha256: string): Promise<boolean> {
    return this.blobs.has(sha256);
  }
}

class FixedClock implements Clock {
  constructor(private current: Date) {}
  now(): Date {
    return this.current;
  }
  advanceTo(next: Date): void {
    this.current = next;
  }
}

class FakeTxManager implements TxManager {
  async inWriteTx<T>(fn: () => Promise<T>): Promise<T> {
    return fn();
  }
  async inReadTx<T>(fn: () => Promise<T>): Promise<T> {
    return fn();
  }
  current(): DbExecutor {
    throw new Error("Unused in unit test");
  }
}

class InMemoryCatalogItemRepository implements CatalogItemRepository {
  items = new Map<string, CatalogItem>();
  files = new Map<string, ContextRevisionFile[]>();
  bundles = new Map<string, string[]>();

  async findById(id: string): Promise<CatalogItem | null> {
    return this.items.get(id) ?? null;
  }
  async findByCanonicalKey(canonicalKey: string): Promise<CatalogItem | null> {
    for (const item of this.items.values()) {
      if (item.canonicalKey === canonicalKey && !item.deletedAt) return item;
    }
    return null;
  }
  async findIdMapByCanonicalKeys(
    canonicalKeys: readonly string[],
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    for (const k of canonicalKeys) {
      const found = await this.findByCanonicalKey(k);
      if (found) map.set(k, found.id);
    }
    return map;
  }
  async findByCanonicalKeys(canonicalKeys: readonly string[]): Promise<Map<string, CatalogItem>> {
    const map = new Map<string, CatalogItem>();
    for (const k of canonicalKeys) {
      const found = await this.findByCanonicalKey(k);
      if (found) map.set(k, found);
    }
    return map;
  }
  async listAllActive(): Promise<CatalogItem[]> {
    return [...this.items.values()].filter((i) => !i.deletedAt);
  }
  async listActiveBySlug(slug: string): Promise<CatalogItem[]> {
    const normalized = slug.trim().toLowerCase();
    return [...this.items.values()].filter((i) => i.slug === normalized && !i.deletedAt);
  }
  async listBySourceRepoId(sourceRepoId: string): Promise<CatalogItem[]> {
    return [...this.items.values()].filter(
      (item) => item.sourceRepoId === sourceRepoId && !item.deletedAt,
    );
  }
  async save(item: CatalogItem): Promise<void> {
    this.items.set(item.id, item);
  }
  async replaceSkillFiles(
    catalogItemId: string,
    files: readonly SkillFileInput[],
    _now: Date,
  ): Promise<void> {
    this.files.set(
      catalogItemId,
      files.map((f) => ({
        relPath: f.relPath,
        contentHash: f.contentHash,
        blobSha256: f.blobSha256 ?? undefined,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        isBinary: f.isBinary,
        executable: f.executable,
        content: f.blobSha256 ? undefined : f.content,
      })),
    );
  }
  async upsertSkillFile(
    catalogItemId: string,
    file: SkillFileInput,
    _now: Date,
  ): Promise<void> {
    const existing = [...(this.files.get(catalogItemId) ?? [])];
    const mapped = {
      relPath: file.relPath,
      contentHash: file.contentHash,
      blobSha256: file.blobSha256 ?? undefined,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      isBinary: file.isBinary,
      executable: file.executable,
      content: file.blobSha256 ? undefined : file.content,
    };
    const idx = existing.findIndex((f) => f.relPath === file.relPath);
    if (idx >= 0) existing[idx] = mapped;
    else existing.push(mapped);
    this.files.set(catalogItemId, existing);
  }
  async deleteSkillFile(catalogItemId: string, relPath: string): Promise<boolean> {
    const existing = this.files.get(catalogItemId) ?? [];
    const next = existing.filter((f) => f.relPath !== relPath);
    this.files.set(catalogItemId, next);
    return next.length !== existing.length;
  }
  async replaceEntityRefs(
    _catalogItemId: string,
    _refs: readonly EntityRefInput[],
    _now: Date,
  ): Promise<void> {
    // 테스트 범위 외
  }
  async replaceBundleMembers(bundleItemId: string, memberItemIds: readonly string[]): Promise<void> {
    this.bundles.set(bundleItemId, [...memberItemIds]);
  }
}

class InMemoryContextDeliveryStore implements ContextDeliveryRepository, ContextDeliveryQuery {
  revisions: CatalogItemRevision[] = [];
  bindings = new Map<string, ProjectContextBinding>();
  proposals = new Map<string, CatalogProposal>();

  constructor(private readonly itemRepo: InMemoryCatalogItemRepository) {}

  async saveRevision(revision: CatalogItemRevision): Promise<void> {
    const idx = this.revisions.findIndex(
      (r) => r.catalogItemId === revision.catalogItemId && r.version === revision.version,
    );
    if (idx >= 0) {
      this.revisions[idx] = revision;
    } else {
      this.revisions.push(revision);
    }
  }

  async findRevision(catalogItemId: string, version: string): Promise<CatalogItemRevision | null> {
    return (
      this.revisions.find((r) => r.catalogItemId === catalogItemId && r.version === version) ??
      null
    );
  }

  private orderedRevisions(catalogItemId: string): CatalogItemRevision[] {
    return this.revisions
      .filter((r) => r.catalogItemId === catalogItemId)
      .sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
      );
  }

  async findRevisionByNo(
    catalogItemId: string,
    revisionNo: number,
  ): Promise<CatalogItemRevision | null> {
    if (!Number.isInteger(revisionNo) || revisionNo < 1) return null;
    return this.orderedRevisions(catalogItemId)[revisionNo - 1] ?? null;
  }

  async findRevisionNoByVersion(
    catalogItemId: string,
    version: string,
  ): Promise<number | null> {
    const idx = this.orderedRevisions(catalogItemId).findIndex((r) => r.version === version);
    return idx >= 0 ? idx + 1 : null;
  }

  async listRevisionVersions(catalogItemId: string): Promise<string[]> {
    return this.orderedRevisions(catalogItemId).map((r) => r.version);
  }

  async findBinding(
    projectId: string,
    catalogItemId: string,
  ): Promise<ProjectContextBinding | null> {
    return this.bindings.get(`${projectId}:${catalogItemId}`) ?? null;
  }

  async saveBinding(binding: ProjectContextBinding): Promise<void> {
    this.bindings.set(`${binding.projectId}:${binding.catalogItemId}`, binding);
  }

  async markTrackedBindingsOutdated(
    catalogItemId: string,
    latestVersion: string,
    now: Date,
  ): Promise<void> {
    for (const b of this.bindings.values()) {
      if (b.catalogItemId === catalogItemId && b.mode === "tracked" && b.lockedVersion !== latestVersion) {
        b.recordCheck({
          lockedVersion: b.lockedVersion,
          latestVersion,
          baseHash: b.baseHash,
          observedHash: b.lastObservedHash,
          now,
        });
      }
    }
  }

  async saveProposal(proposal: CatalogProposal): Promise<void> {
    this.proposals.set(proposal.id, proposal);
  }

  async findProposalById(id: string): Promise<CatalogProposal | null> {
    return this.proposals.get(id) ?? null;
  }

  async listRevisions(catalogItemId: string): Promise<CatalogRevisionView[]> {
    const ordered = this.orderedRevisions(catalogItemId);
    return ordered
      .map((r, idx) => ({
        id: r.id,
        catalogItemId: r.catalogItemId,
        revisionNo: idx + 1,
        version: r.version,
        contentHash: r.contentHash,
        contentBody: r.contentBody,
        files: [...r.filesJson],
        changelog: r.changelog,
        createdBy: r.createdBy,
        createdAt: r.createdAt.toISOString(),
      }))
      .reverse();
  }

  async findLatestRevision(catalogItemId: string): Promise<CatalogRevisionView | null> {
    const all = await this.listRevisions(catalogItemId);
    return all[0] ?? null;
  }

  async listProjectBindings(projectId: string): Promise<ProjectContextBindingView[]> {
    const out: ProjectContextBindingView[] = [];
    for (const b of this.bindings.values()) {
      if (b.projectId !== projectId) continue;
      const item = this.itemRepo.items.get(b.catalogItemId);
      if (!item) continue;
      out.push({
        id: b.id,
        projectId: b.projectId,
        catalogItemId: b.catalogItemId,
        canonicalKey: item.canonicalKey,
        itemType: item.itemType,
        slug: item.slug,
        title: item.title,
        targetPath: b.targetPath,
        lockedVersion: b.lockedVersion,
        latestVersion: item.version,
        baseHash: b.baseHash,
        lastObservedHash: b.lastObservedHash,
        mode: b.mode,
        frozenReason: b.frozenReason,
        driftStatus: evaluateDriftStatus({
          mode: b.mode,
          lockedVersion: b.lockedVersion,
          latestVersion: item.version,
          baseHash: b.baseHash,
          observedHash: b.lastObservedHash,
        }),
        lastSyncedAt: b.lastSyncedAt.toISOString(),
        lastCheckedAt: b.lastCheckedAt ? b.lastCheckedAt.toISOString() : null,
        updatedAt: b.updatedAt.toISOString(),
      });
    }
    return out;
  }

  async listProposals(status?: CatalogProposalStatus): Promise<CatalogProposalSummaryView[]> {
    const out: CatalogProposalSummaryView[] = [];
    for (const p of this.proposals.values()) {
      if (status && p.status !== status) continue;
      const item = this.itemRepo.items.get(p.targetItemId);
      if (!item) continue;
      out.push({
        id: p.id,
        targetItemId: p.targetItemId,
        canonicalKey: item.canonicalKey,
        itemType: item.itemType,
        slug: item.slug,
        itemTitle: item.title,
        currentVersion: item.version,
        sourceProjectId: p.sourceProjectId,
        sourceProjectSlug: p.sourceProjectId ? "proj-a" : null,
        sourceProjectName: p.sourceProjectId ? "Project A" : null,
        baseVersion: p.baseVersion,
        summary: p.summary,
        status: p.status,
        publishedVersion: p.publishedVersion,
        reviewNote: p.reviewNote,
        proposedBy: p.proposedBy,
        reviewedBy: p.reviewedBy,
        reviewedAt: p.reviewedAt ? p.reviewedAt.toISOString() : null,
        createdAt: p.createdAt.toISOString(),
      });
    }
    return out;
  }

  async getProposalDetail(proposalId: string): Promise<CatalogProposalDetailView | null> {
    const p = this.proposals.get(proposalId);
    if (!p) return null;
    const item = this.itemRepo.items.get(p.targetItemId);
    if (!item) return null;
    return {
      id: p.id,
      targetItemId: p.targetItemId,
      canonicalKey: item.canonicalKey,
      itemType: item.itemType,
      slug: item.slug,
      itemTitle: item.title,
      currentVersion: item.version,
      sourceProjectId: p.sourceProjectId,
      sourceProjectSlug: p.sourceProjectId ? "proj-a" : null,
      sourceProjectName: p.sourceProjectId ? "Project A" : null,
      baseVersion: p.baseVersion,
      summary: p.summary,
      status: p.status,
      publishedVersion: p.publishedVersion,
      reviewNote: p.reviewNote,
      proposedBy: p.proposedBy,
      reviewedBy: p.reviewedBy,
      reviewedAt: p.reviewedAt ? p.reviewedAt.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
      currentContentBody: item.contentBody,
      currentFiles: this.itemRepo.files.get(item.id) ?? [],
      proposedContentBody: p.proposedContentBody,
      proposedFiles: [...p.proposedFilesJson],
    };
  }

  async listDeliverableCandidates(): Promise<DeliverableCatalogCandidate[]> {
    return [...this.itemRepo.items.values()]
      .filter(
        (i) =>
          !i.deletedAt &&
          i.status === "verified" &&
          i.itemType !== "mcp" &&
          isRuntimeCompatibleWith(i.runtime, "workspace"),
      )
      .map((i) => ({
        id: i.id,
        itemType: i.itemType,
        runtime: i.runtime,
        slug: i.slug,
        canonicalKey: i.canonicalKey,
        title: i.title,
        description: i.description,
        version: i.version,
        tier: i.tier,
        tags: [...i.tags],
        activation: { ...i.activation },
      }));
  }

  async listSkillFilesByItemId(catalogItemId: string): Promise<ContextRevisionFile[]> {
    return this.itemRepo.files.get(catalogItemId) ?? [];
  }

  async listBundleMemberKeys(bundleItemId: string): Promise<string[]> {
    const memberIds = this.itemRepo.bundles.get(bundleItemId) ?? [];
    return memberIds
      .map((id) => this.itemRepo.items.get(id)?.canonicalKey)
      .filter((k): k is string => Boolean(k));
  }
}

describe("관리형 컨텍스트·스킬 배포 (context-delivery)", () => {
  it("표준 배치 경로, 해시, 4상태 판정, AGENTS.md 관리 블록을 정확히 생성한다", () => {
    expect(resolveDefaultTargetPath("guide", "backend-nestjs")).toBe(
      ".agents/skills/backend-nestjs",
    );
    expect(resolveDefaultTargetPath("skill", "haekii-ui")).toBe(".agents/skills/haekii-ui");

    const symlinkGuide = buildContextSymlinkGuide();
    expect(symlinkGuide.canonicalSourceDir).toBe(".agents/skills");
    expect(symlinkGuide.agentSkillDirs).toEqual([
      ".claude/skills",
      ".cursor/skills",
      ".codex/skills",
      ".grok/skills",
    ]);
    expect(symlinkGuide.gitignoreEntries).toContain(".mcp.json");
    expect(symlinkGuide.gitignoreEntries).toContain(".grok/skills/");

    const h1 = computeAggregateContentHash("# Guide\nline 1", []);
    const h2 = computeAggregateContentHash("# Guide\r\nline 1", []);
    expect(h1).toBe(h2);

    expect(
      evaluateDriftStatus({
        mode: "tracked",
        lockedVersion: "1.0.0",
        latestVersion: "1.1.0",
        baseHash: h1,
        observedHash: h1,
      }),
    ).toBe("outdated");

    expect(
      evaluateDriftStatus({
        mode: "tracked",
        lockedVersion: "1.0.0",
        latestVersion: "1.0.0",
        baseHash: h1,
        observedHash: "sha256:changed",
      }),
    ).toBe("drifted");

    expect(
      evaluateDriftStatus({
        mode: "frozen",
        lockedVersion: "1.0.0",
        latestVersion: "2.0.0",
        baseHash: h1,
        observedHash: "sha256:changed",
      }),
    ).toBe("frozen");

    const block = renderAgentsManagedBlock([
      {
        itemType: "guide",
        deliveryHint: "agents_routed",
        canonicalKey: "guide.backend-nestjs",
        title: "NestJS 백엔드 기준",
        description: "CQRS 및 경계 규칙",
        targetPath: ".agents/skills/backend-nestjs",
        version: "1.0.0",
      },
      {
        itemType: "skill",
        deliveryHint: "skill",
        canonicalKey: "skill.vibe",
        title: "제품 제작 오케스트레이터 (Vibe)",
        description: "온디맨드 플레이북",
        targetPath: ".agents/skills/vibe",
        version: "0.2.1",
      },
    ]);
    expect(block).toContain("<!-- managed:context:start -->");
    expect(block).toContain(".agents/skills/backend-nestjs/SKILL.md");
    expect(block).not.toContain(".agents/skills/vibe");
    expect(block).toContain("<!-- managed:context:end -->");

    expect(
      renderAgentsManagedBlock([
        {
          itemType: "skill",
          canonicalKey: "skill.vibe",
          title: "Vibe",
          description: "스킬 전용",
          targetPath: ".agents/skills/vibe",
          version: "0.2.1",
        },
      ]),
    ).toBe("");
  });

  it("온보딩 추천 → 배포 → 검진(drifted) → 프리징 → 역기여 승인 및 타 프로젝트 outdated 전파가 동작한다", async () => {
    const clock = new FixedClock(new Date("2026-12-18T00:00:00.000Z"));
    const tx = new FakeTxManager();
    const itemRepo = new InMemoryCatalogItemRepository();
    const store = new InMemoryContextDeliveryStore(itemRepo);
    const blobStorage = new InMemoryArtifactBlobStorage();
    const service = new ContextDeliveryService(tx, clock, store, store, itemRepo, blobStorage);

    const guide = CatalogItem.create({
      id: "item-guide-1",
      itemType: "guide",
      slug: "backend-nestjs",
      title: "NestJS 백엔드 기준",
      description: "NestJS + Drizzle 경량 CQRS 규칙",
      visibility: "org_private",
      origin: "local",
      feedSourceId: null,
      audience: "dev",
      autonomy: null,
      tier: "core",
      status: "verified",
      version: "1.0.0",
      iconUrl: null,
      homepageUrl: null,
      screenshots: [],
      activation: {},
      tags: ["nestjs", "backend", "drizzle"],
      spec: {},
      contentBody: "# NestJS 규칙 v1",
      actorId: "admin-1",
      now: clock.now(),
    });
    await itemRepo.save(guide);

    const principal = {
      userId: "user-1",
      email: "builder@example.com",
      displayName: "Builder",
      role: "owner" as const,
      authType: "session" as const,
      scopes: [] as const,
      allowedProjectIds: null,
    };

    // 1. 온보딩 추천
    const rec = await service.recommendContext({ stacks: ["nestjs", "typescript"] });
    expect(rec.recommendations[0]?.canonicalKey).toBe("guide.backend-nestjs");

    // 2. 프로젝트 A와 B가 v1.0.0을 채택
    const pulledA = await service.pullContext({
      projectId: "proj-a",
      projectSlug: "project-a",
      canonicalKeys: ["guide.backend-nestjs"],
      principal,
    });
    expect(pulledA.lockFilePath).toBe(".agents/context.lock.json");
    expect(pulledA.items[0]?.files[0]?.path).toBe(".agents/skills/backend-nestjs/SKILL.md");
    expect(pulledA.migrationWarnings?.length).toBeGreaterThan(0);
    expect(pulledA.symlinkGuide?.agentSkillDirs).toContain(".grok/skills");

    await service.pullContext({
      projectId: "proj-b",
      projectSlug: "project-b",
      canonicalKeys: ["guide.backend-nestjs"],
      principal,
    });

    const baseHash = pulledA.items[0]!.baseHash;

    // 3. 프로젝트 A에서 로컬 수정 발생(drifted)
    const driftA = await service.checkDrift({
      projectId: "proj-a",
      items: [
        {
          canonicalKey: "guide.backend-nestjs",
          version: "1.0.0",
          baseHash,
          observedHash: "sha256:local-modified",
        },
      ],
    });
    expect(driftA.summary.drifted).toBe(1);

    // 4. 프로젝트 A에서 개선안을 역기여(Upstream) 제출
    const createdProposal = await service.createProposal(
      {
        canonicalKey: "guide.backend-nestjs",
        sourceProjectId: "proj-a",
        baseVersion: "1.0.0",
        proposedContentBody: "# NestJS 규칙 v1.1\n- 주석 작성 기준 추가",
        summary: "계층별 한국어 주석 작성 기준 추가",
      },
      principal.userId,
    );
    expect(createdProposal.status).toBe("pending");

    // 5. 운영자가 승인 → v1.1.0 발행 + 프로젝트 B는 outdated 상태로 전파
    clock.advanceTo(new Date("2026-12-18T01:00:00.000Z"));
    const approved = await service.approveProposal(
      createdProposal.id,
      { newVersion: "1.1.0", reviewNote: "전사 표준 채택" },
      "admin-1",
    );
    expect(approved.status).toBe("approved");
    expect(approved.publishedVersion).toBe("1.1.0");

    const bindingsB = await service.listProjectBindings("proj-b");
    expect(bindingsB[0]?.driftStatus).toBe("outdated");
    expect(bindingsB[0]?.latestVersion).toBe("1.1.0");

    // 6. 프로젝트 B가 프리징하면 frozen 상태로 고정
    const frozenB = await service.freezeContext({
      projectId: "proj-b",
      canonicalKey: "guide.backend-nestjs",
      reason: "레거시 스키마 유지",
    });
    expect(frozenB.mode).toBe("frozen");
    expect(frozenB.driftStatus).toBe("frozen");
  });

  it("실행 환경(runtime) 분리와 다중 폴더·바이너리 CAS 블롭 저장·배포 및 경로 탈출 차단이 동작한다", async () => {
    expect(normalizeAndValidateRelPath("references\\code-style\\nestjs.md")).toBe(
      "references/code-style/nestjs.md",
    );
    expect(() => normalizeAndValidateRelPath("../secret.txt")).toThrow();
    expect(() => normalizeAndValidateRelPath(".git/config")).toThrow();
    expect(() => normalizeAndValidateRelPath("SKILL.md")).toThrow();

    expect(isRuntimeCompatibleWith("workspace", "workspace")).toBe(true);
    expect(isRuntimeCompatibleWith("workspace", "assistant")).toBe(false);
    expect(isRuntimeCompatibleWith("assistant", "workspace")).toBe(false);
    expect(isRuntimeCompatibleWith("assistant", "assistant")).toBe(true);
    expect(isRuntimeCompatibleWith("universal", "workspace")).toBe(true);
    expect(isRuntimeCompatibleWith("universal", "assistant")).toBe(true);

    const clock = new FixedClock(new Date("2026-12-18T00:00:00.000Z"));
    const tx = new FakeTxManager();
    const itemRepo = new InMemoryCatalogItemRepository();
    const store = new InMemoryContextDeliveryStore(itemRepo);
    const blobStorage = new InMemoryArtifactBlobStorage();
    const service = new ContextDeliveryService(tx, clock, store, store, itemRepo, blobStorage);

    const assistantOnlySkill = CatalogItem.create({
      id: "item-assistant-1",
      itemType: "skill",
      slug: "weekly-report",
      title: "주간 보고서 작성 비서",
      description: "웹 AI 비서 전용 보고서 스킬",
      visibility: "org_private",
      origin: "local",
      feedSourceId: null,
      audience: "all",
      runtime: "assistant",
      autonomy: null,
      tier: "core",
      status: "verified",
      version: "1.0.0",
      iconUrl: null,
      homepageUrl: null,
      screenshots: [],
      activation: {},
      tags: ["nestjs", "report"],
      spec: {},
      contentBody: "# 주간 보고서 작성 절차",
      actorId: "admin-1",
      now: clock.now(),
    });
    const workspaceSkill = CatalogItem.create({
      id: "item-workspace-1",
      itemType: "skill",
      slug: "multi-asset-skill",
      title: "다중 폴더 자산 스킬",
      description: "스크립트와 PNG 에셋이 포함된 코딩 에이전트 스킬",
      visibility: "org_private",
      origin: "local",
      feedSourceId: null,
      audience: "dev",
      runtime: "workspace",
      autonomy: null,
      tier: "domain",
      status: "verified",
      version: "1.0.0",
      iconUrl: null,
      homepageUrl: null,
      screenshots: [],
      activation: {},
      tags: ["nestjs"],
      spec: {},
      contentBody: "# 다중 자산 스킬",
      actorId: "admin-1",
      now: clock.now(),
    });
    await itemRepo.save(assistantOnlySkill);
    await itemRepo.save(workspaceSkill);

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    await service.publishRevision(
      "skill",
      "multi-asset-skill",
      {
        version: "1.1.0",
        changelog: "스크립트와 PNG 템플릿 추가",
        contentBody: "# 다중 자산 스킬 v1.1",
        files: [
          { relPath: "references/guide.md", content: "# 참고 가이드" },
          { relPath: "scripts/run.sh", content: "#!/usr/bin/env bash\necho ok\n", executable: true },
          {
            relPath: "assets/diagram.png",
            contentBase64: pngBytes.toString("base64"),
            mimeType: "image/png",
            isBinary: true,
          },
        ],
      },
      "admin-1",
    );

    // CAS 블롭 3건 저장 및 리비전 매니페스트 중복 본문 제거 확인
    expect(blobStorage.blobs.size).toBe(3);
    const revs = await service.listRevisions("skill", "multi-asset-skill");
    expect(revs[0]?.files.every((f) => f.content === undefined && Boolean(f.blobSha256))).toBe(true);

    // assistant 전용 스킬은 프로젝트 온보딩 추천·배포에서 제외됨
    const rec = await service.recommendContext({ stacks: ["nestjs"] });
    expect(rec.recommendations.map((r) => r.canonicalKey)).toEqual(["skill.multi-asset-skill"]);

    const pulled = await service.pullContext({
      projectId: "proj-x",
      projectSlug: "project-x",
      canonicalKeys: ["skill.weekly-report", "skill.multi-asset-skill"],
      principal: {
        userId: "user-1",
        email: "builder@example.com",
        displayName: "Builder",
        role: "owner",
        authType: "session",
        scopes: [],
        allowedProjectIds: null,
      },
    });
    expect(pulled.items).toHaveLength(1);
    const files = pulled.items[0]!.files;
    const pngFile = files.find((f) => f.path.endsWith("assets/diagram.png"));
    const shFile = files.find((f) => f.path.endsWith("scripts/run.sh"));
    expect(pngFile?.isBinary).toBe(true);
    expect(pngFile?.contentBase64).toBe(pngBytes.toString("base64"));
    expect(shFile?.executable).toBe(true);

    // LocalCasBlobStorage 실제 디스크 저장·중복 제거 검증
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "den-cas-test-"));
    const prevBlobDir = process.env.FELLOW_BLOB_DIR;
    process.env.FELLOW_BLOB_DIR = tmpDir;
    resetEnvCacheForTest();
    try {
      const storage = new LocalCasBlobStorage();
      const first = await storage.putBlob(pngBytes);
      const second = await storage.putBlob(pngBytes);
      expect(first.sha256).toBe(second.sha256);
      expect(await storage.hasBlob(first.sha256)).toBe(true);
      expect((await storage.getBlob(first.sha256))?.equals(pngBytes)).toBe(true);
      expect(await storage.getBlob("../invalid")).toBeNull();
    } finally {
      if (prevBlobDir === undefined) delete process.env.FELLOW_BLOB_DIR;
      else process.env.FELLOW_BLOB_DIR = prevBlobDir;
      resetEnvCacheForTest();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("ADR-0018: plugin_skills 기반 다중 스킬 pullContext와 구 .agents/context.lock.json(guide.*) 무중단 호환이 동작한다", async () => {
    const clock = new FixedClock(new Date("2026-12-30T02:00:00.000Z"));
    const tx = new FakeTxManager();
    const itemRepo = new InMemoryCatalogItemRepository();
    const store = new InMemoryContextDeliveryStore(itemRepo);
    const blobStorage = new InMemoryArtifactBlobStorage();

    const pkgSkills = new Map<string, PluginSkill>();
    const pkgSkillFiles = new Map<string, PluginSkillFile[]>();
    const pkgMcpServers = new Map<string, PluginMcpServer>();

    const packageRepo: PluginPackageRepository = {
      listSkillsByPluginItemId: async (pluginItemId) =>
        [...pkgSkills.values()]
          .filter((s) => s.pluginItemId === pluginItemId)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug)),
      listSkillsByPluginItemIds: async () => new Map(),
      findSkill: async (pluginItemId, slug) =>
        [...pkgSkills.values()].find(
          (s) => s.pluginItemId === pluginItemId && s.slug === slug.toLowerCase(),
        ) ?? null,
      findSkillBySlug: async (slug) =>
        [...pkgSkills.values()].find((s) => s.slug === slug.toLowerCase()) ?? null,
      saveSkill: async (skill) => {
        pkgSkills.set(skill.id, skill);
      },
      deleteSkill: async () => false,
      listSkillFiles: async (pluginSkillId) => pkgSkillFiles.get(pluginSkillId) ?? [],
      countSkillFilesBySkillIds: async () => new Map(),
      findSkillFile: async () => null,
      replaceSkillFiles: async () => undefined,
      upsertSkillFile: async () => undefined,
      deleteSkillFile: async () => false,
      listMcpServersByPluginItemId: async () => [...pkgMcpServers.values()],
      listMcpServersByPluginItemIds: async () => new Map(),
      findMcpServer: async () => null,
      saveMcpServer: async () => undefined,
      deleteMcpServer: async () => false,
    };

    const service = new ContextDeliveryService(
      tx,
      clock,
      store,
      store,
      itemRepo,
      blobStorage,
      packageRepo,
    );

    const bundle = CatalogItem.create({
      id: "bundle-dev-1",
      itemType: "bundle",
      slug: "dev-pack",
      title: "개발 표준 패키지",
      description: "규칙 + 스킬 패키지",
      visibility: "org_private",
      origin: "local",
      feedSourceId: null,
      audience: "dev",
      autonomy: null,
      tier: "core",
      status: "verified",
      version: "2.0.0",
      iconUrl: null,
      homepageUrl: null,
      screenshots: [],
      activation: {},
      tags: ["dev"],
      spec: {},
      contentBody: null,
      actorId: "admin-1",
      now: clock.now(),
    });
    await itemRepo.save(bundle);

    const routedSkill = PluginSkill.create({
      id: "ps-routed",
      pluginItemId: bundle.id,
      slug: "server-nestjs",
      title: "NestJS 서버 기준",
      description: "필수 백엔드 아키텍처 규칙",
      runtime: "universal",
      deliveryHint: "agents_routed",
      contentBody: "# NestJS 서버 기준 v2",
      sortOrder: 0,
      now: clock.now(),
    });
    const normalSkill = PluginSkill.create({
      id: "ps-normal",
      pluginItemId: bundle.id,
      slug: "code-review",
      title: "코드 리뷰 스킬",
      description: "PR 리뷰 절차",
      runtime: "universal",
      deliveryHint: "skill",
      contentBody: "# 코드 리뷰 절차",
      sortOrder: 1,
      now: clock.now(),
    });
    const assistantOnly = PluginSkill.create({
      id: "ps-assistant",
      pluginItemId: bundle.id,
      slug: "chat-only",
      title: "웹 채팅 전용",
      description: "로컬 미배포",
      runtime: "assistant",
      deliveryHint: "skill",
      contentBody: "# 채팅 전용",
      sortOrder: 2,
      now: clock.now(),
    });
    pkgSkills.set(routedSkill.id, routedSkill);
    pkgSkills.set(normalSkill.id, normalSkill);
    pkgSkills.set(assistantOnly.id, assistantOnly);
    pkgSkillFiles.set(normalSkill.id, [
      {
        id: "pf-1",
        pluginSkillId: normalSkill.id,
        relPath: "references/checklist.md",
        content: "- 체크리스트",
        contentHash: "chk-hash",
        blobSha256: null,
        mimeType: "text/markdown; charset=utf-8",
        sizeBytes: 18,
        isBinary: false,
        executable: false,
        lineCount: 1,
        updatedAt: clock.now(),
      },
    ]);

    const principal = {
      userId: "user-1",
      email: "builder@example.com",
      displayName: "Builder",
      role: "owner" as const,
      authType: "session" as const,
      scopes: [] as const,
      allowedProjectIds: null,
    };

    const pulled = await service.pullContext({
      projectId: "proj-pkg",
      projectSlug: "project-pkg",
      canonicalKeys: ["bundle.dev-pack"],
      principal,
    });
    expect(pulled.items.map((i) => i.slug)).toEqual(["server-nestjs", "code-review"]);
    expect(pulled.items[0]?.targetPath).toBe(".agents/skills/server-nestjs");
    expect(pulled.items[0]?.files[0]?.path).toBe(".agents/skills/server-nestjs/SKILL.md");
    expect(pulled.items[1]?.files.map((f) => f.path)).toEqual([
      ".agents/skills/code-review/SKILL.md",
      ".agents/skills/code-review/references/checklist.md",
    ]);
    expect(pulled.agentsManagedBlock).toContain(".agents/skills/server-nestjs/SKILL.md");
    expect(pulled.agentsManagedBlock).not.toContain("code-review");
    expect(pulled.symlinkGuide?.agentSkillDirs).toEqual([
      ".claude/skills",
      ".cursor/skills",
      ".codex/skills",
      ".grok/skills",
    ]);

    // 병합으로 guide.server-nestjs 원 항목이 없더라도 구 락파일 엔트리로 checkDrift·pullContext 무중단 호환
    const drift = await service.checkDrift({
      projectId: "proj-legacy",
      items: [
        {
          canonicalKey: "guide.server-nestjs",
          version: "0.2.1",
          baseHash: "sha256:old",
          targetPath: "docs/guides/server-nestjs.md",
        },
      ],
    });
    expect(drift.items).toHaveLength(1);
    expect(drift.items[0]?.status).toBe("outdated");
    expect(drift.items[0]?.migratedTargetPath).toBe(".agents/skills/server-nestjs");
    expect(drift.items[0]?.migrationWarning).toContain("docs/guides/server-nestjs.md");
    expect(drift.items[0]?.migrationWarning).toContain(".agents/skills/server-nestjs/SKILL.md");

    const pulledLegacy = await service.pullContext({
      projectId: "proj-legacy",
      projectSlug: "project-legacy",
      canonicalKeys: ["guide.server-nestjs"],
      principal,
    });
    expect(pulledLegacy.items).toHaveLength(1);
    expect(pulledLegacy.items[0]?.targetPath).toBe(".agents/skills/server-nestjs");
    expect(pulledLegacy.migrationWarnings?.[0]).toContain("bundle.dev-pack");
  });

  it("ADR-0026 Phase 1: 로컬 publish/rollback, Git 원본 보호, rule↔guide 별칭, REST 프로젝트 권한이 동작한다", async () => {
    const clock = new FixedClock(new Date("2027-01-02T00:00:00.000Z"));
    const tx = new FakeTxManager();
    const itemRepo = new InMemoryCatalogItemRepository();
    const store = new InMemoryContextDeliveryStore(itemRepo);
    const blobStorage = new InMemoryArtifactBlobStorage();
    const deliveryService = new ContextDeliveryService(
      tx,
      clock,
      store,
      store,
      itemRepo,
      blobStorage,
    );

    // 1. rule ↔ guide 별칭 및 OpenAPI 입력 스키마 호환
    expect(catalogItemTypeSchema.parse("rule")).toBe("guide");
    expect(catalogItemTypeSchema.parse("guide")).toBe("guide");
    expect(normalizeCatalogCanonicalKey("rule.server-nestjs")).toBe("guide.server-nestjs");
    expect(toOpenApiSchema(catalogItemTypeSchema).enum).toContain("rule");
    expect(toOpenApiSchema(catalogItemTypeSchema).enum).toContain("guide");
    expect(RollbackCatalogRevisionRequest.schema.parse(undefined)).toEqual({});
    expect(pickRollbackVersion("1.2.0", new Set(["1.0.0", "1.2.0", "1.2.1"]))).toBe("1.2.2");

    // 2. 로컬 원천 항목 직접 발행 → 리비전 번호 증가 → 프로젝트 바인딩
    const rev1 = await deliveryService.publishRevision(
      "guide",
      "server-nestjs",
      {
        title: "NestJS 규칙",
        description: "서버 구현 기준",
        version: "1.0.0",
        changelog: "초기 발행",
        contentBody: "# 규칙 v1.0.0",
        files: [{ relPath: "references/checklist.md", content: "- v1 항목" }],
      },
      "admin-1",
    );
    expect(rev1.revisionNo).toBe(1);

    clock.advanceTo(new Date("2027-01-02T01:00:00.000Z"));
    const rev2 = await deliveryService.publishRevision(
      "guide",
      "server-nestjs",
      {
        version: "1.1.0",
        changelog: "v1.1 수정",
        contentBody: "# 규칙 v1.1.0",
        files: [{ relPath: "references/checklist.md", content: "- v2 항목" }],
      },
      "admin-1",
    );
    expect(rev2.revisionNo).toBe(2);

    const principal = {
      userId: "user-1",
      email: "dev@example.com",
      displayName: "Dev",
      role: "member" as const,
      authType: "pat" as const,
      scopes: ["catalog:read", "catalog:write"] as const,
      allowedProjectIds: ["proj-alpha"],
    };

    const resolvedProjects: string[] = [];
    const identityFacade = {
      resolveAuthorizedProject: async (params: { projectSlug: string }) => {
        resolvedProjects.push(params.projectSlug);
        return {
          project: {
            id: "proj-alpha",
            slug: params.projectSlug,
            name: "Alpha",
            repoSlug: null,
            ontologyProductKey: null,
            visibility: "private" as const,
            isActive: true,
          },
          guardMode: "project_query" as const,
        };
      },
    } as unknown as IdentityFacade;

    const deliveryCtrl = new ContextDeliveryController(deliveryService, identityFacade);
    const rec = await deliveryCtrl.recommendContext(principal, "alpha", {
      stacks: ["nestjs"],
    });
    expect(rec.recommendations.map((r) => r.canonicalKey)).toEqual(["guide.server-nestjs"]);

    const pulled = await deliveryCtrl.pullContext(principal, "alpha", {
      canonicalKeys: ["rule.server-nestjs"],
    });
    expect(pulled.items).toHaveLength(1);
    expect(pulled.items[0]?.version).toBe("1.1.0");

    const drift = await deliveryCtrl.checkDrift(principal, "alpha", {
      items: [
        {
          canonicalKey: "rule.server-nestjs",
          version: "1.1.0",
          baseHash: pulled.items[0]!.baseHash,
        },
      ],
    });
    expect(drift.summary.up_to_date).toBe(1);

    // 3. 리비전 번호(1) 롤백 → 이력 보존 + 자동 패치 버전 증가 + 타 바인딩 outdated 전파
    clock.advanceTo(new Date("2027-01-02T02:00:00.000Z"));
    const rolledBack = await deliveryCtrl.rollbackRevision(
      principal,
      catalogItemTypeSchema.parse("rule"),
      "server-nestjs",
      "1",
      {},
    );
    expect(rolledBack.revisionNo).toBe(3);
    expect(rolledBack.version).toBe("1.1.1");
    expect(rolledBack.contentBody).toBe("# 규칙 v1.0.0");
    expect(rolledBack.changelog).toContain("리비전 #1 (v1.0.0)");

    const bindingsAfterRollback = await deliveryService.listProjectBindings("proj-alpha");
    expect(bindingsAfterRollback[0]?.driftStatus).toBe("outdated");
    expect(bindingsAfterRollback[0]?.latestVersion).toBe("1.1.1");

    // 4. 버전 문자열 롤백 + 없는 리비전(404) + 중복 newVersion(409)
    clock.advanceTo(new Date("2027-01-02T03:00:00.000Z"));
    const rolledBackByVer = await deliveryCtrl.rollbackRevision(
      principal,
      "guide",
      "server-nestjs",
      "1.1.0",
      { newVersion: "1.2.0", changelog: "v1.1.0 재적용" },
    );
    expect(rolledBackByVer.version).toBe("1.2.0");
    expect(rolledBackByVer.revisionNo).toBe(4);

    await expect(
      deliveryService.rollbackRevision("guide", "server-nestjs", "99", {}, "admin-1"),
    ).rejects.toMatchObject({ errorCode: CatalogErrorCode.REVISION_NOT_FOUND });
    await expect(
      deliveryService.rollbackRevision(
        "guide",
        "server-nestjs",
        "1.0.0",
        { newVersion: "1.1.0" },
        "admin-1",
      ),
    ).rejects.toMatchObject({ errorCode: CatalogErrorCode.REVISION_VERSION_CONFLICT });

    // 5. freeze REST 엔드포인트 검증
    const frozen = await deliveryCtrl.freezeContext(principal, "alpha", {
      canonicalKey: "rule.server-nestjs",
      reason: "고정 유지",
    });
    expect(frozen.mode).toBe("frozen");
    expect(resolvedProjects).toEqual(["alpha", "alpha", "alpha", "alpha"]);

    // 6. Git 연결 항목은 publishRevision · rollbackRevision · createItem 모두 410 보호 유지
    const gitItem = CatalogItem.create({
      id: "git-skill-1",
      itemType: "skill",
      slug: "synced-skill",
      title: "Git 스킬",
      description: "Git 저장소 미러 스킬",
      visibility: "org_private",
      origin: "synced",
      feedSourceId: null,
      sourceRepoId: "repo-1",
      audience: "dev",
      autonomy: null,
      tier: "domain",
      status: "verified",
      version: "1.0.0",
      iconUrl: null,
      homepageUrl: null,
      screenshots: [],
      activation: {},
      tags: [],
      spec: {},
      contentBody: "# Git 원본",
      actorId: "admin-1",
      now: clock.now(),
    });
    await itemRepo.save(gitItem);

    const blobCountBefore = blobStorage.blobs.size;
    await expect(
      deliveryService.publishRevision(
        "skill",
        "synced-skill",
        {
          version: "1.1.0",
          changelog: "",
          contentBody: "# 덮어쓰기 시도",
          files: [{ relPath: "references/a.md", content: "orphan check" }],
        },
        "admin-1",
      ),
    ).rejects.toMatchObject({ errorCode: CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY });
    expect(blobStorage.blobs.size).toBe(blobCountBefore);

    await expect(
      deliveryService.rollbackRevision("skill", "synced-skill", "1.0.0", {}, "admin-1"),
    ).rejects.toMatchObject({ errorCode: CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY });

    let capturedSearchParams: Record<string, unknown> | null = null;
    const itemService = new CatalogItemService(
      itemRepo,
      {
        search: async (params: Record<string, unknown>) => {
          capturedSearchParams = params;
          return { items: [], nextCursor: null };
        },
        listSkillDescriptions: async () => [],
      } as never,
      blobStorage,
      {
        getEntityAttributesByKey: async () => null,
        getEntitiesByKeys: async () => new Map(),
      } as never,
      tx,
      clock,
    );
    await expect(
      itemService.createItem(
        {
          itemType: "skill",
          slug: "synced-skill",
          title: "중복 Git",
          description: "차단되어야 함",
          visibility: "org_private",
          audience: "dev",
          status: "verified",
          version: "1.0.0",
        },
        "admin-1",
      ),
    ).rejects.toMatchObject({ errorCode: CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY });

    const itemCtrl = new CatalogItemController(itemService, identityFacade);
    await itemCtrl.list(principal, { project: "alpha", size: 24 });
    expect(capturedSearchParams).toMatchObject({
      projectId: "proj-alpha",
      allowedProjectIds: ["proj-alpha"],
    });
  });
});

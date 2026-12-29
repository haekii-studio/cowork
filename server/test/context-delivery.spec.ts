import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resetEnvCacheForTest } from "../src/shared/config/env";
import type { Clock } from "../src/shared/domain/clock";
import type { DbExecutor } from "../src/shared/persistence/database.tokens";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import type {
  CatalogProposalDetailView,
  CatalogProposalSummaryView,
  CatalogRevisionView,
  ContextDeliveryQuery,
  DeliverableCatalogCandidate,
  ProjectContextBindingView,
} from "../src/modules/catalog/application/delivery/context-delivery.query";
import { ContextDeliveryService } from "../src/modules/catalog/application/delivery/context-delivery.service";
import type { CatalogProposalStatus } from "../src/modules/catalog/catalog.facade";
import type { CatalogItemRevision } from "../src/modules/catalog/domain/delivery/catalog-item-revision";
import type { CatalogProposal } from "../src/modules/catalog/domain/delivery/catalog-proposal";
import {
  computeAggregateContentHash,
  evaluateDriftStatus,
  isRuntimeCompatibleWith,
  normalizeAndValidateRelPath,
  renderAgentsManagedBlock,
  resolveDefaultTargetPath,
  type ContextRevisionFile,
} from "../src/modules/catalog/domain/delivery/context-delivery.policy";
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
    return this.revisions
      .filter((r) => r.catalogItemId === catalogItemId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((r) => ({
        id: r.id,
        catalogItemId: r.catalogItemId,
        version: r.version,
        contentHash: r.contentHash,
        contentBody: r.contentBody,
        files: [...r.filesJson],
        changelog: r.changelog,
        createdBy: r.createdBy,
        createdAt: r.createdAt.toISOString(),
      }));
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
      "docs/guides/backend-nestjs.md",
    );
    expect(resolveDefaultTargetPath("skill", "haekii-ui")).toBe(".agents/skills/haekii-ui");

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
        canonicalKey: "guide.backend-nestjs",
        title: "NestJS 백엔드 기준",
        description: "CQRS 및 경계 규칙",
        targetPath: "docs/guides/backend-nestjs.md",
        version: "1.0.0",
      },
      {
        itemType: "skill",
        canonicalKey: "skill.vibe",
        title: "제품 제작 오케스트레이터 (Vibe)",
        description: "온디맨드 플레이북",
        targetPath: ".agents/skills/vibe",
        version: "0.2.1",
      },
    ]);
    expect(block).toContain("<!-- managed:context:start -->");
    expect(block).toContain("docs/guides/backend-nestjs.md");
    expect(block).not.toContain(".agents/skills/vibe");
    expect(block).not.toContain("SKILL.md");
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
    expect(pulledA.items[0]?.files[0]?.path).toBe("docs/guides/backend-nestjs.md");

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
    const prevBlobDir = process.env.COWORK_BLOB_DIR;
    process.env.COWORK_BLOB_DIR = tmpDir;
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
      if (prevBlobDir === undefined) delete process.env.COWORK_BLOB_DIR;
      else process.env.COWORK_BLOB_DIR = prevBlobDir;
      resetEnvCacheForTest();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { scanSecretsInText } from "../../../../shared/domain/secret-scanner";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import type { AuthPrincipal } from "../../../identity";
import type {
  CatalogItemType,
  CatalogProposalStatus,
  ContextBindingMode,
  ContextDriftStatus,
  ContextRecommendationItem,
  CreatedProposalResult,
  DriftCheckItemResult,
  FreezeContextResult,
  PullContextResult,
  PulledContextItem,
} from "../../catalog.facade";
import { CatalogItemRevision } from "../../domain/delivery/catalog-item-revision";
import { CatalogProposal } from "../../domain/delivery/catalog-proposal";
import {
  buildContextSymlinkGuide,
  computeAggregateContentHash,
  inferDefaultRuntime,
  isRuntimeCompatibleWith,
  MAX_MCP_INLINE_BINARY_BYTES,
  normalizeCatalogCanonicalKey,
  pickRollbackVersion,
  renderAgentsManagedBlock,
  resolveDefaultTargetPath,
  type ContextRevisionFile,
} from "../../domain/delivery/context-delivery.policy";
import {
  CONTEXT_DELIVERY_REPOSITORY_TOKEN,
  type ContextDeliveryRepository,
} from "../../domain/delivery/context-delivery.repository";
import { ProjectContextBinding } from "../../domain/delivery/project-context-binding";
import { CatalogItem } from "../../domain/item/catalog-item";
import {
  CATALOG_ITEM_REPOSITORY_TOKEN,
  type CatalogItemRepository,
  type SkillFileInput,
} from "../../domain/item/catalog-item.repository";
import {
  PLUGIN_PACKAGE_REPOSITORY_TOKEN,
  type PluginPackageRepository,
} from "../../domain/item/plugin-package.repository";
import { PluginSkill } from "../../domain/item/plugin-skill";
import { sha256Hex, validateMcpSpec } from "../../domain/item/skill-governance.policy";
import {
  ARTIFACT_BLOB_STORAGE_TOKEN,
  type ArtifactBlobStoragePort,
} from "../../domain/storage/artifact-blob-storage.port";
import {
  prepareSkillFilePayloads,
  type IncomingSkillFilePayload,
} from "../../domain/storage/skill-file-payload.policy";
import { CatalogErrorCode } from "../catalog.error-code";
import {
  CONTEXT_DELIVERY_QUERY_TOKEN,
  type CatalogProposalDetailView,
  type CatalogProposalSummaryView,
  type CatalogRevisionView,
  type ContextDeliveryQuery,
  type ProjectContextBindingView,
} from "./context-delivery.query";
import type {
  ApproveProposalRequest,
  CreateProposalRequest,
  PublishRevisionRequest,
  RejectProposalRequest,
  RollbackCatalogRevisionRequest,
} from "./context-delivery.requests";

@Injectable()
export class ContextDeliveryService {
  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(CONTEXT_DELIVERY_QUERY_TOKEN) private readonly query: ContextDeliveryQuery,
    @Inject(CONTEXT_DELIVERY_REPOSITORY_TOKEN)
    private readonly deliveryRepo: ContextDeliveryRepository,
    @Inject(CATALOG_ITEM_REPOSITORY_TOKEN)
    private readonly itemRepo: CatalogItemRepository,
    @Inject(ARTIFACT_BLOB_STORAGE_TOKEN)
    private readonly blobStorage: ArtifactBlobStoragePort,
    @Optional()
    @Inject(PLUGIN_PACKAGE_REPOSITORY_TOKEN)
    private readonly packageRepo?: PluginPackageRepository,
  ) {}

  async listRevisions(itemType: CatalogItemType, slug: string): Promise<CatalogRevisionView[]> {
    const canonicalKey = CatalogItem.buildCanonicalKey(itemType, slug.trim().toLowerCase());
    return this.tx.inReadTx(async () => {
      const item = await this.itemRepo.findByCanonicalKey(canonicalKey);
      if (!item) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      return this.query.listRevisions(item.id);
    });
  }

  async publishRevision(
    itemType: CatalogItemType,
    slug: string,
    input: PublishRevisionRequest,
    actorId: string | null,
  ): Promise<CatalogRevisionView> {
    const normalizedSlug = slug.trim().toLowerCase();
    const canonicalKey = CatalogItem.buildCanonicalKey(itemType, normalizedSlug);
    if (input.contentBody) {
      ContextDeliveryService.assertNoSecrets(input.contentBody, `${canonicalKey}.contentBody`);
    }
    if (itemType === "mcp" && input.spec !== undefined) {
      validateMcpSpec(input.spec);
    }

    // 블롭 저장(외부 I/O) 전에 Git 연결 원본 보호를 검증해 고아 파일 생성을 방지합니다.
    const existingBefore = await this.tx.inReadTx(() =>
      this.itemRepo.findByCanonicalKey(canonicalKey),
    );
    if (existingBefore?.isGitManaged()) {
      throw new BusinessException(CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY);
    }

    const storedFiles = input.files
      ? await this.persistFilesToBlobStorage(input.files, canonicalKey)
      : undefined;

    const now = this.clock.now();
    return this.tx.inWriteTx(async () => {
      let item = await this.itemRepo.findByCanonicalKey(canonicalKey);
      if (item?.isGitManaged()) {
        throw new BusinessException(CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY);
      }
      if (!item) {
        // 로컬 에이전트(MCP)나 CI(CLI)가 처음 publish할 때 메타데이터가 있으면 항목 생성과 스냅샷 저장을 한 번에 처리한다.
        if (!input.title || !input.description) {
          throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
        }
        const initialBody = input.contentBody ?? null;
        item = CatalogItem.create({
          id: crypto.randomUUID(),
          itemType,
          slug: normalizedSlug,
          title: input.title,
          description: input.description,
          visibility: input.visibility ?? "org_private",
          origin: "local",
          feedSourceId: null,
          sourceOrigin: "org",
          audience: input.audience ?? "all",
          runtime: input.runtime ?? inferDefaultRuntime(itemType),
          autonomy: null,
          tier: null,
          status: input.status ?? "verified",
          version: input.version,
          iconUrl: input.iconUrl ?? null,
          homepageUrl: input.homepageUrl ?? null,
          screenshots: [],
          activation: {},
          tags: input.tags ?? [],
          spec: input.spec ?? {},
          contentBody: initialBody,
          contextTokenEstimate: initialBody?.trim()
            ? Math.max(1, Math.ceil(initialBody.length / 4))
            : null,
          actorId,
          now,
        });
      } else {
        const nextBody =
          input.contentBody !== undefined ? input.contentBody : item.contentBody;
        const nextTokenEstimate =
          input.contentBody !== undefined
            ? nextBody?.trim()
              ? Math.max(1, Math.ceil(nextBody.length / 4))
              : null
            : undefined;

        item.update(
          {
            title: input.title,
            description: input.description,
            visibility: input.visibility,
            audience: input.audience,
            runtime: input.runtime,
            tags: input.tags,
            iconUrl: input.iconUrl,
            homepageUrl: input.homepageUrl,
            spec: input.spec,
            version: input.version,
            status: input.status,
            contentBody: nextBody,
            contextTokenEstimate: nextTokenEstimate,
          },
          actorId,
          now,
        );
      }

      const nextBody = item.contentBody;
      const nextFiles =
        storedFiles ?? (await this.query.listSkillFilesByItemId(item.id));

      await this.itemRepo.save(item);

      if (storedFiles) {
        const mappedFiles: SkillFileInput[] = storedFiles.map((f) => ({
          relPath: f.relPath,
          content: "",
          contentHash: f.contentHash,
          blobSha256: f.blobSha256 ?? null,
          mimeType: f.mimeType ?? "application/octet-stream",
          sizeBytes: f.sizeBytes ?? 0,
          isBinary: Boolean(f.isBinary),
          executable: Boolean(f.executable),
          lineCount: f.lineCount,
        }));
        await this.itemRepo.replaceSkillFiles(item.id, mappedFiles, now);
        await this.syncPackageSkillRecord(item, nextBody, mappedFiles, now);
      } else {
        await this.syncPackageSkillRecord(item, nextBody, undefined, now);
      }

      const revisionManifests: ContextRevisionFile[] = nextFiles.map((f) => ({
        relPath: f.relPath,
        contentHash: f.contentHash,
        blobSha256: f.blobSha256,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        isBinary: f.isBinary,
        executable: f.executable,
      }));

      const revision = CatalogItemRevision.create({
        id: crypto.randomUUID(),
        catalogItemId: item.id,
        version: input.version,
        contentBody: nextBody,
        files: revisionManifests,
        changelog: input.changelog,
        createdBy: actorId,
        now,
      });
      await this.deliveryRepo.saveRevision(revision);
      await this.deliveryRepo.markTrackedBindingsOutdated(item.id, revision.version, now);
      const revisionNo = await this.deliveryRepo.findRevisionNoByVersion(item.id, revision.version);

      return ContextDeliveryService.toRevisionView(revision, revisionNo ?? 1);
    });
  }

  async rollbackRevision(
    itemType: CatalogItemType,
    slug: string,
    revisionTarget: string,
    input: RollbackCatalogRevisionRequest,
    actorId: string | null,
  ): Promise<CatalogRevisionView> {
    const normalizedSlug = slug.trim().toLowerCase();
    const canonicalKey = CatalogItem.buildCanonicalKey(itemType, normalizedSlug);
    const trimmedTarget = revisionTarget.trim();

    const snapshot = await this.tx.inReadTx(async () => {
      const item = await this.itemRepo.findByCanonicalKey(canonicalKey);
      if (!item) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      if (item.isGitManaged()) {
        throw new BusinessException(CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY);
      }

      let targetRev = await this.deliveryRepo.findRevision(item.id, trimmedTarget);
      let targetRevisionNo: number | null = null;
      if (targetRev) {
        targetRevisionNo = await this.deliveryRepo.findRevisionNoByVersion(item.id, targetRev.version);
      } else if (/^[1-9]\d*$/.test(trimmedTarget)) {
        const parsedNo = Number.parseInt(trimmedTarget, 10);
        targetRev = await this.deliveryRepo.findRevisionByNo(item.id, parsedNo);
        targetRevisionNo = targetRev ? parsedNo : null;
      }
      if (!targetRev) {
        throw new BusinessException(CatalogErrorCode.REVISION_NOT_FOUND);
      }

      const existingVersions = new Set(await this.deliveryRepo.listRevisionVersions(item.id));
      return { item, targetRev, targetRevisionNo, existingVersions };
    });

    const requestedVersion = input.newVersion?.trim();
    if (requestedVersion && snapshot.existingVersions.has(requestedVersion)) {
      throw new BusinessException(CatalogErrorCode.REVISION_VERSION_CONFLICT);
    }
    const nextVersion =
      requestedVersion || pickRollbackVersion(snapshot.item.version, snapshot.existingVersions);

    // CAS 블롭 읽기·복구는 쓰기 트랜잭션 바깥에서 수행합니다.
    const nextSkillFiles = await this.materializeRevisionFiles(snapshot.targetRev.filesJson);
    const nextManifests: ContextRevisionFile[] = nextSkillFiles.map((f) => ({
      relPath: f.relPath,
      contentHash: f.contentHash,
      blobSha256: f.blobSha256 ?? undefined,
      mimeType: f.mimeType,
      sizeBytes: f.sizeBytes,
      isBinary: f.isBinary,
      executable: f.executable,
    }));
    const defaultChangelog = snapshot.targetRevisionNo
      ? `리비전 #${snapshot.targetRevisionNo} (v${snapshot.targetRev.version}) 상태로 롤백`
      : `버전 v${snapshot.targetRev.version} 상태로 롤백`;
    const changelog = input.changelog?.trim() || defaultChangelog;

    const now = this.clock.now();
    return this.tx.inWriteTx(async () => {
      const current = await this.itemRepo.findByCanonicalKey(canonicalKey);
      if (!current) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      if (current.isGitManaged()) {
        throw new BusinessException(CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY);
      }
      const duplicate = await this.deliveryRepo.findRevision(current.id, nextVersion);
      if (duplicate) {
        throw new BusinessException(CatalogErrorCode.REVISION_VERSION_CONFLICT);
      }

      const nextBody = snapshot.targetRev.contentBody;
      const nextTokenEstimate = nextBody?.trim()
        ? Math.max(1, Math.ceil(nextBody.length / 4))
        : null;

      current.update(
        {
          version: nextVersion,
          contentBody: nextBody,
          contextTokenEstimate: nextTokenEstimate,
        },
        actorId,
        now,
      );
      await this.itemRepo.save(current);
      await this.itemRepo.replaceSkillFiles(current.id, nextSkillFiles, now);
      await this.syncPackageSkillRecord(current, nextBody, nextSkillFiles, now);

      const revision = CatalogItemRevision.create({
        id: crypto.randomUUID(),
        catalogItemId: current.id,
        version: nextVersion,
        contentBody: nextBody,
        files: nextManifests,
        changelog,
        createdBy: actorId,
        now,
      });
      await this.deliveryRepo.saveRevision(revision);
      await this.deliveryRepo.markTrackedBindingsOutdated(current.id, revision.version, now);
      const revisionNo = await this.deliveryRepo.findRevisionNoByVersion(current.id, revision.version);

      return ContextDeliveryService.toRevisionView(revision, revisionNo ?? 1);
    });
  }

  async listProjectBindings(projectId: string): Promise<ProjectContextBindingView[]> {
    return this.tx.inReadTx(() => this.query.listProjectBindings(projectId));
  }

  async listProposals(status?: CatalogProposalStatus): Promise<CatalogProposalSummaryView[]> {
    return this.tx.inReadTx(() => this.query.listProposals(status));
  }

  async getProposalDetail(proposalId: string): Promise<CatalogProposalDetailView> {
    const detail = await this.tx.inReadTx(() => this.query.getProposalDetail(proposalId));
    if (!detail) {
      throw new BusinessException(CatalogErrorCode.PROPOSAL_NOT_FOUND);
    }
    const [currentFiles, proposedFiles] = await Promise.all([
      this.hydrateTextFiles(detail.currentFiles),
      this.hydrateTextFiles(detail.proposedFiles),
    ]);
    return {
      ...detail,
      currentFiles,
      proposedFiles,
    };
  }

  async createProposal(
    input: CreateProposalRequest,
    actorId: string | null,
  ): Promise<CreatedProposalResult> {
    if (input.proposedContentBody) {
      ContextDeliveryService.assertNoSecrets(
        input.proposedContentBody,
        `${input.canonicalKey}.proposedContentBody`,
      );
    }
    const storedFiles = await this.persistFilesToBlobStorage(
      input.proposedFiles ?? [],
      input.canonicalKey,
    );
    const manifestFiles: ContextRevisionFile[] = storedFiles.map((f) => ({
      relPath: f.relPath,
      contentHash: f.contentHash,
      blobSha256: f.blobSha256,
      mimeType: f.mimeType,
      sizeBytes: f.sizeBytes,
      isBinary: f.isBinary,
      executable: f.executable,
    }));

    const now = this.clock.now();
    return this.tx.inWriteTx(async () => {
      const target = await this.itemRepo.findByCanonicalKey(
        normalizeCatalogCanonicalKey(input.canonicalKey),
      );
      if (!target) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const proposal = CatalogProposal.create({
        id: crypto.randomUUID(),
        targetItemId: target.id,
        sourceProjectId: input.sourceProjectId ?? null,
        baseVersion: input.baseVersion,
        proposedContentBody: input.proposedContentBody ?? null,
        proposedFiles: manifestFiles,
        summary: input.summary,
        proposedBy: actorId,
        now,
      });
      await this.deliveryRepo.saveProposal(proposal);
      return {
        id: proposal.id,
        canonicalKey: target.canonicalKey,
        baseVersion: proposal.baseVersion,
        summary: proposal.summary,
        status: proposal.status,
        createdAt: proposal.createdAt.toISOString(),
      };
    });
  }

  async approveProposal(
    proposalId: string,
    input: ApproveProposalRequest,
    reviewerId: string,
  ): Promise<CatalogProposalDetailView> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const proposal = await this.deliveryRepo.findProposalById(proposalId);
      if (!proposal) {
        throw new BusinessException(CatalogErrorCode.PROPOSAL_NOT_FOUND);
      }

      const target = await this.itemRepo.findById(proposal.targetItemId);
      if (!target) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }

      proposal.approve({
        publishedVersion: input.newVersion,
        reviewNote: input.reviewNote,
        reviewerId,
        now,
      });

      const nextBody =
        proposal.proposedContentBody !== null ? proposal.proposedContentBody : target.contentBody;
      const nextFiles =
        proposal.proposedFilesJson.length > 0
          ? proposal.proposedFilesJson
          : await this.query.listSkillFilesByItemId(target.id);

      target.update(
        {
          version: input.newVersion,
          status: "verified",
          contentBody: nextBody,
        },
        reviewerId,
        now,
      );
      await this.itemRepo.save(target);

      if (proposal.proposedFilesJson.length > 0) {
        const nextSkillFiles = [];
        for (const f of proposal.proposedFilesJson) {
          let blobSha256 = f.blobSha256 ?? null;
          let sizeBytes = f.sizeBytes ?? 0;
          let lineCount = 0;
          if (!blobSha256 && typeof f.content === "string") {
            const buf = Buffer.from(f.content.replace(/\r\n/g, "\n"), "utf8");
            const stored = await this.blobStorage.putBlob(buf);
            blobSha256 = stored.sha256;
            sizeBytes = stored.sizeBytes;
            lineCount = f.content.replace(/\r\n/g, "\n").split("\n").length;
          } else if (!f.isBinary && blobSha256) {
            const buf = await this.blobStorage.getBlob(blobSha256);
            if (buf) {
              const text = buf.toString("utf8");
              lineCount = text.length === 0 ? 0 : text.split("\n").length;
              sizeBytes = buf.length;
            }
          }
          nextSkillFiles.push({
            relPath: f.relPath,
            content: "",
            contentHash: f.contentHash,
            blobSha256,
            mimeType: f.mimeType ?? "text/markdown; charset=utf-8",
            sizeBytes,
            isBinary: Boolean(f.isBinary),
            executable: Boolean(f.executable),
            lineCount,
          });
        }
        await this.itemRepo.replaceSkillFiles(target.id, nextSkillFiles, now);
        await this.syncPackageSkillRecord(target, nextBody, nextSkillFiles, now);
      } else {
        await this.syncPackageSkillRecord(target, nextBody, undefined, now);
      }

      const revision = CatalogItemRevision.create({
        id: crypto.randomUUID(),
        catalogItemId: target.id,
        version: input.newVersion,
        contentBody: nextBody,
        files: nextFiles,
        changelog: input.reviewNote
          ? `${proposal.summary} (${input.reviewNote})`
          : proposal.summary,
        createdBy: reviewerId,
        now,
      });

      await this.deliveryRepo.saveRevision(revision);
      await this.deliveryRepo.saveProposal(proposal);
      await this.deliveryRepo.markTrackedBindingsOutdated(target.id, revision.version, now);
    });

    return this.getProposalDetail(proposalId);
  }

  async rejectProposal(
    proposalId: string,
    input: RejectProposalRequest,
    reviewerId: string,
  ): Promise<CatalogProposalDetailView> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const proposal = await this.deliveryRepo.findProposalById(proposalId);
      if (!proposal) {
        throw new BusinessException(CatalogErrorCode.PROPOSAL_NOT_FOUND);
      }
      proposal.reject({
        reviewNote: input.reviewNote,
        reviewerId,
        now,
      });
      await this.deliveryRepo.saveProposal(proposal);
    });
    return this.getProposalDetail(proposalId);
  }

  async recommendContext(signals: {
    stacks?: string[];
    files?: string[];
    keywords?: string[];
    existingKeys?: string[];
  }): Promise<{ recommendations: ContextRecommendationItem[] }> {
    const candidates = await this.tx.inReadTx(() => this.query.listDeliverableCandidates());
    const existing = new Set(
      (signals.existingKeys ?? []).map((k) => normalizeCatalogCanonicalKey(k).toLowerCase()),
    );
    const terms = new Set(
      [...(signals.stacks ?? []), ...(signals.files ?? []), ...(signals.keywords ?? [])]
        .flatMap((raw) => raw.toLowerCase().split(/[\s,/_.-]+/))
        .map((t) => t.trim())
        .filter((t) => t.length >= 2),
    );

    const scored: ContextRecommendationItem[] = [];
    for (const c of candidates) {
      if (existing.has(c.canonicalKey.toLowerCase())) continue;

      let score = c.tier === "core" ? 30 : 10;
      const matchedReasons: string[] = [];
      if (c.tier === "core") {
        matchedReasons.push("전사 공통 기본 규칙");
      }

      const haystack = [
        c.slug,
        c.title,
        c.description,
        ...c.tags,
        JSON.stringify(c.activation),
      ]
        .join(" ")
        .toLowerCase();

      const matchedTerms: string[] = [];
      for (const term of terms) {
        if (haystack.includes(term)) {
          score += 15;
          matchedTerms.push(term);
        }
      }
      if (matchedTerms.length > 0) {
        matchedReasons.push(`스택 일치(${matchedTerms.slice(0, 4).join(", ")})`);
      }

      if (terms.size === 0 || matchedTerms.length > 0 || c.tier === "core") {
        scored.push({
          canonicalKey: c.canonicalKey,
          itemType: c.itemType,
          runtime: c.runtime,
          slug: c.slug,
          title: c.title,
          description: c.description,
          version: c.version,
          targetPath: resolveDefaultTargetPath(c.itemType, c.slug),
          tags: c.tags,
          reason: matchedReasons.join(" · ") || "조직 승인 카탈로그 항목",
          score,
        });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.canonicalKey.localeCompare(b.canonicalKey));
    return { recommendations: scored.slice(0, 20) };
  }

  async pullContext(params: {
    projectId: string;
    projectSlug: string;
    canonicalKeys: string[];
    principal: AuthPrincipal;
  }): Promise<PullContextResult> {
    const now = this.clock.now();
    const migrationWarnings: string[] = [];
    const seenSlugs = new Set<string>();
    const boundItemIds = new Set<string>();

    const pulledItems = await this.tx.inWriteTx(async () => {
      const results: PulledContextItem[] = [];
      const queue = params.canonicalKeys
        .map((k) => normalizeCatalogCanonicalKey(k))
        .filter(Boolean);

      const ensureRevisionForItem = async (
        item: CatalogItem,
        skillFiles: ReadonlyArray<ContextRevisionFile>,
      ) => {
        const existingRev = await this.deliveryRepo.findRevision(item.id, item.version);
        if (!existingRev) {
          await this.deliveryRepo.saveRevision(
            CatalogItemRevision.create({
              id: crypto.randomUUID(),
              catalogItemId: item.id,
              version: item.version,
              contentBody: item.contentBody,
              files: skillFiles.map((f) => ({
                relPath: f.relPath,
                contentHash: f.contentHash,
                blobSha256: f.blobSha256,
                mimeType: f.mimeType,
                sizeBytes: f.sizeBytes,
                isBinary: f.isBinary,
                executable: f.executable,
              })),
              changelog: "초기 배포 스냅샷",
              createdBy: params.principal.userId,
              now,
            }),
          );
        }
      };

      const recordBindingOnce = async (
        catalogItemId: string,
        targetPath: string,
        version: string,
        baseHash: string,
      ) => {
        if (boundItemIds.has(catalogItemId)) return;
        boundItemIds.add(catalogItemId);
        const existingBinding = await this.deliveryRepo.findBinding(params.projectId, catalogItemId);
        if (existingBinding) {
          existingBinding.markSynced({ targetPath, version, baseHash, now });
          await this.deliveryRepo.saveBinding(existingBinding);
        } else {
          await this.deliveryRepo.saveBinding(
            ProjectContextBinding.createSynced({
              id: crypto.randomUUID(),
              projectId: params.projectId,
              catalogItemId,
              targetPath,
              version,
              baseHash,
              now,
            }),
          );
        }
      };

      const pushDeliveredSkill = async (opts: {
        parentItem: CatalogItem;
        lockKey: string;
        slug: string;
        title: string;
        description: string;
        deliveryHint: "skill" | "agents_routed";
        contentBody: string;
        files: ReadonlyArray<ContextRevisionFile>;
        bindingItemId: string;
      }) => {
        if (seenSlugs.has(opts.slug)) return;
        seenSlugs.add(opts.slug);

        const targetPath = resolveDefaultTargetPath("skill", opts.slug);
        const baseHash = computeAggregateContentHash(opts.contentBody, opts.files);
        const deliveredItemType: "guide" | "skill" =
          opts.deliveryHint === "agents_routed" ? "guide" : "skill";

        await ensureRevisionForItem(opts.parentItem, opts.files);
        await recordBindingOnce(opts.bindingItemId, targetPath, opts.parentItem.version, baseHash);

        const deliveredFiles = await this.buildDeliveredFiles({
          skillSlug: opts.slug,
          targetPath,
          contentBody: opts.contentBody,
          files: opts.files,
        });

        results.push({
          canonicalKey: opts.lockKey,
          itemType: deliveredItemType,
          deliveryHint: opts.deliveryHint,
          slug: opts.slug,
          title: opts.title,
          description: opts.description,
          version: opts.parentItem.version,
          targetPath,
          baseHash,
          files: deliveredFiles,
        });
      };

      for (const key of queue) {
        const item = await this.itemRepo.findByCanonicalKey(key);

        // A. 활성 플러그인이 plugin_skills 레코드를 보유한 경우
        if (item && this.packageRepo) {
          const storedSkills = await this.packageRepo.listSkillsByPluginItemId(item.id);
          if (storedSkills.length > 0) {
            for (const skill of storedSkills) {
              // 웹 AI 비서 전용(assistant) 스킬은 코딩 에이전트 프로젝트 Git으로 배포하지 않는다.
              if (!isRuntimeCompatibleWith(skill.runtime, "workspace")) continue;

              const skillFiles = await this.packageRepo.listSkillFiles(skill.id);
              const deliveredItemType: "guide" | "skill" =
                skill.deliveryHint === "agents_routed" ? "guide" : "skill";
              const lockKey =
                item.itemType !== "bundle" && item.slug === skill.slug
                  ? item.canonicalKey
                  : `${deliveredItemType}.${skill.slug}`;

              if (
                key.startsWith("guide.") ||
                key.startsWith("rule.") ||
                item.itemType === "guide"
              ) {
                migrationWarnings.push(
                  `${key} 항목이 단일 원본 경로(.agents/skills/${skill.slug}/SKILL.md)로 통합되었습니다.`,
                );
              }

              await pushDeliveredSkill({
                parentItem: item,
                lockKey,
                slug: skill.slug,
                title: skill.title,
                description: skill.description,
                deliveryHint: skill.deliveryHint,
                contentBody: skill.contentBody,
                files: skillFiles.map((f) => ({
                  relPath: f.relPath,
                  contentHash: f.contentHash,
                  blobSha256: f.blobSha256 ?? undefined,
                  mimeType: f.mimeType,
                  sizeBytes: f.sizeBytes,
                  isBinary: f.isBinary,
                  executable: f.executable,
                  content: f.content || undefined,
                })),
                bindingItemId: item.id,
              });
            }
            continue;
          }
        }

        // B. 전환기 폴백: plugin_skills 행이 아직 없는 기존 항목
        if (item) {
          if (item.itemType === "bundle") {
            const memberKeys = await this.query.listBundleMemberKeys(item.id);
            for (const mk of memberKeys) {
              const member = await this.itemRepo.findByCanonicalKey(mk);
              if (!member || (member.itemType !== "guide" && member.itemType !== "skill")) continue;
              if (!isRuntimeCompatibleWith(member.runtime, "workspace")) continue;
              const skillFiles = await this.query.listSkillFilesByItemId(member.id);
              if (member.itemType === "guide") {
                migrationWarnings.push(
                  `${member.canonicalKey} 항목이 단일 원본 경로(.agents/skills/${member.slug}/SKILL.md)로 통합되었습니다.`,
                );
              }
              await pushDeliveredSkill({
                parentItem: member,
                lockKey: member.canonicalKey,
                slug: member.slug,
                title: member.title,
                description: member.description,
                deliveryHint: member.itemType === "guide" ? "agents_routed" : "skill",
                contentBody: member.contentBody ?? "",
                files: skillFiles,
                bindingItemId: member.id,
              });
            }
            continue;
          }

          const skillFiles = await this.query.listSkillFilesByItemId(item.id);
          const canDeliver =
            item.itemType === "guide" ||
            item.itemType === "skill" ||
            (item.itemType === "app" && (Boolean(item.contentBody?.trim()) || skillFiles.length > 0));
          if (!canDeliver || !isRuntimeCompatibleWith(item.runtime, "workspace")) continue;

          if (item.itemType === "guide") {
            migrationWarnings.push(
              `${item.canonicalKey} 항목이 단일 원본 경로(.agents/skills/${item.slug}/SKILL.md)로 통합되었습니다.`,
            );
          }

          await pushDeliveredSkill({
            parentItem: item,
            lockKey: item.canonicalKey,
            slug: item.slug,
            title: item.title,
            description: item.description,
            deliveryHint: item.itemType === "guide" ? "agents_routed" : "skill",
            contentBody: item.contentBody ?? "",
            files: skillFiles,
            bindingItemId: item.id,
          });
          continue;
        }

        // C. 구 락파일 호환: 병합·소프트 삭제된 레거시 guide/skill 키를 plugin_skills에서 무중단 해석
        if (this.packageRepo) {
          const fallbackSlug = key
            .replace(/^(guide|rule|skill|app|bundle)\./, "")
            .trim()
            .toLowerCase();
          const skill = await this.packageRepo.findSkillBySlug(fallbackSlug);
          if (!skill) continue;
          const parentItem = await this.itemRepo.findById(skill.pluginItemId);
          if (!parentItem || !isRuntimeCompatibleWith(skill.runtime, "workspace")) continue;

          const skillFiles = await this.packageRepo.listSkillFiles(skill.id);
          migrationWarnings.push(
            `${key} 항목이 패키지(${parentItem.canonicalKey}) 내 단일 원본 경로(.agents/skills/${skill.slug}/SKILL.md)로 이행되었습니다.`,
          );

          await pushDeliveredSkill({
            parentItem,
            lockKey: key,
            slug: skill.slug,
            title: skill.title,
            description: skill.description,
            deliveryHint: skill.deliveryHint,
            contentBody: skill.contentBody,
            files: skillFiles.map((f) => ({
              relPath: f.relPath,
              contentHash: f.contentHash,
              blobSha256: f.blobSha256 ?? undefined,
              mimeType: f.mimeType,
              sizeBytes: f.sizeBytes,
              isBinary: f.isBinary,
              executable: f.executable,
              content: f.content || undefined,
            })),
            bindingItemId: parentItem.id,
          });
        }
      }

      return results;
    });

    const lockEntries: PullContextResult["lockEntries"] = {};
    for (const item of pulledItems) {
      lockEntries[item.canonicalKey] = {
        delivery: item.itemType,
        ...(item.deliveryHint ? { deliveryHint: item.deliveryHint } : {}),
        targetPath: item.targetPath,
        version: item.version,
        baseHash: item.baseHash,
        mode: "tracked",
        syncedAt: now.toISOString(),
      };
    }

    return {
      projectSlug: params.projectSlug,
      items: pulledItems,
      agentsManagedBlock: renderAgentsManagedBlock(pulledItems),
      lockFilePath: ".agents/context.lock.json",
      lockEntries,
      ...(migrationWarnings.length > 0 ? { migrationWarnings: [...new Set(migrationWarnings)] } : {}),
      symlinkGuide: buildContextSymlinkGuide(),
    };
  }

  async checkDrift(params: {
    projectId: string;
    items: Array<{
      canonicalKey: string;
      version: string;
      baseHash: string;
      observedHash?: string | null;
      mode?: ContextBindingMode;
      targetPath?: string;
    }>;
  }): Promise<{
    checkedAt: string;
    summary: Record<ContextDriftStatus, number>;
    items: DriftCheckItemResult[];
  }> {
    const now = this.clock.now();
    const summary: Record<ContextDriftStatus, number> = {
      up_to_date: 0,
      outdated: 0,
      drifted: 0,
      frozen: 0,
    };

    const checkedItems = await this.tx.inWriteTx(async () => {
      const results: DriftCheckItemResult[] = [];

      for (const entry of params.items) {
        const trimmedKey = normalizeCatalogCanonicalKey(entry.canonicalKey);
        let item = await this.itemRepo.findByCanonicalKey(trimmedKey);
        let matchedSkill: PluginSkill | null = null;
        const fallbackSlug = trimmedKey
          .replace(/^(guide|rule|skill|app|bundle)\./, "")
          .trim()
          .toLowerCase();

        if (item && this.packageRepo) {
          matchedSkill = await this.packageRepo.findSkill(item.id, item.slug);
        } else if (!item && this.packageRepo) {
          const foundSkill = await this.packageRepo.findSkillBySlug(fallbackSlug);
          if (foundSkill) {
            const parent = await this.itemRepo.findById(foundSkill.pluginItemId);
            if (parent) {
              item = parent;
              matchedSkill = foundSkill;
            }
          }
        }
        if (!item) continue;

        const skillFiles: ReadonlyArray<ContextRevisionFile> = matchedSkill && this.packageRepo
          ? (await this.packageRepo.listSkillFiles(matchedSkill.id)).map((f) => ({
              relPath: f.relPath,
              contentHash: f.contentHash,
              blobSha256: f.blobSha256 ?? undefined,
              mimeType: f.mimeType,
              sizeBytes: f.sizeBytes,
              isBinary: f.isBinary,
              executable: f.executable,
              content: f.content || undefined,
            }))
          : await this.query.listSkillFilesByItemId(item.id);
        const latestBody = matchedSkill ? matchedSkill.contentBody : item.contentBody;
        const latestHash = computeAggregateContentHash(latestBody, skillFiles);
        const latestRev = await this.query.findLatestRevision(item.id);

        const resolvedSlug = matchedSkill ? matchedSkill.slug : item.slug;
        const isLegacyGuide = Boolean(
          entry.targetPath?.startsWith("docs/guides/") || trimmedKey.startsWith("guide."),
        );
        const targetPath =
          entry.targetPath?.trim() || resolveDefaultTargetPath("skill", resolvedSlug);
        const migratedTargetPath = isLegacyGuide
          ? resolveDefaultTargetPath("skill", resolvedSlug)
          : null;
        const migrationWarning = isLegacyGuide
          ? `기존 가이드 경로(${entry.targetPath ?? `docs/guides/${resolvedSlug}.md`})가 단일 원본 경로(.agents/skills/${resolvedSlug}/SKILL.md)로 통합되었습니다. fellow_pull_context로 무중단 이행하세요.`
          : null;

        const observedHash = entry.observedHash ?? entry.baseHash;

        let binding = await this.deliveryRepo.findBinding(params.projectId, item.id);
        let status: ContextDriftStatus;
        let effectiveMode: ContextBindingMode = entry.mode ?? "tracked";
        let frozenReason: string | null = null;

        if (binding) {
          effectiveMode = entry.mode ?? binding.mode;
          frozenReason = binding.frozenReason;
          status = binding.recordCheck({
            lockedVersion: entry.version,
            latestVersion: item.version,
            baseHash: entry.baseHash,
            observedHash,
            mode: effectiveMode,
            now,
          });
          await this.deliveryRepo.saveBinding(binding);
        } else {
          binding = ProjectContextBinding.createSynced({
            id: crypto.randomUUID(),
            projectId: params.projectId,
            catalogItemId: item.id,
            targetPath,
            version: entry.version,
            baseHash: entry.baseHash,
            now,
          });
          status = binding.recordCheck({
            lockedVersion: entry.version,
            latestVersion: item.version,
            baseHash: entry.baseHash,
            observedHash,
            mode: effectiveMode,
            now,
          });
          await this.deliveryRepo.saveBinding(binding);
        }

        summary[status] += 1;

        const suggestedActions = ContextDeliveryService.buildSuggestedActions(
          status,
          entry.version,
          item.version,
        );
        if (migrationWarning) {
          suggestedActions.push(
            `fellow_pull_context로 단일 원본 경로(${migratedTargetPath}/SKILL.md) 이행 적용`,
          );
        }

        results.push({
          canonicalKey: trimmedKey,
          itemType: matchedSkill?.deliveryHint === "agents_routed" ? "guide" : item.itemType,
          title: matchedSkill ? matchedSkill.title : item.title,
          targetPath,
          status,
          mode: effectiveMode,
          frozenReason,
          lockedVersion: entry.version,
          latestVersion: item.version,
          baseHash: entry.baseHash,
          observedHash,
          latestHash,
          changelog: latestRev?.changelog || null,
          suggestedActions,
          ...(isLegacyGuide ? { migrationWarning, migratedTargetPath } : {}),
        });
      }

      return results;
    });

    return {
      checkedAt: now.toISOString(),
      summary,
      items: checkedItems,
    };
  }

  async freezeContext(params: {
    projectId: string;
    canonicalKey: string;
    reason?: string;
    unfreeze?: boolean;
  }): Promise<FreezeContextResult> {
    const now = this.clock.now();
    return this.tx.inWriteTx(async () => {
      const trimmedKey = normalizeCatalogCanonicalKey(params.canonicalKey);
      let item = await this.itemRepo.findByCanonicalKey(trimmedKey);
      if (!item && this.packageRepo) {
        const fallbackSlug = trimmedKey
          .replace(/^(guide|rule|skill|app|bundle)\./, "")
          .trim()
          .toLowerCase();
        const skill = await this.packageRepo.findSkillBySlug(fallbackSlug);
        if (skill) {
          item = await this.itemRepo.findById(skill.pluginItemId);
        }
      }
      if (!item) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      let binding = await this.deliveryRepo.findBinding(params.projectId, item.id);
      if (!binding) {
        const skillFiles = await this.query.listSkillFilesByItemId(item.id);
        binding = ProjectContextBinding.createSynced({
          id: crypto.randomUUID(),
          projectId: params.projectId,
          catalogItemId: item.id,
          targetPath: resolveDefaultTargetPath(item.itemType, item.slug),
          version: item.version,
          baseHash: computeAggregateContentHash(item.contentBody, skillFiles),
          now,
        });
      }

      if (params.unfreeze) {
        binding.unfreeze(item.version, now);
      } else {
        binding.freeze(params.reason ?? "프로젝트 전용 커스터마이징 유지", now);
      }
      await this.deliveryRepo.saveBinding(binding);

      return {
        canonicalKey: trimmedKey,
        mode: binding.mode,
        frozenReason: binding.frozenReason,
        driftStatus: binding.driftStatus,
      };
    });
  }

  private async buildDeliveredFiles(params: {
    skillSlug: string;
    targetPath: string;
    contentBody: string;
    files: ReadonlyArray<ContextRevisionFile>;
  }): Promise<PulledContextItem["files"]> {
    const deliveredFiles: PulledContextItem["files"] = [];
    const body = params.contentBody.replace(/\r\n/g, "\n");
    deliveredFiles.push({
      path: `${params.targetPath}/SKILL.md`,
      content: body,
      sha256: `sha256:${sha256Hex(body)}`,
      mimeType: "text/markdown; charset=utf-8",
      sizeBytes: Buffer.byteLength(body, "utf8"),
      isBinary: false,
      executable: false,
    });

    for (const sf of params.files) {
      const downloadUrl = `/api/v1/catalog/skills/${encodeURIComponent(params.skillSlug)}/file/raw?path=${encodeURIComponent(sf.relPath)}`;
      const mimeType = sf.mimeType ?? "text/markdown; charset=utf-8";
      const isBinary = Boolean(sf.isBinary);
      const executable = Boolean(sf.executable);
      const rawBuffer = sf.blobSha256
        ? await this.blobStorage.getBlob(sf.blobSha256)
        : typeof sf.content === "string"
          ? Buffer.from(sf.content.replace(/\r\n/g, "\n"), "utf8")
          : null;

      if (!isBinary) {
        const text = rawBuffer ? rawBuffer.toString("utf8") : (sf.content ?? "");
        deliveredFiles.push({
          path: `${params.targetPath}/${sf.relPath}`,
          content: text,
          sha256: `sha256:${sf.contentHash}`,
          mimeType,
          sizeBytes: rawBuffer?.length ?? sf.sizeBytes ?? Buffer.byteLength(text, "utf8"),
          isBinary: false,
          executable,
        });
      } else {
        const sizeBytes = rawBuffer?.length ?? sf.sizeBytes ?? 0;
        deliveredFiles.push({
          path: `${params.targetPath}/${sf.relPath}`,
          contentBase64:
            rawBuffer && sizeBytes <= MAX_MCP_INLINE_BINARY_BYTES
              ? rawBuffer.toString("base64")
              : undefined,
          downloadUrl,
          sha256: `sha256:${sf.contentHash}`,
          mimeType,
          sizeBytes,
          isBinary: true,
          executable,
        });
      }
    }

    return deliveredFiles;
  }

  private async syncPackageSkillRecord(
    item: CatalogItem,
    contentBody: string | null,
    files: ReadonlyArray<SkillFileInput> | undefined,
    now: Date,
  ): Promise<void> {
    if (!this.packageRepo) return;
    if (item.itemType !== "guide" && item.itemType !== "skill" && item.itemType !== "app") {
      return;
    }
    const body = contentBody ?? "";
    const existing = await this.packageRepo.findSkill(item.id, item.slug);
    const hasFiles = files !== undefined && files.length > 0;
    if (!existing && !body.trim() && !hasFiles) return;

    const deliveryHint = item.itemType === "guide" ? "agents_routed" : "skill";
    let skill: PluginSkill;
    if (existing) {
      existing.update(
        {
          title: item.title,
          description: item.description,
          runtime: item.runtime,
          deliveryHint,
          contentBody: body,
        },
        now,
      );
      skill = existing;
    } else {
      skill = PluginSkill.create({
        id: crypto.randomUUID(),
        pluginItemId: item.id,
        slug: item.slug,
        title: item.title,
        description: item.description,
        runtime: item.runtime,
        deliveryHint,
        contentBody: body,
        sortOrder: 0,
        now,
      });
    }
    await this.packageRepo.saveSkill(skill);
    if (files !== undefined) {
      await this.packageRepo.replaceSkillFiles(skill.id, files, now);
    }
  }

  private async persistFilesToBlobStorage(
    files: ReadonlyArray<IncomingSkillFilePayload>,
    contextLabel: string,
  ): Promise<Array<ContextRevisionFile & { lineCount: number }>> {
    const prepared = prepareSkillFilePayloads(files, contextLabel);
    const results: Array<ContextRevisionFile & { lineCount: number }> = [];
    for (const file of prepared) {
      const stored = await this.blobStorage.putBlob(file.buffer);
      results.push({
        relPath: file.relPath,
        contentHash: file.contentHash,
        blobSha256: stored.sha256,
        mimeType: file.mimeType,
        sizeBytes: stored.sizeBytes,
        isBinary: file.isBinary,
        executable: file.executable,
        lineCount: file.lineCount,
      });
    }
    return results;
  }

  private async hydrateTextFiles(
    files: ReadonlyArray<ContextRevisionFile>,
  ): Promise<ContextRevisionFile[]> {
    const hydrated: ContextRevisionFile[] = [];
    for (const f of files) {
      if (f.isBinary) {
        hydrated.push({ ...f, content: undefined });
        continue;
      }
      if (typeof f.content === "string") {
        hydrated.push(f);
        continue;
      }
      if (f.blobSha256) {
        const buf = await this.blobStorage.getBlob(f.blobSha256);
        hydrated.push({
          ...f,
          content: buf ? buf.toString("utf8") : "",
        });
      } else {
        hydrated.push({ ...f, content: "" });
      }
    }
    return hydrated;
  }

  private static assertNoSecrets(content: string, field: string): void {
    const findings = scanSecretsInText(content);
    if (findings.length > 0) {
      throw new BusinessException(
        CatalogErrorCode.GOVERNANCE_VIOLATION,
        findings[0]?.message ?? "실물 시크릿 패턴이 감지되었습니다.",
        findings.map((f) => ({ field, message: f.message })),
      );
    }
  }

  private async materializeRevisionFiles(
    files: ReadonlyArray<ContextRevisionFile>,
  ): Promise<SkillFileInput[]> {
    const resolved: SkillFileInput[] = [];
    for (const f of files) {
      let blobSha256 = f.blobSha256 ?? null;
      let sizeBytes = f.sizeBytes ?? 0;
      let lineCount = 0;
      if (!blobSha256 && typeof f.content === "string") {
        const normalized = f.content.replace(/\r\n/g, "\n");
        const buf = Buffer.from(normalized, "utf8");
        const stored = await this.blobStorage.putBlob(buf);
        blobSha256 = stored.sha256;
        sizeBytes = stored.sizeBytes;
        lineCount = normalized.length === 0 ? 0 : normalized.split("\n").length;
      } else if (!f.isBinary && blobSha256) {
        const buf = await this.blobStorage.getBlob(blobSha256);
        if (buf) {
          const text = buf.toString("utf8");
          lineCount = text.length === 0 ? 0 : text.split("\n").length;
          sizeBytes = buf.length;
        }
      }
      resolved.push({
        relPath: f.relPath,
        content: "",
        contentHash: f.contentHash,
        blobSha256,
        mimeType: f.mimeType ?? "text/markdown; charset=utf-8",
        sizeBytes,
        isBinary: Boolean(f.isBinary),
        executable: Boolean(f.executable),
        lineCount,
      });
    }
    return resolved;
  }

  private static toRevisionView(
    revision: CatalogItemRevision,
    revisionNo: number,
  ): CatalogRevisionView {
    return {
      id: revision.id,
      catalogItemId: revision.catalogItemId,
      revisionNo,
      version: revision.version,
      contentHash: revision.contentHash,
      contentBody: revision.contentBody,
      files: [...revision.filesJson],
      changelog: revision.changelog,
      createdBy: revision.createdBy,
      createdAt: revision.createdAt.toISOString(),
    };
  }

  private static buildSuggestedActions(
    status: ContextDriftStatus,
    lockedVersion: string,
    latestVersion: string,
  ): string[] {
    switch (status) {
      case "outdated":
        return [
          `fellow_pull_context로 v${lockedVersion} → v${latestVersion} Fast-Forward 업데이트 적용`,
        ];
      case "drifted":
        return [
          "프로젝트 전용으로 유지하려면 fellow_freeze_context 호출",
          "개선 내용을 전사 표준으로 올리려면 fellow_propose_upstream 호출",
          lockedVersion !== latestVersion
            ? `v${latestVersion} 최신본과 로컬 수정을 3-way 병합`
            : "로컬 수정을 유지하거나 fellow_pull_context로 원본 복원",
        ];
      case "frozen":
        return lockedVersion !== latestVersion
          ? [`프리징 상태 유지 중 (참고: 조직 표준 최신 버전 v${latestVersion} 출시됨)`]
          : ["프리징 상태 유지 중"];
      case "up_to_date":
        return [];
    }
  }
}

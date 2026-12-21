import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../../../ontology";
import { FeedSource } from "../../domain/feed-source/feed-source";
import {
  FEED_SOURCE_REPOSITORY_TOKEN,
  type FeedSourceRepository,
} from "../../domain/feed-source/feed-source.repository";
import {
  GIT_FEED_FETCHER_TOKEN,
  type GitFeedFetcher,
} from "../../domain/feed-source/git-feed.fetcher";
import { CatalogItem } from "../../domain/item/catalog-item";
import {
  CATALOG_ITEM_REPOSITORY_TOKEN,
  type CatalogItemRepository,
  type EntityRefInput,
  type SkillFileInput,
} from "../../domain/item/catalog-item.repository";
import {
  coerceAudience,
  coerceAutonomy,
  coerceRuntime,
  coerceStatus,
  coerceTier,
  lintSkillContent,
  parseSkillMarkdown,
} from "../../domain/item/skill-governance.policy";
import {
  ARTIFACT_BLOB_STORAGE_TOKEN,
  type ArtifactBlobStoragePort,
} from "../../domain/storage/artifact-blob-storage.port";
import { prepareSkillFilePayloads } from "../../domain/storage/skill-file-payload.policy";
import { CatalogErrorCode } from "../catalog.error-code";
import { CATALOG_QUERY_TOKEN, type CatalogQuery } from "../catalog.query";
import type { FeedSourceView, SyncFeedResultView } from "../catalog.views";
import type {
  CreateFeedSourceRequest,
  UpdateFeedSourceRequest,
} from "./feed-source.requests";

@Injectable()
export class FeedSourceService {
  constructor(
    @Inject(FEED_SOURCE_REPOSITORY_TOKEN) private readonly feedRepo: FeedSourceRepository,
    @Inject(CATALOG_ITEM_REPOSITORY_TOKEN) private readonly itemRepo: CatalogItemRepository,
    @Inject(CATALOG_QUERY_TOKEN) private readonly query: CatalogQuery,
    @Inject(ARTIFACT_BLOB_STORAGE_TOKEN) private readonly blobStorage: ArtifactBlobStoragePort,
    @Inject(GIT_FEED_FETCHER_TOKEN) private readonly gitFetcher: GitFeedFetcher,
    @Inject(ONTOLOGY_FACADE_TOKEN) private readonly ontologyFacade: OntologyFacade,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  listFeedSources(): Promise<FeedSourceView[]> {
    return this.tx.inReadTx(() => this.query.listFeedSources());
  }

  async createFeedSource(input: CreateFeedSourceRequest): Promise<FeedSourceView> {
    if (input.productEntityKey) {
      const product = await this.ontologyFacade.getEntityByKey(input.productEntityKey);
      if (!product) {
        throw new BusinessException(
          CatalogErrorCode.INVALID_LAYER1_REFERENCE,
          `productEntityKey '${input.productEntityKey}'를 레이어 1에서 찾을 수 없습니다.`,
        );
      }
    }

    const slug = input.slug.trim().toLowerCase();
    await this.tx.inWriteTx(async () => {
      const existing = await this.feedRepo.findBySlug(slug);
      if (existing) {
        throw new BusinessException(
          CommonErrorCode.CONFLICT,
          `피드 소스 '${slug}'가 이미 존재합니다.`,
        );
      }
      const source = FeedSource.create({
        id: crypto.randomUUID(),
        slug,
        name: input.name,
        repoUrl: input.repoUrl,
        gitRef: input.gitRef,
        paths: input.paths,
        productEntityKey: input.productEntityKey ?? null,
        visibility: input.visibility,
        enabled: input.enabled,
        now: this.clock.now(),
      });
      await this.feedRepo.save(source);
    });

    const view = await this.tx.inReadTx(() => this.query.findFeedSourceBySlug(slug));
    if (!view) {
      throw new BusinessException(CatalogErrorCode.FEED_SOURCE_NOT_FOUND);
    }
    return view;
  }

  async deleteFeedSource(slug: string): Promise<void> {
    await this.tx.inWriteTx(async () => {
      const source = await this.feedRepo.findBySlug(slug);
      if (!source) {
        throw new BusinessException(CatalogErrorCode.FEED_SOURCE_NOT_FOUND);
      }
      source.softDelete(this.clock.now());
      await this.feedRepo.save(source);
    });
  }

  async updateFeedSource(
    slug: string,
    input: UpdateFeedSourceRequest,
  ): Promise<FeedSourceView> {
    await this.tx.inWriteTx(async () => {
      const source = await this.feedRepo.findBySlug(slug);
      if (!source) {
        throw new BusinessException(CatalogErrorCode.FEED_SOURCE_NOT_FOUND);
      }
      source.setEnabled(input.enabled, this.clock.now());
      await this.feedRepo.save(source);
    });

    const view = await this.tx.inReadTx(() => this.query.findFeedSourceBySlug(slug));
    if (!view) {
      throw new BusinessException(CatalogErrorCode.FEED_SOURCE_NOT_FOUND);
    }
    return view;
  }

  /**
   * 공개/제품 Git 저장소에서 스킬을 단방향 수집해 카탈로그 DB에 업서트합니다.
   * 네트워크 I/O(git clone)는 반드시 DB 트랜잭션 밖에서 실행합니다.
   */
  async syncFeedSource(slug: string, actorId: string | null): Promise<SyncFeedResultView> {
    const source = await this.tx.inReadTx(() => this.feedRepo.findBySlug(slug));
    if (!source) {
      throw new BusinessException(CatalogErrorCode.FEED_SOURCE_NOT_FOUND);
    }

    let fetched;
    try {
      fetched = await this.gitFetcher.fetchSkills({
        sourceSlug: source.slug,
        repoUrl: source.repoUrl,
        gitRef: source.gitRef,
        paths: source.paths,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      source.markSyncFailed(msg, this.clock.now());
      await this.tx.inWriteTx(() => this.feedRepo.save(source));
      throw new BusinessException(CatalogErrorCode.FEED_SYNC_FAILED, `동기화 실패: ${msg}`);
    }

    const warnings: string[] = [];
    let importedCount = 0;
    let skippedCount = 0;

    // CAS 블롭 디스크 쓰기는 DB 트랜잭션 진입 전에 선행 처리한다.
    const storedFilesBySlug = new Map<string, SkillFileInput[]>();
    for (const skill of fetched.skills) {
      const prepared = prepareSkillFilePayloads(
        skill.files.map((f) => ({ relPath: f.relPath, content: f.content })),
        `skill.${skill.slug}`,
      );
      const storedInputs: SkillFileInput[] = [];
      for (const file of prepared) {
        const stored = await this.blobStorage.putBlob(file.buffer);
        storedInputs.push({
          relPath: file.relPath,
          content: "",
          contentHash: file.contentHash,
          blobSha256: stored.sha256,
          mimeType: file.mimeType,
          sizeBytes: stored.sizeBytes,
          isBinary: file.isBinary,
          executable: file.executable,
          lineCount: file.lineCount,
        });
      }
      storedFilesBySlug.set(skill.slug, storedInputs);
    }

    await this.tx.inWriteTx(async () => {
      const now = this.clock.now();

      for (const skill of fetched.skills) {
        const parsed = parseSkillMarkdown(skill.rawSkillMd);
        const fm = parsed.frontmatter;
        const description =
          typeof fm.description === "string" && fm.description.trim().length > 0
            ? fm.description.trim()
            : `${skill.slug} 스킬`;
        const title =
          typeof fm.title === "string" && fm.title.trim().length > 0 ? fm.title.trim() : skill.slug;

        const fileSet = new Set(skill.files.map((f) => f.relPath));
        const lint = lintSkillContent({
          slug: skill.slug,
          body: parsed.body,
          availableRelPaths: fileSet,
          description,
        });

        if (lint.errors.length > 0) {
          skippedCount++;
          warnings.push(`[건너뜀:${skill.slug}] ${lint.errors.join("; ")}`);
          continue;
        }
        warnings.push(...lint.warnings.map((w) => `[${skill.slug}] ${w}`));

        const canonicalKey = CatalogItem.buildCanonicalKey("skill", skill.slug);
        const existing = await this.itemRepo.findByCanonicalKey(canonicalKey);
        const sourceOrigin = source.slug === "haekii-official" ? "official" : "external";
        // 사내 Git 저장소에서 관리하는 동일 슬러그 스킬은 외부/공식 피드가 덮어쓰지 않는다(사내 우선 Override).
        if (existing && existing.sourceOrigin === "org" && existing.sourceRepoId !== null) {
          skippedCount++;
          warnings.push(`[사내우선:${skill.slug}] 우리 조직 저장소 스킬이 우선 적용 중입니다.`);
          continue;
        }
        const rawRefs = Array.isArray(fm.refs)
          ? fm.refs.filter((r): r is string => typeof r === "string")
          : [];
        const existingLayer1 = await this.ontologyFacade.getEntitiesByKeys(rawRefs);
        const validRefs: EntityRefInput[] = rawRefs
          .filter((r) => existingLayer1.has(r))
          .map((r) => ({ targetEntityKey: r, refField: "refs" }));

        const activation =
          fm.activation && typeof fm.activation === "object"
            ? (fm.activation as Record<string, unknown>)
            : {};

        let catalogItem: CatalogItem;
        if (existing) {
          existing.update(
            {
              title,
              description,
              visibility: source.visibility,
              sourceOrigin,
              audience: coerceAudience(fm.audience),
              runtime: coerceRuntime(fm.runtime),
              autonomy: coerceAutonomy(fm.autonomy),
              tier: coerceTier(fm.tier),
              status: coerceStatus(fm.status),
              activation,
              spec: { frontmatter: fm, sourceCommit: fetched.commitSha },
              contentBody: parsed.body,
            },
            actorId,
            now,
          );
          catalogItem = existing;
        } else {
          catalogItem = CatalogItem.create({
            id: crypto.randomUUID(),
            itemType: "skill",
            slug: skill.slug,
            title,
            description,
            visibility: source.visibility,
            origin: "synced",
            feedSourceId: source.id,
            sourceOrigin,
            audience: coerceAudience(fm.audience),
            runtime: coerceRuntime(fm.runtime),
            autonomy: coerceAutonomy(fm.autonomy),
            tier: coerceTier(fm.tier),
            status: coerceStatus(fm.status),
            version: "0.1.0",
            iconUrl: null,
            homepageUrl: source.repoUrl,
            screenshots: [],
            activation,
            tags: [source.slug],
            spec: { frontmatter: fm, sourceCommit: fetched.commitSha },
            contentBody: parsed.body,
            actorId,
            now,
          });
        }

        await this.itemRepo.save(catalogItem);
        const skillFiles = storedFilesBySlug.get(skill.slug) ?? [];
        await this.itemRepo.replaceSkillFiles(catalogItem.id, skillFiles, now);
        await this.itemRepo.replaceEntityRefs(catalogItem.id, validRefs, now);
        importedCount++;
      }

      source.markSyncSuccess(fetched.commitSha, now);
      await this.feedRepo.save(source);
    });

    return {
      sourceSlug: source.slug,
      commitSha: fetched.commitSha,
      importedCount,
      skippedCount,
      warnings,
    };
  }
}

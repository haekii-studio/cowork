import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { scanSecretsInText } from "../../../../shared/domain/secret-scanner";
import { BusinessException } from "../../../../shared/error/business-exception";
import type { CursorSlice } from "../../../../shared/persistence/cursor";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../../../ontology";
import type {
  CatalogItemDetail,
  CatalogItemSummary,
  CatalogItemType,
  CatalogSearchParams,
  CatalogSkillFileDetail,
} from "../../catalog.facade";
import { CatalogItem } from "../../domain/item/catalog-item";
import {
  CATALOG_ITEM_REPOSITORY_TOKEN,
  type CatalogItemRepository,
  type EntityRefInput,
  type SkillFileInput,
} from "../../domain/item/catalog-item.repository";
import { PluginMcpServer } from "../../domain/item/plugin-mcp-server";
import {
  PLUGIN_PACKAGE_REPOSITORY_TOKEN,
  type PluginPackageRepository,
} from "../../domain/item/plugin-package.repository";
import { PluginSkill } from "../../domain/item/plugin-skill";
import { lintSkillContent, validateMcpSpec } from "../../domain/item/skill-governance.policy";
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
  CATALOG_QUERY_TOKEN,
  type CatalogQuery,
  type RawSkillFileResult,
} from "../catalog.query";
import type { UpsertCatalogItemView } from "../catalog.views";
import type { CreateCatalogItemRequest, UpdateCatalogItemRequest } from "./catalog-item.requests";

@Injectable()
export class CatalogItemService {
  constructor(
    @Inject(CATALOG_ITEM_REPOSITORY_TOKEN) private readonly itemRepo: CatalogItemRepository,
    @Inject(CATALOG_QUERY_TOKEN) private readonly query: CatalogQuery,
    @Inject(ARTIFACT_BLOB_STORAGE_TOKEN) private readonly blobStorage: ArtifactBlobStoragePort,
    @Inject(ONTOLOGY_FACADE_TOKEN) private readonly ontologyFacade: OntologyFacade,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Optional()
    @Inject(PLUGIN_PACKAGE_REPOSITORY_TOKEN)
    private readonly packageRepo?: PluginPackageRepository,
  ) {}

  search(
    params: CatalogSearchParams,
    options?: { publicOnly?: boolean },
  ): Promise<CursorSlice<CatalogItemSummary>> {
    return this.tx.inReadTx(() => this.query.search(params, options));
  }

  async getDetail(
    itemType: CatalogItemType,
    slug: string,
    options?: { publicOnly?: boolean },
  ): Promise<CatalogItemDetail> {
    const canonicalKey = CatalogItem.buildCanonicalKey(itemType, slug.trim().toLowerCase());
    const detail = await this.tx.inReadTx(() =>
      this.query.findDetailByCanonicalKey(canonicalKey, options),
    );
    if (!detail) {
      throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
    }
    return detail;
  }

  async findDetailByCanonicalKey(
    canonicalKey: string,
    options?: { publicOnly?: boolean },
  ): Promise<CatalogItemDetail | null> {
    return this.tx.inReadTx(() => this.query.findDetailByCanonicalKey(canonicalKey, options));
  }

  async getSkillFile(
    slug: string,
    relPath: string,
    options?: { publicOnly?: boolean; itemType?: CatalogItemType },
  ): Promise<CatalogSkillFileDetail> {
    const file = await this.tx.inReadTx(() => this.query.findSkillFile(slug, relPath, options));
    if (!file) {
      throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
    }
    return file;
  }

  async getSkillFileRaw(
    slug: string,
    relPath: string,
    options?: { publicOnly?: boolean; itemType?: CatalogItemType },
  ): Promise<RawSkillFileResult> {
    const file = await this.tx.inReadTx(() => this.query.findSkillFileRaw(slug, relPath, options));
    if (!file) {
      throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
    }
    return file;
  }

  async findSkillFileOrNull(
    slug: string,
    relPath: string,
    options?: { publicOnly?: boolean; itemType?: CatalogItemType },
  ): Promise<CatalogSkillFileDetail | null> {
    return this.tx.inReadTx(() => this.query.findSkillFile(slug, relPath, options));
  }

  listApprovedMcps(options?: { publicOnly?: boolean }): Promise<CatalogItemDetail[]> {
    return this.tx.inReadTx(() => this.query.listApprovedMcps(options));
  }

  listBundles(options?: { publicOnly?: boolean }): Promise<CatalogItemSummary[]> {
    return this.tx.inReadTx(() => this.query.listBundles(options));
  }

  listPublicVerifiedSkills(): Promise<CatalogItemSummary[]> {
    return this.tx.inReadTx(() => this.query.listPublicVerifiedSkills());
  }

  async createItem(
    input: CreateCatalogItemRequest,
    actorId: string | null,
  ): Promise<UpsertCatalogItemView> {
    const slug = input.slug.trim().toLowerCase();
    const canonicalKey = CatalogItem.buildCanonicalKey(input.itemType, slug);

    // 블롭 저장(외부 I/O) 전에 중복·Git 원본 보호 여부를 먼저 확인해 고아 파일을 막습니다.
    const existingBefore = await this.tx.inReadTx(() =>
      this.itemRepo.findByCanonicalKey(canonicalKey),
    );
    if (existingBefore) {
      throw new BusinessException(
        existingBefore.isGitManaged()
          ? CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY
          : CatalogErrorCode.ITEM_ALREADY_EXISTS,
      );
    }

    const { warnings, refs, skillFiles } = await this.validateCatalogInput(
      {
        itemType: input.itemType,
        slug,
        description: input.description,
        spec: input.spec,
        contentBody: input.contentBody,
        refs: input.refs,
        files: input.files,
      },
      slug,
    );

    await this.tx.inWriteTx(async () => {
      const existing = await this.itemRepo.findByCanonicalKey(canonicalKey);
      if (existing) {
        throw new BusinessException(
          existing.isGitManaged()
            ? CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY
            : CatalogErrorCode.ITEM_ALREADY_EXISTS,
        );
      }

      const now = this.clock.now();
      const item = CatalogItem.create({
        id: crypto.randomUUID(),
        itemType: input.itemType,
        slug,
        title: input.title,
        description: input.description,
        visibility: input.visibility,
        origin: "local",
        feedSourceId: null,
        audience: input.audience,
        runtime: input.runtime,
        autonomy: input.autonomy ?? null,
        tier: input.tier ?? null,
        status: input.status,
        version: input.version,
        iconUrl: input.iconUrl ?? null,
        homepageUrl: input.homepageUrl ?? null,
        screenshots: input.screenshots ?? [],
        activation: input.activation ?? {},
        tags: input.tags ?? [],
        spec: input.spec ?? {},
        contentBody: input.contentBody ?? null,
        actorId,
        now,
      });

      await this.itemRepo.save(item);
      await this.itemRepo.replaceSkillFiles(item.id, skillFiles, now);
      await this.itemRepo.replaceEntityRefs(item.id, refs, now);
      await this.syncPackageRecords(item, skillFiles, now);

      if (input.itemType === "bundle" && input.bundleMemberKeys) {
        await this.syncBundleMembers(item.id, input.bundleMemberKeys);
      }
    });

    const detail = await this.getDetail(input.itemType, slug);
    return { item: detail, warnings };
  }

  async updateItem(
    itemType: CatalogItemType,
    slug: string,
    patch: UpdateCatalogItemRequest,
    actorId: string | null,
  ): Promise<UpsertCatalogItemView> {
    const normalizedSlug = slug.trim().toLowerCase();
    const canonicalKey = CatalogItem.buildCanonicalKey(itemType, normalizedSlug);
    const current = await this.tx.inReadTx(() => this.itemRepo.findByCanonicalKey(canonicalKey));
    if (!current) {
      throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
    }

    const { warnings, refs, skillFiles } = await this.validateCatalogInput(
      {
        itemType,
        slug: normalizedSlug,
        description: patch.description ?? current.description,
        spec: patch.spec ?? (current.spec as Record<string, unknown>),
        contentBody: patch.contentBody !== undefined ? patch.contentBody : current.contentBody,
        refs: patch.refs,
        files: patch.files,
      },
      normalizedSlug,
    );

    await this.tx.inWriteTx(async () => {
      const now = this.clock.now();
      current.update(
        {
          title: patch.title,
          description: patch.description,
          visibility: patch.visibility,
          audience: patch.audience,
          runtime: patch.runtime,
          autonomy: patch.autonomy,
          tier: patch.tier,
          status: patch.status,
          version: patch.version,
          iconUrl: patch.iconUrl,
          homepageUrl: patch.homepageUrl,
          screenshots: patch.screenshots,
          activation: patch.activation,
          tags: patch.tags,
          spec: patch.spec,
          contentBody: patch.contentBody,
        },
        actorId,
        now,
      );

      await this.itemRepo.save(current);
      if (patch.files !== undefined) {
        await this.itemRepo.replaceSkillFiles(current.id, skillFiles, now);
      }
      await this.syncPackageRecords(current, patch.files !== undefined ? skillFiles : undefined, now);
      if (patch.refs !== undefined || patch.spec !== undefined) {
        await this.itemRepo.replaceEntityRefs(current.id, refs, now);
      }
      if (itemType === "bundle" && patch.bundleMemberKeys !== undefined) {
        await this.syncBundleMembers(current.id, patch.bundleMemberKeys);
      }
    });

    const detail = await this.getDetail(itemType, normalizedSlug);
    return { item: detail, warnings };
  }

  async deleteItem(
    itemType: CatalogItemType,
    slug: string,
    actorId: string | null,
  ): Promise<void> {
    const canonicalKey = CatalogItem.buildCanonicalKey(itemType, slug.trim().toLowerCase());
    await this.tx.inWriteTx(async () => {
      const existing = await this.itemRepo.findByCanonicalKey(canonicalKey);
      if (!existing) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      existing.softDelete(actorId, this.clock.now());
      await this.itemRepo.save(existing);
    });
  }

  private async validateCatalogInput(
    input: {
      itemType: CatalogItemType;
      slug: string;
      description: string;
      spec?: Record<string, unknown>;
      contentBody?: string | null;
      refs?: string[];
      files?: IncomingSkillFilePayload[];
    },
    slug: string,
  ): Promise<{
    warnings: string[];
    refs: EntityRefInput[];
    skillFiles: SkillFileInput[];
  }> {
    const warnings: string[] = [];
    const refs: EntityRefInput[] = [];
    const preparedFiles = prepareSkillFilePayloads(input.files ?? [], `${input.itemType}.${slug}`);
    const skillFiles: SkillFileInput[] = [];
    for (const file of preparedFiles) {
      const stored = await this.blobStorage.putBlob(file.buffer);
      skillFiles.push({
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

    if (input.itemType === "guide") {
      if (!input.contentBody || input.contentBody.trim().length < 10) {
        throw new BusinessException(
          CatalogErrorCode.GOVERNANCE_VIOLATION,
          "가이드 본문(contentBody)은 10자 이상 작성해야 합니다.",
          [{ field: "contentBody", message: "가이드 마크다운 본문을 입력하세요." }],
        );
      }
      const secretFindings = scanSecretsInText(input.contentBody);
      if (secretFindings.length > 0) {
        throw new BusinessException(
          CatalogErrorCode.GOVERNANCE_VIOLATION,
          secretFindings[0]?.message ?? "실물 시크릿 패턴이 감지되었습니다.",
          secretFindings.map((f) => ({ field: "contentBody", message: f.message })),
        );
      }
      for (const refKey of input.refs ?? []) {
        refs.push({ targetEntityKey: refKey, refField: "refs" });
      }
    } else if (input.itemType === "skill") {
      const existingDescriptions = await this.tx.inReadTx(() => this.query.listSkillDescriptions());
      const lint = lintSkillContent({
        slug,
        body: input.contentBody ?? "",
        availableRelPaths: new Set(skillFiles.map((f) => f.relPath)),
        existingDescriptions,
        description: input.description,
      });
      if (lint.errors.length > 0) {
        throw new BusinessException(
          CatalogErrorCode.GOVERNANCE_VIOLATION,
          lint.errors[0],
          lint.errors.map((m) => ({ field: "contentBody", message: m })),
        );
      }
      warnings.push(...lint.warnings);
      for (const refKey of input.refs ?? []) {
        refs.push({ targetEntityKey: refKey, refField: "refs" });
      }
    } else if (input.itemType === "mcp") {
      const { envRefs, layer1Refs } = validateMcpSpec(input.spec ?? {});
      for (const envRef of envRefs) {
        const attrs = await this.ontologyFacade.getEntityAttributesByKey(envRef.secret_ref);
        if (!attrs) {
          throw new BusinessException(
            CatalogErrorCode.INVALID_LAYER1_REFERENCE,
            `MCP env_refs.secret_ref '${envRef.secret_ref}'가 레이어 1에 존재하지 않습니다.`,
          );
        }
        if (attrs.env !== envRef.env) {
          throw new BusinessException(
            CatalogErrorCode.INVALID_LAYER1_REFERENCE,
            `환경변수 '${envRef.env}'가 ${envRef.secret_ref}의 '${String(attrs.env)}'와 일치하지 않습니다.`,
          );
        }
        refs.push({ targetEntityKey: envRef.secret_ref, refField: `env_refs.${envRef.env}` });
      }
      for (const refKey of [...layer1Refs, ...(input.refs ?? [])]) {
        refs.push({ targetEntityKey: refKey, refField: "refs" });
      }
    } else if (input.itemType === "bundle" || input.itemType === "app") {
      for (const refKey of input.refs ?? []) {
        refs.push({ targetEntityKey: refKey, refField: "refs" });
      }
    }

    const uniqueRefKeys = [...new Set(refs.map((r) => r.targetEntityKey))];
    if (uniqueRefKeys.length > 0) {
      const found = await this.ontologyFacade.getEntitiesByKeys(uniqueRefKeys);
      const missing = uniqueRefKeys.filter((k) => !found.has(k));
      if (missing.length > 0) {
        throw new BusinessException(
          CatalogErrorCode.INVALID_LAYER1_REFERENCE,
          `존재하지 않는 레이어 1 참조: ${missing.join(", ")}`,
        );
      }
    }

    const dedupedRefs: EntityRefInput[] = [];
    const seen = new Set<string>();
    for (const ref of refs) {
      const key = `${ref.targetEntityKey}|${ref.refField}`;
      if (!seen.has(key)) {
        seen.add(key);
        dedupedRefs.push(ref);
      }
    }

    return { warnings, refs: dedupedRefs, skillFiles };
  }

  private async syncPackageRecords(
    item: CatalogItem,
    files: ReadonlyArray<SkillFileInput> | undefined,
    now: Date,
  ): Promise<void> {
    if (!this.packageRepo) return;

    if (item.itemType === "skill" || item.itemType === "guide" || item.itemType === "app") {
      const body = item.contentBody ?? "";
      const existing = await this.packageRepo.findSkill(item.id, item.slug);
      const hasFiles = files !== undefined && files.length > 0;
      if (existing || body.trim() || hasFiles) {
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
    }

    if (item.itemType === "mcp" && typeof item.spec.url === "string") {
      const mcpUrl = item.spec.url.trim();
      const rawTransport =
        typeof item.spec.transport === "string" ? item.spec.transport.trim().toLowerCase() : "http";
      if (mcpUrl && /^https?:\/\//i.test(mcpUrl) && (rawTransport === "http" || rawTransport === "sse")) {
        const headers: Record<string, string> = {};
        if (item.spec.headers && typeof item.spec.headers === "object" && !Array.isArray(item.spec.headers)) {
          for (const [k, v] of Object.entries(item.spec.headers as Record<string, unknown>)) {
            if (typeof v === "string" && k.trim()) headers[k] = v;
          }
        }
        const existing = await this.packageRepo.findMcpServer(item.id, "default");
        if (existing) {
          existing.updateConfig({ title: item.title, transport: rawTransport, mcpUrl, headers }, now);
          await this.packageRepo.saveMcpServer(existing);
        } else {
          const created = PluginMcpServer.create({
            id: crypto.randomUUID(),
            pluginItemId: item.id,
            serverKey: "default",
            title: item.title,
            transport: rawTransport,
            mcpUrl,
            headers,
            now,
          });
          await this.packageRepo.saveMcpServer(created);
        }
      }
    }
  }

  private async syncBundleMembers(
    bundleItemId: string,
    memberCanonicalKeys: ReadonlyArray<string>,
  ): Promise<void> {
    const idMap = await this.itemRepo.findIdMapByCanonicalKeys(memberCanonicalKeys);
    const missing = memberCanonicalKeys.filter((k) => !idMap.has(k));
    if (missing.length > 0) {
      throw new BusinessException(
        CatalogErrorCode.ITEM_NOT_FOUND,
        `번들 구성 항목을 찾을 수 없습니다: ${missing.join(", ")}`,
      );
    }
    const ids = [...new Set(memberCanonicalKeys.map((k) => idMap.get(k)!))];
    await this.itemRepo.replaceBundleMembers(bundleItemId, ids);
  }
}

import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { scanSecretsInText } from "../../../../shared/domain/secret-scanner";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
  type ProvisionedOAuthClient,
  type UserSummary,
} from "../../../identity";
import type {
  CatalogItemType,
  CatalogSkillFileDetail,
  PluginCapability,
  PluginConnectedAgentSummary,
  PluginCreatorSummary,
  PluginInstallStatus,
  ResolvedPluginInfo,
} from "../../catalog.facade";
import { PLUGIN_AGENT_REGISTRY_TOKEN } from "../../catalog.facade";
import { AppInstallation } from "../../domain/app/app-installation";
import type { AppCapability, AppManifest } from "../../domain/app/app-manifest";
import { APP_REPOSITORY_TOKEN, type AppRepository } from "../../domain/app/app.repository";
import { normalizeAndValidateRelPath } from "../../domain/delivery/context-delivery.policy";
import type { CatalogItem } from "../../domain/item/catalog-item";
import {
  CATALOG_ITEM_REPOSITORY_TOKEN,
  type CatalogItemRepository,
  type SkillFileInput,
} from "../../domain/item/catalog-item.repository";
import { sha256Hex } from "../../domain/item/skill-governance.policy";
import {
  ARTIFACT_BLOB_STORAGE_TOKEN,
  type ArtifactBlobStoragePort,
} from "../../domain/storage/artifact-blob-storage.port";
import {
  prepareSkillFilePayloads,
  type IncomingSkillFilePayload,
} from "../../domain/storage/skill-file-payload.policy";
import type { PluginAgentRegistry } from "../../plugin-agent.registry";
import { CatalogErrorCode } from "../catalog.error-code";
import {
  CATALOG_QUERY_TOKEN,
  type CatalogQuery,
  type RawSkillFileResult,
} from "../catalog.query";
import type {
  InstallPluginRequest,
  ListPluginsQuery,
  UpdatePluginRequest,
  UpsertPluginSkillFileRequest,
} from "./plugin.requests";
import type {
  InstalledPluginResultView,
  PluginAccountSummaryView,
  PluginBundleMemberView,
  PluginConnectionSummaryView,
  PluginDetailView,
  PluginListView,
  PluginSkillFilesView,
  PluginSummaryView,
} from "./plugin.views";

/**
 * 레이어 2 카탈로그(앱·MCP·스킬·가이드·번들)를 단일 '플러그인' 개념으로 조회·수정하고
 * 워크스페이스 설치(app_installations scope='org'), 스킬 파일 관리, 승인/OAuth 프로비저닝을 담당합니다.
 */
@Injectable()
export class PluginService {
  private static readonly SLUG_TYPE_PRIORITY: ReadonlyArray<CatalogItemType> = [
    "app",
    "mcp",
    "skill",
    "guide",
    "bundle",
  ];
  private static readonly SKILL_DOC_PATH = "SKILL.md";

  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(CATALOG_ITEM_REPOSITORY_TOKEN)
    private readonly itemRepo: CatalogItemRepository,
    @Inject(APP_REPOSITORY_TOKEN)
    private readonly appRepo: AppRepository,
    @Inject(CATALOG_QUERY_TOKEN)
    private readonly catalogQuery: CatalogQuery,
    @Inject(IDENTITY_FACADE_TOKEN)
    private readonly identityFacade: IdentityFacade,
    @Inject(AUDIT_FACADE_TOKEN)
    private readonly auditFacade: AuditFacade,
    @Optional()
    @Inject(PLUGIN_AGENT_REGISTRY_TOKEN)
    private readonly pluginAgentRegistry?: PluginAgentRegistry,
    @Optional()
    @Inject(ARTIFACT_BLOB_STORAGE_TOKEN)
    private readonly blobStorage?: ArtifactBlobStoragePort,
  ) {}

  async listPlugins(principal: AuthPrincipal, query: ListPluginsQuery): Promise<PluginListView> {
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);
    const canApprove = PluginService.canApproveApps(principal);

    const [items, appRecords, orgInstalls, favorites, skillFileItemIds, bundleMemberships] =
      await this.tx.inReadTx(() =>
        Promise.all([
          this.itemRepo.listAllActive(),
          this.appRepo.listAllApps(),
          this.appRepo.listOrgInstallations(),
          this.appRepo.listFavoritesForUser(principal.userId),
          this.catalogQuery.listItemIdsWithSkillFiles(),
          this.catalogQuery.listActiveBundleMemberships(),
        ]),
      );

    const manifestByItemId = new Map<string, AppManifest>();
    for (const rec of appRecords) {
      manifestByItemId.set(rec.item.id, rec.manifest);
    }
    const orgInstalledSet = new Set(orgInstalls.map((i) => i.catalogItemId));
    const favSet = new Set(favorites.map((f) => f.catalogItemId));
    const hasSkillFileSet = new Set(skillFileItemIds);
    const bundledMemberIdSet = new Set<string>();
    const memberCountByBundleId = new Map<string, number>();
    for (const membership of bundleMemberships) {
      bundledMemberIdSet.add(membership.memberItemId);
      memberCountByBundleId.set(
        membership.bundleItemId,
        (memberCountByBundleId.get(membership.bundleItemId) ?? 0) + 1,
      );
    }

    let pendingApprovalCount = 0;
    if (canApprove) {
      for (const rec of appRecords) {
        if (
          rec.manifest.approvalStatus === "pending_install" ||
          rec.manifest.approvalStatus === "pending_reapproval"
        ) {
          pendingApprovalCount++;
        }
      }
    }

    const accessibleEntries: Array<{ summary: PluginSummaryView; isBundledChild: boolean }> = [];
    for (const item of items) {
      const manifest = item.itemType === "app" ? (manifestByItemId.get(item.id) ?? null) : null;
      if (item.itemType === "app" && manifest) {
        if (!canApprove && !manifest.isAccessibleTo(principal.role, userRoleIds)) {
          continue;
        }
      }
      // 번들에 묶인 스킬·가이드는 최상위 목록에서 숨기되, app·mcp 독립 설치 단위는 항상 노출합니다.
      const isBundledChild =
        (item.itemType === "skill" || item.itemType === "guide") &&
        bundledMemberIdSet.has(item.id);
      const memberCount =
        item.itemType === "bundle" ? (memberCountByBundleId.get(item.id) ?? 0) : 0;
      accessibleEntries.push({
        summary: PluginService.toSummaryView(
          item,
          manifest,
          orgInstalledSet.has(item.id),
          favSet.has(item.id),
          hasSkillFileSet.has(item.id),
          memberCount,
        ),
        isBundledChild,
      });
    }

    const topLevelEntries = accessibleEntries.filter((entry) => !entry.isBundledChild);
    const counts = {
      all: topLevelEntries.length,
      installed: topLevelEntries.filter((entry) => entry.summary.installed).length,
    };

    const keyword = query.q?.trim().toLowerCase() ?? "";
    // 검색어를 직접 입력한 경우에는 하위 호환을 위해 번들 소속 스킬·가이드도 함께 검색합니다.
    const candidateEntries = keyword ? accessibleEntries : topLevelEntries;
    const filtered = candidateEntries
      .map((entry) => entry.summary)
      .filter((p) => {
        if (query.tab === "installed" && !p.installed) return false;
        if (query.category !== "all" && p.category !== query.category) return false;
        if (query.capability !== "all" && !p.capabilities.includes(query.capability)) return false;
        if (query.source !== "all" && p.sourceOrigin !== query.source) return false;
        if (keyword) {
          const haystack = [p.title, p.description, p.slug, p.canonicalKey, ...p.tags]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(keyword)) return false;
        }
        return true;
      });

    const featured =
      filtered.length === 0
        ? null
        : (filtered.find((p) => p.isFeatured) ?? (query.tab === "browse" ? filtered[0]! : null));

    return {
      featured,
      items: filtered,
      pendingApprovalCount,
      counts,
    };
  }

  async getPluginDetail(
    principal: AuthPrincipal,
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<PluginDetailView> {
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);

    const { item, manifest, orgInstalled, favorited, catalogDetail, skillFileItemIds } =
      await this.tx.inReadTx(async () => {
        const resolved = await this.resolveItemAndManifest(slug, itemType);
        if (!resolved) {
          throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
        }
        const [install, favorites, detail, memberSkillFileIds] = await Promise.all([
          this.appRepo.findInstallation({
            catalogItemId: resolved.item.id,
            scope: "org",
            userId: null,
          }),
          this.appRepo.listFavoritesForUser(principal.userId),
          this.catalogQuery.findDetailByCanonicalKey(resolved.item.canonicalKey),
          this.fetchSkillFileItemIdSet(resolved.item.itemType),
        ]);
        return {
          item: resolved.item,
          manifest: resolved.manifest,
          orgInstalled: install !== null,
          favorited: favorites.some((f) => f.catalogItemId === resolved.item.id),
          catalogDetail: detail,
          skillFileItemIds: memberSkillFileIds,
        };
      });

    const canApprove = PluginService.canApproveApps(principal);
    if (
      item.itemType === "app" &&
      manifest &&
      !canApprove &&
      !manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    const [connectedAgents, creator] = await Promise.all([
      this.pluginAgentRegistry ? this.pluginAgentRegistry.collect(item.canonicalKey) : [],
      this.resolveCreatorSummary(item.createdBy),
    ]);

    return PluginService.toDetailView(
      item,
      manifest,
      orgInstalled,
      favorited,
      catalogDetail,
      connectedAgents,
      creator,
      skillFileItemIds,
    );
  }

  async updatePlugin(
    principal: AuthPrincipal,
    slug: string,
    body: UpdatePluginRequest,
  ): Promise<InstalledPluginResultView> {
    const now = this.clock.now();
    const normalizedContentBody =
      body.contentBody !== undefined ? (body.contentBody?.replace(/\r\n/g, "\n") ?? null) : undefined;
    if (normalizedContentBody) {
      PluginService.assertNoSecrets(normalizedContentBody, "contentBody");
    }

    const storedFiles =
      body.files !== undefined
        ? await this.prepareAndStoreSkillFiles(body.files, `plugin.${slug.trim().toLowerCase()}`)
        : undefined;

    const writeResult = await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, body.itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const { item, manifest } = resolved;

      const nextContentBody =
        normalizedContentBody !== undefined ? normalizedContentBody : item.contentBody;
      const nextTokenEstimate =
        normalizedContentBody !== undefined
          ? normalizedContentBody?.trim()
            ? Math.max(1, Math.ceil(normalizedContentBody.length / 4))
            : null
          : undefined;

      let provisioned: ProvisionedOAuthClient | null = null;

      if (item.itemType === "app" && manifest) {
        const previousClientId = manifest.oauthClientId;
        const nextMcpUrl = body.mcpUrl !== undefined ? body.mcpUrl : manifest.mcpUrl;
        const existingFiles =
          storedFiles !== undefined
            ? storedFiles
            : ((await this.catalogQuery.findDetailByCanonicalKey(item.canonicalKey))?.files ?? []);
        const hasSkillData = Boolean(nextContentBody?.trim()) || existingFiles.length > 0;
        const nextCapabilities = PluginService.resolveNextAppCapabilities({
          requested: body.capabilities,
          existing: manifest.capabilities,
          mcpUrl: nextMcpUrl,
          hasSkillData,
        });

        manifest.update(
          {
            launchUrl: body.launchUrl,
            adminUrl: body.adminUrl,
            mcpUrl: body.mcpUrl,
            allowedOrigins: body.allowedOrigins,
            authMode: body.authMode,
            capabilities: nextCapabilities,
            requestedScopes: body.requestedScopes,
            browserPermissions: body.browserPermissions,
            allowedGroupIds: body.allowedRoleIds,
          },
          now,
        );

        item.update(
          {
            title: body.title,
            description: body.description,
            visibility: body.visibility,
            version: body.version,
            iconUrl: body.iconUrl,
            homepageUrl: body.homepageUrl,
            screenshots: body.screenshots,
            tags: body.tags,
            contentBody: normalizedContentBody,
            contextTokenEstimate: nextTokenEstimate,
            spec: {
              ...item.spec,
              launchUrl: manifest.launchUrl,
              adminUrl: manifest.adminUrl,
              mcpUrl: manifest.mcpUrl,
              authMode: manifest.authMode,
              capabilities: [...manifest.capabilities],
              ...(body.redirectUris !== undefined ? { redirectUris: body.redirectUris } : {}),
            },
          },
          principal.userId,
          now,
        );

        if (manifest.authMode === "oauth") {
          const redirectUris =
            body.redirectUris ??
            (Array.isArray(item.spec.redirectUris)
              ? item.spec.redirectUris.filter((u): u is string => typeof u === "string")
              : []);
          if (!manifest.oauthClientId) {
            provisioned = await this.identityFacade.provisionOAuthClient({
              appSlug: item.slug,
              name: item.title,
              redirectUris,
              allowedOrigins: manifest.allowedOrigins,
              allowedScopes: manifest.requestedScopes,
            });
            manifest.bindOAuthClient(provisioned.clientId, now);
          } else {
            await this.identityFacade.syncOAuthClient({
              clientId: manifest.oauthClientId,
              name: item.title,
              redirectUris,
              allowedOrigins: manifest.allowedOrigins,
              allowedScopes: manifest.requestedScopes,
              isActive: true,
            });
          }
        } else if (previousClientId) {
          await this.identityFacade.syncOAuthClient({
            clientId: previousClientId,
            name: item.title,
            redirectUris: [],
            allowedOrigins: [],
            allowedScopes: [],
            isActive: false,
          });
        }

        await this.itemRepo.save(item);
        await this.appRepo.saveManifest(manifest);
      } else {
        const nextSpec =
          body.mcpUrl !== undefined && item.itemType === "mcp"
            ? { ...item.spec, url: body.mcpUrl }
            : undefined;
        item.update(
          {
            title: body.title,
            description: body.description,
            visibility: body.visibility,
            version: body.version,
            iconUrl: body.iconUrl,
            homepageUrl: body.homepageUrl,
            screenshots: body.screenshots,
            tags: body.tags,
            contentBody: normalizedContentBody,
            contextTokenEstimate: nextTokenEstimate,
            spec: nextSpec,
          },
          principal.userId,
          now,
        );
        await this.itemRepo.save(item);
      }

      if (storedFiles !== undefined) {
        await this.itemRepo.replaceSkillFiles(item.id, storedFiles, now);
      }

      const [install, favorites, detail, skillFileItemIds] = await Promise.all([
        this.appRepo.findInstallation({
          catalogItemId: item.id,
          scope: "org",
          userId: null,
        }),
        this.appRepo.listFavoritesForUser(principal.userId),
        this.catalogQuery.findDetailByCanonicalKey(item.canonicalKey),
        this.fetchSkillFileItemIdSet(item.itemType),
      ]);

      return {
        item,
        manifest,
        orgInstalled: install !== null,
        favorited: favorites.some((f) => f.catalogItemId === item.id),
        detail,
        skillFileItemIds,
        oauthCredentials: provisioned
          ? {
              clientId: provisioned.clientId,
              clientSecret: provisioned.clientSecret,
            }
          : null,
      };
    });

    const [connectedAgents, creator] = await Promise.all([
      this.pluginAgentRegistry
        ? this.pluginAgentRegistry.collect(writeResult.item.canonicalKey)
        : [],
      this.resolveCreatorSummary(writeResult.item.createdBy),
    ]);

    const plugin = PluginService.toDetailView(
      writeResult.item,
      writeResult.manifest,
      writeResult.orgInstalled,
      writeResult.favorited,
      writeResult.detail,
      connectedAgents,
      creator,
      writeResult.skillFileItemIds,
    );

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: plugin.slug,
      action: "plugin.updated",
      targetType: "plugin",
      targetId: plugin.id,
      metadata: {
        itemType: plugin.itemType,
        canonicalKey: plugin.canonicalKey,
        capabilities: plugin.capabilities,
        browserPermissions: plugin.browserPermissions,
      },
    });

    return {
      plugin,
      oauthCredentials: writeResult.oauthCredentials,
    };
  }

  async getPluginSkillFiles(
    principal: AuthPrincipal,
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<PluginSkillFilesView> {
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);
    const { item, manifest, detail } = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const found = await this.catalogQuery.findDetailByCanonicalKey(resolved.item.canonicalKey);
      return { item: resolved.item, manifest: resolved.manifest, detail: found };
    });

    if (
      item.itemType === "app" &&
      manifest &&
      !PluginService.canApproveApps(principal) &&
      !manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    return {
      slug: item.slug,
      itemType: item.itemType,
      contentBody: item.contentBody,
      files: detail?.files ?? [],
    };
  }

  async getPluginSkillFile(
    principal: AuthPrincipal,
    slug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ): Promise<CatalogSkillFileDetail> {
    const normalizedPath = PluginService.normalizeSkillPath(relPath);
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);

    const { item, manifest, file } = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const foundFile =
        normalizedPath === PluginService.SKILL_DOC_PATH
          ? null
          : await this.catalogQuery.findSkillFile(resolved.item.slug, normalizedPath, {
              itemType: resolved.item.itemType,
            });
      return { item: resolved.item, manifest: resolved.manifest, file: foundFile };
    });

    if (
      item.itemType === "app" &&
      manifest &&
      !PluginService.canApproveApps(principal) &&
      !manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    if (normalizedPath === PluginService.SKILL_DOC_PATH) {
      return PluginService.buildSkillDocFileDetail(item);
    }
    if (!file) {
      throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
    }
    return file;
  }

  async getPluginSkillFileRaw(
    principal: AuthPrincipal,
    slug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ): Promise<RawSkillFileResult> {
    const normalizedPath = PluginService.normalizeSkillPath(relPath);
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);

    const { item, manifest, file } = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const foundFile =
        normalizedPath === PluginService.SKILL_DOC_PATH
          ? null
          : await this.catalogQuery.findSkillFileRaw(resolved.item.slug, normalizedPath, {
              itemType: resolved.item.itemType,
            });
      return { item: resolved.item, manifest: resolved.manifest, file: foundFile };
    });

    if (
      item.itemType === "app" &&
      manifest &&
      !PluginService.canApproveApps(principal) &&
      !manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    if (normalizedPath === PluginService.SKILL_DOC_PATH) {
      const text = item.contentBody ?? "";
      const buffer = Buffer.from(text, "utf8");
      return {
        relPath: PluginService.SKILL_DOC_PATH,
        mimeType: "text/markdown; charset=utf-8",
        sizeBytes: buffer.length,
        isBinary: false,
        contentHash: sha256Hex(text),
        buffer,
      };
    }

    if (!file) {
      throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
    }
    return file;
  }

  async upsertPluginSkillFile(
    principal: AuthPrincipal,
    slug: string,
    body: UpsertPluginSkillFileRequest,
  ): Promise<CatalogSkillFileDetail> {
    const now = this.clock.now();
    const normalizedPath = PluginService.normalizeSkillPath(body.relPath);

    if (normalizedPath === PluginService.SKILL_DOC_PATH) {
      const rawText =
        typeof body.content === "string"
          ? body.content
          : Buffer.from((body.contentBase64 ?? "").replace(/\s+/g, ""), "base64").toString("utf8");
      const normalizedText = rawText.replace(/\r\n/g, "\n");
      PluginService.assertNoSecrets(normalizedText, PluginService.SKILL_DOC_PATH);

      const updatedItem = await this.tx.inWriteTx(async () => {
        const resolved = await this.resolveItemAndManifest(slug, body.itemType);
        if (!resolved) {
          throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
        }
        const { item, manifest } = resolved;
        if (item.itemType !== "app" && item.itemType !== "skill" && item.itemType !== "guide") {
          throw new BusinessException(
            CatalogErrorCode.GOVERNANCE_VIOLATION,
            "이 플러그인 유형은 SKILL.md 문서를 지원하지 않습니다.",
          );
        }

        let nextSpec: Record<string, unknown> | undefined;
        if (item.itemType === "app" && manifest) {
          const capSet = new Set<AppCapability>(manifest.capabilities);
          if (normalizedText.trim().length > 0) {
            capSet.add("skill");
          }
          manifest.update({ capabilities: Array.from(capSet) }, now);
          await this.appRepo.saveManifest(manifest);
          nextSpec = { ...item.spec, capabilities: [...manifest.capabilities] };
        }

        item.update(
          {
            contentBody: normalizedText,
            contextTokenEstimate: normalizedText.trim()
              ? Math.max(1, Math.ceil(normalizedText.length / 4))
              : null,
            ...(nextSpec ? { spec: nextSpec } : {}),
          },
          principal.userId,
          now,
        );
        await this.itemRepo.save(item);
        return item;
      });

      return PluginService.buildSkillDocFileDetail(updatedItem);
    }

    // 첨부 파일 해시 검증 및 CAS 블롭 저장은 DB 트랜잭션 바깥에서 선행 처리합니다.
    const [storedFile] = await this.prepareAndStoreSkillFiles(
      [
        {
          relPath: normalizedPath,
          content: body.content,
          contentBase64: body.contentBase64,
          mimeType: body.mimeType,
          isBinary: body.isBinary,
          executable: body.executable,
        },
      ],
      `plugin.${slug.trim().toLowerCase()}`,
    );

    const savedDetail = await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, body.itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const { item, manifest } = resolved;
      if (item.itemType !== "app" && item.itemType !== "skill" && item.itemType !== "guide") {
        throw new BusinessException(
          CatalogErrorCode.GOVERNANCE_VIOLATION,
          "이 플러그인 유형은 스킬 참조 파일을 지원하지 않습니다.",
        );
      }

      await this.itemRepo.upsertSkillFile(item.id, storedFile!, now);

      if (item.itemType === "app" && manifest && !manifest.capabilities.includes("skill")) {
        const nextCaps: AppCapability[] = [...manifest.capabilities, "skill"];
        manifest.update({ capabilities: nextCaps }, now);
        item.update(
          { spec: { ...item.spec, capabilities: [...manifest.capabilities] } },
          principal.userId,
          now,
        );
        await this.appRepo.saveManifest(manifest);
        await this.itemRepo.save(item);
      }

      const found = await this.catalogQuery.findSkillFile(item.slug, normalizedPath, {
        itemType: item.itemType,
      });
      if (found) return found;

      return {
        relPath: storedFile!.relPath,
        content: storedFile!.isBinary ? null : storedFile!.content,
        contentHash: storedFile!.contentHash,
        blobSha256: storedFile!.blobSha256,
        mimeType: storedFile!.mimeType,
        sizeBytes: storedFile!.sizeBytes,
        isBinary: storedFile!.isBinary,
        executable: storedFile!.executable,
        lineCount: storedFile!.lineCount,
        downloadUrl: `/api/v1/catalog/skills/${encodeURIComponent(item.slug)}/file/raw?path=${encodeURIComponent(storedFile!.relPath)}${item.itemType === "app" ? "&itemType=app" : ""}`,
        updatedAt: now.toISOString(),
      };
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: slug.trim().toLowerCase(),
      action: "plugin.skill_file_upserted",
      targetType: "plugin",
      targetId: slug.trim().toLowerCase(),
      metadata: { relPath: normalizedPath },
    });

    return savedDetail;
  }

  async deletePluginSkillFile(
    principal: AuthPrincipal,
    slug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ): Promise<void> {
    const now = this.clock.now();
    const normalizedPath = PluginService.normalizeSkillPath(relPath);

    await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const { item } = resolved;

      if (normalizedPath === PluginService.SKILL_DOC_PATH) {
        item.update({ contentBody: null, contextTokenEstimate: null }, principal.userId, now);
        await this.itemRepo.save(item);
        return;
      }

      const deleted = await this.itemRepo.deleteSkillFile(item.id, normalizedPath);
      if (!deleted) {
        throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
      }
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: slug.trim().toLowerCase(),
      action: "plugin.skill_file_deleted",
      targetType: "plugin",
      targetId: slug.trim().toLowerCase(),
      metadata: { relPath: normalizedPath },
    });
  }

  async installPlugin(
    principal: AuthPrincipal,
    slug: string,
    body: InstallPluginRequest,
  ): Promise<InstalledPluginResultView> {
    const now = this.clock.now();

    const result = await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, body.itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const { item, manifest } = resolved;

      let provisioned: ProvisionedOAuthClient | null = null;
      // 앱이 최초 감지(pending_install) 상태이면 설치와 동시에 관리자 승인 및 OAuth 프로비저닝을 수행합니다.
      if (item.itemType === "app" && manifest && manifest.approvalStatus === "pending_install") {
        const redirectUris = Array.isArray(item.spec.redirectUris)
          ? item.spec.redirectUris.filter((u): u is string => typeof u === "string")
          : [];
        manifest.approveInstallation(now);
        item.update({ status: "verified" }, principal.userId, now);

        if (manifest.authMode === "oauth") {
          if (!manifest.oauthClientId) {
            provisioned = await this.identityFacade.provisionOAuthClient({
              appSlug: item.slug,
              name: item.title,
              redirectUris,
              allowedOrigins: manifest.allowedOrigins,
              allowedScopes: manifest.requestedScopes,
            });
            manifest.bindOAuthClient(provisioned.clientId, now);
          } else {
            await this.identityFacade.syncOAuthClient({
              clientId: manifest.oauthClientId,
              name: item.title,
              redirectUris,
              allowedOrigins: manifest.allowedOrigins,
              allowedScopes: manifest.requestedScopes,
              isActive: true,
            });
          }
        }

        await this.itemRepo.save(item);
        await this.appRepo.saveManifest(manifest);
      }

      const existingInstall = await this.appRepo.findInstallation({
        catalogItemId: item.id,
        scope: "org",
        userId: null,
      });
      if (existingInstall) {
        if (body.pinned !== undefined) {
          existingInstall.setPinned(body.pinned);
          await this.appRepo.saveInstallation(existingInstall);
        }
      } else {
        const created = AppInstallation.create({
          id: crypto.randomUUID(),
          catalogItemId: item.id,
          scope: "org",
          userId: null,
          pinned: body.pinned ?? false,
          now,
        });
        await this.appRepo.saveInstallation(created);
      }

      const [favorites, detail, skillFileItemIds] = await Promise.all([
        this.appRepo.listFavoritesForUser(principal.userId),
        this.catalogQuery.findDetailByCanonicalKey(item.canonicalKey),
        this.fetchSkillFileItemIdSet(item.itemType),
      ]);

      return {
        item,
        manifest,
        favorited: favorites.some((f) => f.catalogItemId === item.id),
        detail,
        skillFileItemIds,
        oauthCredentials: provisioned
          ? {
              clientId: provisioned.clientId,
              clientSecret: provisioned.clientSecret,
            }
          : null,
      };
    });

    const [connectedAgents, creator] = await Promise.all([
      this.pluginAgentRegistry
        ? this.pluginAgentRegistry.collect(result.item.canonicalKey)
        : [],
      this.resolveCreatorSummary(result.item.createdBy),
    ]);

    const plugin = PluginService.toDetailView(
      result.item,
      result.manifest,
      true,
      result.favorited,
      result.detail,
      connectedAgents,
      creator,
      result.skillFileItemIds,
    );

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: plugin.slug,
      action: "plugin.installed",
      targetType: "plugin",
      targetId: plugin.id,
      metadata: {
        itemType: plugin.itemType,
        canonicalKey: plugin.canonicalKey,
        pinned: body.pinned ?? false,
      },
    });

    return {
      plugin,
      oauthCredentials: result.oauthCredentials,
    };
  }

  async uninstallPlugin(
    principal: AuthPrincipal,
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<void> {
    const removed = await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      await this.appRepo.deleteInstallation({
        catalogItemId: resolved.item.id,
        scope: "org",
        userId: null,
      });
      return resolved.item;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: removed.slug,
      action: "plugin.uninstalled",
      targetType: "plugin",
      targetId: removed.id,
      metadata: {
        itemType: removed.itemType,
        canonicalKey: removed.canonicalKey,
      },
    });
  }

  async resolvePluginBySlug(
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<ResolvedPluginInfo | null> {
    return this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) return null;
      const [install, detail] = await Promise.all([
        this.appRepo.findInstallation({
          catalogItemId: resolved.item.id,
          scope: "org",
          userId: null,
        }),
        this.catalogQuery.findDetailByCanonicalKey(resolved.item.canonicalKey),
      ]);
      const installed =
        install !== null && resolved.manifest?.approvalStatus !== "pending_install";
      const mcpUrl = PluginService.resolveMcpUrl(resolved.item, resolved.manifest);
      const capabilities = PluginService.resolveCapabilities(resolved.item, resolved.manifest);
      const skillFileCount = detail?.files.length ?? 0;
      const hasSkill =
        resolved.item.itemType === "skill" ||
        resolved.item.itemType === "guide" ||
        capabilities.includes("skill") ||
        Boolean(resolved.item.contentBody?.trim()) ||
        skillFileCount > 0;
      return {
        id: resolved.item.id,
        slug: resolved.item.slug,
        itemType: resolved.item.itemType,
        canonicalKey: resolved.item.canonicalKey,
        title: resolved.item.title,
        description: resolved.item.description,
        launchUrl: resolved.manifest?.launchUrl ?? null,
        homepageUrl: resolved.item.homepageUrl ?? null,
        mcpUrl,
        mcpTransport: mcpUrl ? PluginService.resolveMcpTransport(resolved.item) : null,
        mcpHeaders: mcpUrl ? PluginService.resolveMcpHeaders(resolved.item) : undefined,
        capabilities,
        hasSkill,
        contentBody: resolved.item.contentBody,
        skillFileCount,
        installed,
      };
    });
  }

  private async resolveItemAndManifest(
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<{ item: CatalogItem; manifest: AppManifest | null } | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) return null;

    if (itemType === "app") {
      const appRec = await this.appRepo.findAppBySlug(normalizedSlug);
      return appRec ? { item: appRec.item, manifest: appRec.manifest } : null;
    }

    const candidates = await this.itemRepo.listActiveBySlug(normalizedSlug);
    if (candidates.length === 0) return null;

    let chosen: CatalogItem | undefined;
    if (itemType) {
      chosen = candidates.find((c) => c.itemType === itemType);
    } else {
      for (const preferred of PluginService.SLUG_TYPE_PRIORITY) {
        chosen = candidates.find((c) => c.itemType === preferred);
        if (chosen) break;
      }
      chosen ??= candidates[0];
    }
    if (!chosen) return null;

    if (chosen.itemType === "app") {
      const appRec = await this.appRepo.findAppBySlug(normalizedSlug);
      return { item: appRec?.item ?? chosen, manifest: appRec?.manifest ?? null };
    }
    return { item: chosen, manifest: null };
  }

  private async fetchSkillFileItemIdSet(itemType: CatalogItemType): Promise<Set<string>> {
    if (itemType !== "bundle") return new Set();
    return new Set(await this.catalogQuery.listItemIdsWithSkillFiles());
  }

  private async resolveCreatorSummary(
    createdBy: string | null,
  ): Promise<PluginCreatorSummary | null> {
    if (!createdBy || typeof this.identityFacade.findUsersByIds !== "function") {
      return null;
    }
    const users = await this.identityFacade.findUsersByIds([createdBy]);
    const user = users.get(createdBy);
    return user ? PluginService.toCreatorSummary(user) : null;
  }

  private async prepareAndStoreSkillFiles(
    files: ReadonlyArray<IncomingSkillFilePayload>,
    contextLabel: string,
  ): Promise<SkillFileInput[]> {
    const prepared = prepareSkillFilePayloads(files, contextLabel);
    const storedFiles: SkillFileInput[] = [];
    for (const file of prepared) {
      let blobSha256: string | null = null;
      let content = file.isBinary ? "" : file.buffer.toString("utf8");
      if (this.blobStorage) {
        const stored = await this.blobStorage.putBlob(file.buffer);
        blobSha256 = stored.sha256;
        content = "";
      }
      storedFiles.push({
        relPath: file.relPath,
        content,
        contentHash: file.contentHash,
        blobSha256,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        isBinary: file.isBinary,
        executable: file.executable,
        lineCount: file.lineCount,
      });
    }
    return storedFiles;
  }

  private static normalizeSkillPath(rawPath: string): string {
    const trimmed = rawPath.replace(/\\/g, "/").replace(/^\/+/, "").trim();
    if (trimmed.toLowerCase() === "skill.md") {
      return PluginService.SKILL_DOC_PATH;
    }
    return normalizeAndValidateRelPath(trimmed);
  }

  private static assertNoSecrets(text: string, field: string): void {
    const findings = scanSecretsInText(text);
    if (findings.length > 0) {
      throw new BusinessException(
        CatalogErrorCode.GOVERNANCE_VIOLATION,
        findings[0]?.message ?? "실물 시크릿 패턴이 감지되었습니다.",
        findings.map((f) => ({ field, message: f.message })),
      );
    }
  }

  private static buildSkillDocFileDetail(item: CatalogItem): CatalogSkillFileDetail {
    const content = item.contentBody ?? "";
    return {
      relPath: PluginService.SKILL_DOC_PATH,
      content,
      contentHash: sha256Hex(content),
      blobSha256: null,
      mimeType: "text/markdown; charset=utf-8",
      sizeBytes: Buffer.byteLength(content, "utf8"),
      isBinary: false,
      executable: false,
      lineCount: content.length === 0 ? 0 : content.split("\n").length,
      downloadUrl: `/api/v1/plugins/${encodeURIComponent(item.slug)}/skill/file/raw?path=${encodeURIComponent(PluginService.SKILL_DOC_PATH)}&itemType=${encodeURIComponent(item.itemType)}`,
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  private static resolveNextAppCapabilities(params: {
    requested?: ReadonlyArray<PluginCapability>;
    existing: ReadonlyArray<AppCapability>;
    mcpUrl: string | null;
    hasSkillData: boolean;
  }): AppCapability[] {
    if (params.requested) {
      const capSet = new Set<AppCapability>(params.requested);
      if (params.mcpUrl) capSet.add("mcp");
      return capSet.size > 0 ? Array.from(capSet) : ["ui"];
    }
    const capSet = new Set<AppCapability>(params.existing.length > 0 ? params.existing : ["ui"]);
    if (params.mcpUrl) capSet.add("mcp");
    if (params.hasSkillData) capSet.add("skill");
    return Array.from(capSet);
  }

  private static toCreatorSummary(user: UserSummary): PluginCreatorSummary {
    const emailLocal = user.email ? user.email.split("@")[0] : "";
    return {
      userId: user.id,
      displayName: user.displayName,
      email: user.email,
      handle: emailLocal ? `@${emailLocal}` : null,
      role: user.role,
      title: user.title ?? "",
      avatarMember: user.avatarMember ?? null,
      avatarStyle: user.avatarStyle ?? "3d",
      avatarBgColor: user.avatarBgColor ?? null,
      avatarUrl: user.avatarUrl ?? null,
      avatarDominantColor: user.avatarDominantColor ?? null,
      presenceStatus: user.presenceStatus ?? null,
      statusMessage: user.statusMessage ?? null,
    };
  }

  private static canApproveApps(principal: AuthPrincipal): boolean {
    return (
      principal.role === "owner" ||
      principal.role === "admin" ||
      (principal.permissions ?? []).includes("apps.approve")
    );
  }

  private static resolveCapabilities(
    item: CatalogItem,
    manifest: AppManifest | null,
  ): PluginCapability[] {
    if (item.itemType === "app") {
      return manifest ? ([...manifest.capabilities] as PluginCapability[]) : ["ui"];
    }
    if (item.itemType === "mcp") {
      return ["mcp"];
    }
    return ["skill"];
  }

  private static resolveMcpUrl(item: CatalogItem, manifest: AppManifest | null): string | null {
    if (item.itemType === "app") {
      return manifest?.mcpUrl ?? null;
    }
    if (item.itemType === "mcp" && typeof item.spec.url === "string") {
      const trimmed = item.spec.url.trim();
      return trimmed ? trimmed : null;
    }
    return null;
  }

  private static resolveMcpTransport(item: CatalogItem): "http" | "sse" {
    const raw =
      typeof item.spec.transport === "string" ? item.spec.transport.trim().toLowerCase() : "";
    return raw === "sse" ? "sse" : "http";
  }

  private static resolveMcpHeaders(item: CatalogItem): Record<string, string> | undefined {
    const raw = item.spec.headers;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return undefined;
    }
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "string" && key.trim()) {
        headers[key] = value;
      }
    }
    return Object.keys(headers).length > 0 ? headers : undefined;
  }

  private static resolveInstallState(
    item: CatalogItem,
    manifest: AppManifest | null,
    hasOrgInstall: boolean,
  ): { installed: boolean; installStatus: PluginInstallStatus } {
    if (item.itemType === "app" && manifest) {
      if (manifest.approvalStatus === "pending_install") {
        return { installed: false, installStatus: "pending_install" };
      }
      if (manifest.approvalStatus === "pending_reapproval") {
        return { installed: hasOrgInstall, installStatus: "pending_reapproval" };
      }
    }
    return hasOrgInstall
      ? { installed: true, installStatus: "installed" }
      : { installed: false, installStatus: "not_installed" };
  }

  private static resolveTokenEstimate(item: CatalogItem): number | null {
    if (item.contextTokenEstimate !== null) {
      return item.contextTokenEstimate;
    }
    if (item.contentBody && item.contentBody.length > 0) {
      return Math.max(1, Math.ceil(item.contentBody.length / 4));
    }
    return null;
  }

  private static buildConnectionSummary(
    item: CatalogItem,
    manifest: AppManifest | null,
    installed: boolean,
    installStatus: PluginInstallStatus,
  ): PluginConnectionSummaryView {
    if (item.itemType === "app") {
      const launchHostname = manifest?.launchUrl
        ? PluginService.extractHostname(manifest.launchUrl)
        : null;
      if (installStatus === "pending_install") {
        return {
          connected: false,
          label: "관리자 승인 대기 중",
          detail: launchHostname,
        };
      }
      if (installed && manifest?.authMode === "oauth") {
        return {
          connected: true,
          label: "OAuth 2.0 SSO 연결됨",
          detail: launchHostname,
        };
      }
      if (installed && manifest?.authMode === "none") {
        return {
          connected: true,
          label: "무인증 화면 연결됨",
          detail: launchHostname,
        };
      }
      if (installStatus === "pending_reapproval") {
        return {
          connected: false,
          label: "관리자 승인 대기 중",
          detail: launchHostname,
        };
      }
      return {
        connected: false,
        label: "워크스페이스에 추가되지 않음",
        detail: null,
      };
    }

    if (installed) {
      return {
        connected: true,
        label: "워크스페이스 동기화됨",
        detail:
          item.sourceOrigin === "official" ? "Haekii 공식" : (item.sourcePath ?? item.slug),
      };
    }

    return {
      connected: false,
      label: "워크스페이스에 추가되지 않음",
      detail: null,
    };
  }

  private static buildAccountSummary(
    manifest: AppManifest | null,
    connectionSummary: PluginConnectionSummaryView,
  ): PluginAccountSummaryView {
    return {
      authMode: manifest?.authMode ?? null,
      oauthClientId: manifest?.oauthClientId ?? null,
      requestedScopes: manifest ? [...manifest.requestedScopes] : [],
      connected: connectionSummary.connected && manifest?.authMode === "oauth",
      label: connectionSummary.label,
      detail: connectionSummary.detail,
    };
  }

  private static extractHostname(rawUrl: string): string {
    try {
      return new URL(rawUrl).hostname;
    } catch {
      return rawUrl;
    }
  }

  private static toSummaryView(
    item: CatalogItem,
    manifest: AppManifest | null,
    hasOrgInstall: boolean,
    favorited: boolean,
    hasSkillFiles = false,
    memberCount = 0,
  ): PluginSummaryView {
    const capabilities = PluginService.resolveCapabilities(item, manifest);
    const { installed, installStatus } = PluginService.resolveInstallState(
      item,
      manifest,
      hasOrgInstall,
    );
    const launchUrl = manifest?.launchUrl ?? null;
    const mcpUrl = PluginService.resolveMcpUrl(item, manifest);
    const hasSkill =
      item.itemType === "skill" ||
      item.itemType === "guide" ||
      capabilities.includes("skill") ||
      Boolean(item.contentBody?.trim()) ||
      hasSkillFiles;
    const hasMcp = capabilities.includes("mcp") || Boolean(mcpUrl);

    return {
      id: item.id,
      slug: item.slug,
      itemType: item.itemType,
      canonicalKey: item.canonicalKey,
      title: item.title,
      description: item.description,
      category: item.pluginCategory,
      isFeatured: item.isFeatured,
      sourceOrigin: item.sourceOrigin,
      version: item.version,
      iconUrl: item.iconUrl,
      homepageUrl: item.homepageUrl,
      tags: [...item.tags],
      capabilities,
      contextTokenEstimate: PluginService.resolveTokenEstimate(item),
      memberCount,
      installed,
      installStatus,
      hasUi: capabilities.includes("ui") || Boolean(launchUrl),
      hasSkill,
      hasMcp,
      launchUrl,
      adminUrl: manifest?.adminUrl ?? null,
      mcpUrl,
      authMode: manifest?.authMode ?? null,
      sourceDisconnected: manifest?.sourceDisconnected ?? false,
      sourceDisconnectedReason: manifest?.sourceDisconnectedReason ?? null,
      favorited,
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  private static toDetailView(
    item: CatalogItem,
    manifest: AppManifest | null,
    hasOrgInstall: boolean,
    favorited: boolean,
    detail: {
      refs: Array<{ targetEntityKey: string; refField: string }>;
      files: PluginDetailView["files"];
      bundleMembers: Array<Omit<PluginBundleMemberView, "hasSkillFiles">>;
    } | null,
    connectedAgents: PluginConnectedAgentSummary[] = [],
    creator: PluginCreatorSummary | null = null,
    skillFileItemIds: ReadonlySet<string> = new Set(),
  ): PluginDetailView {
    const files = detail?.files ?? [];
    const bundleMembers: PluginBundleMemberView[] = (detail?.bundleMembers ?? []).map(
      (member) => ({
        ...member,
        hasSkillFiles: skillFileItemIds.has(member.id),
      }),
    );
    const memberCount = item.itemType === "bundle" ? bundleMembers.length : 0;
    const summary = PluginService.toSummaryView(
      item,
      manifest,
      hasOrgInstall,
      favorited,
      files.length > 0,
      memberCount,
    );
    const connectionSummary = PluginService.buildConnectionSummary(
      item,
      manifest,
      summary.installed,
      summary.installStatus,
    );
    const requestedScopes = manifest ? [...manifest.requestedScopes] : [];
    const browserPermissions = manifest ? [...manifest.browserPermissions] : [];
    const allowedRoleIds = manifest ? [...manifest.allowedGroupIds] : [];
    const hasAccount =
      manifest?.authMode === "oauth" ||
      Boolean(manifest?.oauthClientId) ||
      requestedScopes.length > 0;
    const hasPermissions =
      requestedScopes.length > 0 || browserPermissions.length > 0 || allowedRoleIds.length > 0;

    return {
      ...summary,
      visibility: item.visibility,
      runtime: item.runtime,
      status: item.status,
      screenshots: [...item.screenshots],
      contentBody: item.contentBody,
      sourcePath: manifest?.sourcePath ?? item.sourcePath,
      allowedOrigins: manifest ? [...manifest.allowedOrigins] : [],
      oauthClientId: manifest?.oauthClientId ?? null,
      requestedScopes,
      browserPermissions,
      allowedRoleIds,
      pendingManifest: manifest?.pendingManifestJson
        ? structuredClone(manifest.pendingManifestJson)
        : null,
      hasAccount,
      hasPermissions,
      refs: detail?.refs ?? [],
      files,
      bundleMembers,
      connectedAgents,
      creator,
      accountSummary: PluginService.buildAccountSummary(manifest, connectionSummary),
      connectionSummary,
      createdAt: item.createdAt.toISOString(),
    };
  }
}

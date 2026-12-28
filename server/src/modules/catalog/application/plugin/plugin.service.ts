import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
  type ProvisionedOAuthClient,
} from "../../../identity";
import type {
  CatalogItemType,
  PluginCapability,
  PluginInstallStatus,
  ResolvedPluginInfo,
} from "../../catalog.facade";
import { AppInstallation } from "../../domain/app/app-installation";
import type { AppManifest } from "../../domain/app/app-manifest";
import { APP_REPOSITORY_TOKEN, type AppRepository } from "../../domain/app/app.repository";
import type { CatalogItem } from "../../domain/item/catalog-item";
import {
  CATALOG_ITEM_REPOSITORY_TOKEN,
  type CatalogItemRepository,
} from "../../domain/item/catalog-item.repository";
import { CatalogErrorCode } from "../catalog.error-code";
import { CATALOG_QUERY_TOKEN, type CatalogQuery } from "../catalog.query";
import type { InstallPluginRequest, ListPluginsQuery } from "./plugin.requests";
import type {
  InstalledPluginResultView,
  PluginConnectionSummaryView,
  PluginDetailView,
  PluginListView,
  PluginSummaryView,
} from "./plugin.views";

/**
 * 레이어 2 카탈로그(앱·MCP·스킬·가이드·번들)를 단일 '플러그인' 개념으로 조회하고
 * 워크스페이스 설치(app_installations scope='org') 및 승인/OAuth 프로비저닝을 담당합니다.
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
  ) {}

  async listPlugins(principal: AuthPrincipal, query: ListPluginsQuery): Promise<PluginListView> {
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);
    const canApprove = PluginService.canApproveApps(principal);

    const [items, appRecords, orgInstalls, favorites] = await this.tx.inReadTx(() =>
      Promise.all([
        this.itemRepo.listAllActive(),
        this.appRepo.listAllApps(),
        this.appRepo.listOrgInstallations(),
        this.appRepo.listFavoritesForUser(principal.userId),
      ]),
    );

    const manifestByItemId = new Map<string, AppManifest>();
    for (const rec of appRecords) {
      manifestByItemId.set(rec.item.id, rec.manifest);
    }
    const orgInstalledSet = new Set(orgInstalls.map((i) => i.catalogItemId));
    const favSet = new Set(favorites.map((f) => f.catalogItemId));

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

    const accessibleSummaries: PluginSummaryView[] = [];
    for (const item of items) {
      const manifest = item.itemType === "app" ? (manifestByItemId.get(item.id) ?? null) : null;
      if (item.itemType === "app" && manifest) {
        if (!canApprove && !manifest.isAccessibleTo(principal.role, userRoleIds)) {
          continue;
        }
      }
      accessibleSummaries.push(
        PluginService.toSummaryView(
          item,
          manifest,
          orgInstalledSet.has(item.id),
          favSet.has(item.id),
        ),
      );
    }

    const counts = {
      all: accessibleSummaries.length,
      installed: accessibleSummaries.filter((p) => p.installed).length,
    };

    const keyword = query.q?.trim().toLowerCase() ?? "";
    const filtered = accessibleSummaries.filter((p) => {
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

    const { item, manifest, orgInstalled, favorited, catalogDetail } = await this.tx.inReadTx(
      async () => {
        const resolved = await this.resolveItemAndManifest(slug, itemType);
        if (!resolved) {
          throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
        }
        const [install, favorites, detail] = await Promise.all([
          this.appRepo.findInstallation({
            catalogItemId: resolved.item.id,
            scope: "org",
            userId: null,
          }),
          this.appRepo.listFavoritesForUser(principal.userId),
          this.catalogQuery.findDetailByCanonicalKey(resolved.item.canonicalKey),
        ]);
        return {
          item: resolved.item,
          manifest: resolved.manifest,
          orgInstalled: install !== null,
          favorited: favorites.some((f) => f.catalogItemId === resolved.item.id),
          catalogDetail: detail,
        };
      },
    );

    const canApprove = PluginService.canApproveApps(principal);
    if (
      item.itemType === "app" &&
      manifest &&
      !canApprove &&
      !manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    return PluginService.toDetailView(item, manifest, orgInstalled, favorited, catalogDetail);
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

      const [favorites, detail] = await Promise.all([
        this.appRepo.listFavoritesForUser(principal.userId),
        this.catalogQuery.findDetailByCanonicalKey(item.canonicalKey),
      ]);

      return {
        plugin: PluginService.toDetailView(
          item,
          manifest,
          true,
          favorites.some((f) => f.catalogItemId === item.id),
          detail,
        ),
        oauthCredentials: provisioned
          ? {
              clientId: provisioned.clientId,
              clientSecret: provisioned.clientSecret,
            }
          : null,
      };
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: result.plugin.slug,
      action: "plugin.installed",
      targetType: "plugin",
      targetId: result.plugin.id,
      metadata: {
        itemType: result.plugin.itemType,
        canonicalKey: result.plugin.canonicalKey,
        pinned: body.pinned ?? false,
      },
    });

    return result;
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
      const install = await this.appRepo.findInstallation({
        catalogItemId: resolved.item.id,
        scope: "org",
        userId: null,
      });
      const installed =
        install !== null && resolved.manifest?.approvalStatus !== "pending_install";
      const mcpUrl = PluginService.resolveMcpUrl(resolved.item, resolved.manifest);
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
  ): PluginSummaryView {
    const capabilities = PluginService.resolveCapabilities(item, manifest);
    const { installed, installStatus } = PluginService.resolveInstallState(
      item,
      manifest,
      hasOrgInstall,
    );
    const launchUrl = manifest?.launchUrl ?? null;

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
      installed,
      installStatus,
      hasUi: capabilities.includes("ui") || Boolean(launchUrl),
      launchUrl,
      adminUrl: manifest?.adminUrl ?? null,
      mcpUrl: PluginService.resolveMcpUrl(item, manifest),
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
      bundleMembers: PluginDetailView["bundleMembers"];
    } | null,
  ): PluginDetailView {
    const summary = PluginService.toSummaryView(item, manifest, hasOrgInstall, favorited);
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
      requestedScopes: manifest ? [...manifest.requestedScopes] : [],
      allowedRoleIds: manifest ? [...manifest.allowedGroupIds] : [],
      pendingManifest: manifest?.pendingManifestJson
        ? structuredClone(manifest.pendingManifestJson)
        : null,
      refs: detail?.refs ?? [],
      files: detail?.files ?? [],
      bundleMembers: detail?.bundleMembers ?? [],
      connectionSummary: PluginService.buildConnectionSummary(
        item,
        manifest,
        summary.installed,
        summary.installStatus,
      ),
      createdAt: item.createdAt.toISOString(),
    };
  }
}

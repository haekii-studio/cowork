import crypto from "node:crypto";
import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import sharp from "sharp";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import {
  decryptSecret,
  encryptSecret,
  maskSecretHint,
} from "../../../../shared/security/secret-box";
import {
  assertPublicHttpTarget,
  parseAndValidatePublicUrl,
} from "../../../../shared/security/ssrf-guard";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import type { AuthPrincipal } from "../../../identity";
import type { CatalogItemType } from "../../catalog.facade";
import { AppManifest } from "../../domain/app/app-manifest";
import { APP_REPOSITORY_TOKEN, type AppRepository } from "../../domain/app/app.repository";
import { FeedSource } from "../../domain/feed-source/feed-source";
import {
  FEED_SOURCE_REPOSITORY_TOKEN,
  type FeedSourceRepository,
} from "../../domain/feed-source/feed-source.repository";
import {
  detectAppSecurityEscalation,
  extractWebhookPushInfo,
  verifyGitWebhookSignature,
} from "../../domain/git-connection/fellow-app-manifest.policy";
import { GitConnection } from "../../domain/git-connection/git-connection";
import {
  GitConnectionRepo,
  type GitRepoActivationState,
  type GitRepoSyncSummary,
} from "../../domain/git-connection/git-connection-repo";
import {
  GIT_CONNECTION_REPOSITORY_TOKEN,
  type GitConnectionRepository,
} from "../../domain/git-connection/git-connection.repository";
import {
  GIT_HOST_CLIENT_TOKEN,
  type FetchedGitRepoAssets,
  type GitHostClientPort,
} from "../../domain/git-connection/git-host.client.port";
import type { PluginDiagnostic } from "../../domain/git-connection/plugin-diagnostic";
import {
  parsePluginRepoBundle,
  parsePublicIndexManifest,
  type ParsedPluginBundleItem,
} from "../../domain/git-connection/plugin-repo-manifest.policy";
import { CatalogItem } from "../../domain/item/catalog-item";
import {
  CATALOG_ITEM_REPOSITORY_TOKEN,
  type CatalogItemRepository,
  type SkillFileInput,
} from "../../domain/item/catalog-item.repository";
import { PluginMcpServer } from "../../domain/item/plugin-mcp-server";
import {
  PLUGIN_PACKAGE_REPOSITORY_TOKEN,
  type PluginPackageRepository,
} from "../../domain/item/plugin-package.repository";
import { PluginSkill } from "../../domain/item/plugin-skill";
import {
  ARTIFACT_BLOB_STORAGE_TOKEN,
  type ArtifactBlobStoragePort,
} from "../../domain/storage/artifact-blob-storage.port";
import {
  CATALOG_MEDIA_STORAGE_TOKEN,
  type CatalogMediaStoragePort,
} from "../../domain/storage/catalog-media-storage.port";
import { prepareSkillFilePayloads } from "../../domain/storage/skill-file-payload.policy";
import { CatalogErrorCode } from "../catalog.error-code";
import type {
  AddGitRepoRequest,
  CreateGitConnectionRequest,
  CreatePublicSourceRequest,
  UpdateGitConnectionRequest,
  UpdateGitRepoRequest,
  UpdatePublicSourceRequest,
  VerifyGitConnectionRequest,
} from "./git-connection.requests";
import type {
  BuilderSourcesOverviewView,
  CreatedGitConnectionView,
  CreatedPublicPluginSourceView,
  GitConnectionRepoView,
  GitConnectionView,
  PublicPluginSourceView,
  RotatedWebhookSecretView,
  ScanGitConnectionResultView,
  SyncGitRepoResultView,
  SyncPluginResultView,
  SyncPublicSourceResultView,
  VerifyGitConnectionResultView,
  WebhookHandleResultView,
} from "./git-connection.views";

/**
 * ADR-0021 Git 호스팅 1:N 연결, 후보 저장소 스캔, 무토큰 공개 URL·인덱스 구독,
 * 3단 동기화(폴링·웹훅·수동), 슬러그 무중단 인계(Slug Handover), 비밀키 비노출 차단을 총괄합니다.
 */
@Injectable()
export class PluginSyncService {
  private static readonly ERROR_BACKOFF_MIN_SECONDS = 300;
  private static readonly EMPTY_SUMMARY: GitRepoSyncSummary = {
    skills: 0,
    guides: 0,
    apps: 0,
    appsPendingInstall: 0,
    appsPendingReapproval: 0,
    ontology: 0,
  };

  private readonly logger = new Logger(PluginSyncService.name);
  private readonly inFlightRepoIds = new Set<string>();
  private readonly inFlightPublicSlugs = new Set<string>();
  private readonly lastPolledRepoAtMs = new Map<string, number>();
  private readonly lastPolledPublicAtMs = new Map<string, number>();
  private readonly failedStreakByRepo = new Map<string, number>();

  constructor(
    @Inject(GIT_CONNECTION_REPOSITORY_TOKEN)
    private readonly gitRepo: GitConnectionRepository,
    @Inject(FEED_SOURCE_REPOSITORY_TOKEN)
    private readonly feedRepo: FeedSourceRepository,
    @Inject(CATALOG_ITEM_REPOSITORY_TOKEN)
    private readonly itemRepo: CatalogItemRepository,
    @Inject(APP_REPOSITORY_TOKEN)
    private readonly appRepo: AppRepository,
    @Inject(PLUGIN_PACKAGE_REPOSITORY_TOKEN)
    private readonly packageRepo: PluginPackageRepository,
    @Inject(ARTIFACT_BLOB_STORAGE_TOKEN)
    private readonly blobStorage: ArtifactBlobStoragePort,
    @Inject(GIT_HOST_CLIENT_TOKEN)
    private readonly gitHost: GitHostClientPort,
    @Inject(AUDIT_FACADE_TOKEN)
    private readonly auditFacade: AuditFacade,
    @Inject(TX_MANAGER_TOKEN)
    private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN)
    private readonly clock: Clock,
    @Optional()
    @Inject(CATALOG_MEDIA_STORAGE_TOKEN)
    private readonly mediaStorage?: CatalogMediaStoragePort,
  ) {}

  async listSources(): Promise<BuilderSourcesOverviewView> {
    return this.tx.inReadTx(async () => {
      const [connections, publicSources] = await Promise.all([
        this.gitRepo.listAll(),
        this.feedRepo.listAll(),
      ]);
      const connectionViews: GitConnectionView[] = [];
      for (const conn of connections) {
        const repos = await this.gitRepo.listReposByConnectionId(conn.id);
        connectionViews.push(PluginSyncService.toConnectionView(conn, repos));
      }
      return {
        connections: connectionViews,
        publicSources: publicSources.map((s) => PluginSyncService.toPublicSourceView(s)),
      };
    });
  }

  verifyConnection(
    input: VerifyGitConnectionRequest,
  ): Promise<VerifyGitConnectionResultView> {
    const baseUrl = GitConnection.normalizeBaseUrl(input.provider, input.baseUrl);
    return this.gitHost.verifyConnection({
      provider: input.provider,
      authMethod: input.authMethod,
      baseUrl,
      token: input.token,
      allowPrivateNetwork: input.allowPrivateNetwork,
    });
  }

  async createConnection(
    principal: AuthPrincipal,
    input: CreateGitConnectionRequest,
  ): Promise<CreatedGitConnectionView> {
    const baseUrl = GitConnection.normalizeBaseUrl(input.provider, input.baseUrl);
    const verified = await this.gitHost.verifyConnection({
      provider: input.provider,
      authMethod: input.authMethod,
      baseUrl,
      token: input.token,
      allowPrivateNetwork: input.allowPrivateNetwork,
    });
    if (!verified.ok) {
      throw new BusinessException(
        CatalogErrorCode.GIT_VERIFY_FAILED,
        verified.errorMessage ?? "Git 호스팅 연결 검증에 실패했습니다.",
      );
    }

    const now = this.clock.now();
    const webhookSecret = `cw_wh_${crypto.randomBytes(24).toString("hex")}`;
    const conn = GitConnection.create({
      id: crypto.randomUUID(),
      name: input.name,
      provider: input.provider,
      authMethod: input.authMethod,
      baseUrl,
      allowPrivateNetwork: input.allowPrivateNetwork,
      tokenEncrypted: encryptSecret(input.token, PluginSyncService.masterSecret()),
      tokenHint: maskSecretHint(input.token),
      appId: input.appId ?? null,
      installationId: input.installationId ?? null,
      webhookSecretEncrypted: encryptSecret(webhookSecret, PluginSyncService.masterSecret()),
      webhookSecretHint: maskSecretHint(webhookSecret),
      enabled: input.enabled,
      pollIntervalSeconds: input.pollIntervalSeconds,
      verifiedAccount: verified.account,
      verifiedAt: now,
      createdBy: principal.userId,
      now,
    });

    await this.tx.inWriteTx(() => this.gitRepo.save(conn));
    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git_connection.created",
      targetType: "git_connection",
      targetId: conn.id,
      metadata: { provider: conn.provider, baseUrl: conn.baseUrl },
    });

    const view = PluginSyncService.toConnectionView(conn, []);
    return {
      connection: view,
      webhookUrl: view.webhookUrl,
      webhookSecret,
    };
  }

  async updateConnection(
    principal: AuthPrincipal,
    connectionId: string,
    input: UpdateGitConnectionRequest,
  ): Promise<GitConnectionView> {
    const existing = await this.tx.inReadTx(() => this.gitRepo.findById(connectionId));
    if (!existing) {
      throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
    }

    const nextBaseUrl =
      input.baseUrl !== undefined
        ? GitConnection.normalizeBaseUrl(existing.provider, input.baseUrl)
        : existing.baseUrl;
    if (nextBaseUrl !== existing.baseUrl && !input.token) {
      throw new BusinessException(CatalogErrorCode.GIT_BASE_URL_TOKEN_REQUIRED);
    }

    const effectiveToken =
      input.token ?? decryptSecret(existing.tokenEncrypted, PluginSyncService.masterSecret());
    const shouldVerify =
      input.token !== undefined ||
      input.baseUrl !== undefined ||
      input.authMethod !== undefined ||
      input.allowPrivateNetwork !== undefined;

    let verifiedAccount: string | null | undefined;
    if (shouldVerify) {
      const check = await this.gitHost.verifyConnection({
        provider: existing.provider,
        authMethod: input.authMethod ?? existing.authMethod,
        baseUrl: nextBaseUrl,
        token: effectiveToken,
        allowPrivateNetwork: input.allowPrivateNetwork ?? existing.allowPrivateNetwork,
      });
      if (!check.ok) {
        throw new BusinessException(
          CatalogErrorCode.GIT_VERIFY_FAILED,
          check.errorMessage ?? "변경된 Git 호스팅 설정 검증에 실패했습니다.",
        );
      }
      verifiedAccount = check.account;
    }

    const now = this.clock.now();
    existing.updateConfig(
      {
        name: input.name,
        authMethod: input.authMethod,
        baseUrl: nextBaseUrl,
        allowPrivateNetwork: input.allowPrivateNetwork,
        tokenEncrypted: input.token
          ? encryptSecret(input.token, PluginSyncService.masterSecret())
          : undefined,
        tokenHint: input.token ? maskSecretHint(input.token) : undefined,
        appId: input.appId,
        installationId: input.installationId,
        enabled: input.enabled,
        pollIntervalSeconds: input.pollIntervalSeconds,
      },
      now,
    );
    if (shouldVerify) {
      existing.markVerified(verifiedAccount ?? null, now);
    }

    const repos = await this.tx.inWriteTx(async () => {
      await this.gitRepo.save(existing);
      return this.gitRepo.listReposByConnectionId(existing.id);
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git_connection.updated",
      targetType: "git_connection",
      targetId: existing.id,
      metadata: { baseUrl: existing.baseUrl, enabled: existing.enabled },
    });

    return PluginSyncService.toConnectionView(existing, repos);
  }

  async deleteConnection(principal: AuthPrincipal, connectionId: string): Promise<void> {
    const now = this.clock.now();
    const deleted = await this.tx.inWriteTx(async () => {
      const existing = await this.gitRepo.findById(connectionId);
      if (!existing) {
        throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
      }
      const repos = await this.gitRepo.listReposByConnectionId(existing.id);
      for (const repo of repos) {
        await this.markRepoDisconnected(
          repo.id,
          "상위 Git 호스팅 연결이 삭제되어 동기화가 중단되었습니다.",
          now,
        );
      }
      existing.softDelete(now);
      await this.gitRepo.save(existing);
      return existing;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git_connection.deleted",
      targetType: "git_connection",
      targetId: deleted.id,
    });
  }

  async rotateWebhookSecret(
    principal: AuthPrincipal,
    connectionId: string,
  ): Promise<RotatedWebhookSecretView> {
    const now = this.clock.now();
    const nextSecret = `cw_wh_${crypto.randomBytes(24).toString("hex")}`;
    const nextHint = maskSecretHint(nextSecret);

    const conn = await this.tx.inWriteTx(async () => {
      const existing = await this.gitRepo.findById(connectionId);
      if (!existing) {
        throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
      }
      existing.rotateWebhookSecret(
        encryptSecret(nextSecret, PluginSyncService.masterSecret()),
        nextHint,
        now,
      );
      await this.gitRepo.save(existing);
      return existing;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git_connection.webhook_rotated",
      targetType: "git_connection",
      targetId: conn.id,
    });

    return {
      webhookUrl: PluginSyncService.buildWebhookUrl(conn.id),
      webhookSecret: nextSecret,
      webhookSecretHint: nextHint,
    };
  }

  async scanConnectionCandidates(
    principal: AuthPrincipal,
    connectionId: string,
    maxRepos?: number,
  ): Promise<ScanGitConnectionResultView> {
    const conn = await this.tx.inReadTx(() => this.gitRepo.findById(connectionId));
    if (!conn) {
      throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
    }

    const token = decryptSecret(conn.tokenEncrypted, PluginSyncService.masterSecret());
    const scanned = await this.gitHost.scanRepositoryCandidates({
      provider: conn.provider,
      authMethod: conn.authMethod,
      baseUrl: conn.baseUrl,
      token,
      allowPrivateNetwork: conn.allowPrivateNetwork,
      maxRepos: maxRepos ?? 60,
    });

    const now = this.clock.now();
    const repos = await this.tx.inWriteTx(async () => {
      for (const candidate of scanned.candidates) {
        const existing = await this.gitRepo.findRepoByFullName(
          conn.id,
          candidate.repo.repoFullName,
        );
        if (existing) {
          existing.updateScanMetadata(
            {
              defaultBranch: candidate.repo.defaultBranch,
              isPrivate: candidate.repo.isPrivate,
              cloneUrl: candidate.repo.cloneUrl,
              webUrl: candidate.repo.webUrl,
              detectedManifests: candidate.detectedManifests,
            },
            now,
          );
          await this.gitRepo.saveRepo(existing);
        } else {
          const created = GitConnectionRepo.create({
            id: crypto.randomUUID(),
            connectionId: conn.id,
            repoFullName: candidate.repo.repoFullName,
            cloneUrl: candidate.repo.cloneUrl,
            webUrl: candidate.repo.webUrl,
            defaultBranch: candidate.repo.defaultBranch,
            isPrivate: candidate.repo.isPrivate,
            activationState: "candidate",
            enabled: false,
            detectedManifests: candidate.detectedManifests,
            now,
          });
          await this.gitRepo.saveRepo(created);
        }
      }
      return this.gitRepo.listReposByConnectionId(conn.id);
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git_connection.scanned",
      targetType: "git_connection",
      targetId: conn.id,
      metadata: {
        scannedCount: scanned.scannedCount,
        candidateCount: scanned.candidates.length,
      },
    });

    return {
      connectionId: conn.id,
      scannedCount: scanned.scannedCount,
      candidateCount: scanned.candidates.length,
      repos: repos.map((r) => PluginSyncService.toRepoView(r)),
    };
  }

  async addOrActivateRepo(
    principal: AuthPrincipal,
    connectionId: string,
    input: AddGitRepoRequest,
  ): Promise<GitConnectionRepoView> {
    const conn = await this.tx.inReadTx(() => this.gitRepo.findById(connectionId));
    if (!conn) {
      throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
    }

    const now = this.clock.now();
    const repo = await this.tx.inWriteTx(async () => {
      const existing = await this.gitRepo.findRepoByFullName(conn.id, input.repoFullName);
      if (existing) {
        existing.updateSettings(
          {
            defaultBranch: input.defaultBranch,
            activationState: input.activationState,
          },
          now,
        );
        existing.updateScanMetadata(
          {
            cloneUrl: input.cloneUrl,
            webUrl: input.webUrl ?? existing.webUrl,
            isPrivate: input.isPrivate,
          },
          now,
        );
        await this.gitRepo.saveRepo(existing);
        return existing;
      }

      const created = GitConnectionRepo.create({
        id: crypto.randomUUID(),
        connectionId: conn.id,
        repoFullName: input.repoFullName,
        cloneUrl: input.cloneUrl,
        webUrl: input.webUrl ?? input.cloneUrl.replace(/\.git$/i, ""),
        defaultBranch: input.defaultBranch,
        isPrivate: input.isPrivate,
        activationState: input.activationState,
        now,
      });
      await this.gitRepo.saveRepo(created);
      return created;
    });

    if (repo.activationState === "active" && input.syncImmediately) {
      try {
        await this.syncRepository(conn.id, repo.id, principal.userId);
      } catch (err) {
        this.logger.warn(
          `저장소(${repo.repoFullName}) 활성화 직후 동기화 실패: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const refreshed = await this.tx.inReadTx(() => this.gitRepo.findRepoById(repo.id));
    return PluginSyncService.toRepoView(refreshed ?? repo);
  }

  async updateRepo(
    principal: AuthPrincipal,
    connectionId: string,
    repoId: string,
    input: UpdateGitRepoRequest,
  ): Promise<GitConnectionRepoView> {
    const now = this.clock.now();
    const { repo, activated } = await this.tx.inWriteTx(async () => {
      const found = await this.gitRepo.findRepoById(repoId);
      if (!found || found.connectionId !== connectionId) {
        throw new BusinessException(CatalogErrorCode.GIT_REPO_NOT_FOUND);
      }
      const prevState = found.activationState;
      const nextState: GitRepoActivationState | undefined =
        input.activationState ??
        (input.enabled !== undefined ? (input.enabled ? "active" : "disabled") : undefined);
      found.updateSettings(
        {
          defaultBranch: input.defaultBranch,
          activationState: nextState,
        },
        now,
      );
      await this.gitRepo.saveRepo(found);
      return {
        repo: found,
        activated: prevState !== "active" && found.activationState === "active",
      };
    });

    if (activated) {
      try {
        await this.syncRepository(connectionId, repo.id, principal.userId);
      } catch (err) {
        this.logger.warn(
          `저장소(${repo.repoFullName}) 활성화 동기화 실패: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const refreshed = await this.tx.inReadTx(() => this.gitRepo.findRepoById(repo.id));
    return PluginSyncService.toRepoView(refreshed ?? repo);
  }

  async deleteRepo(
    principal: AuthPrincipal,
    connectionId: string,
    repoId: string,
  ): Promise<void> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const found = await this.gitRepo.findRepoById(repoId);
      if (!found || found.connectionId !== connectionId) {
        throw new BusinessException(CatalogErrorCode.GIT_REPO_NOT_FOUND);
      }
      await this.markRepoDisconnected(
        found.id,
        "연결된 Git 저장소가 제거되어 자동 동기화가 중단되었습니다.",
        now,
      );
      await this.gitRepo.deleteRepo(found.id);
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git_repo.deleted",
      targetType: "git_connection_repo",
      targetId: repoId,
    });
  }

  /**
   * 연결된 단일 Git 저장소를 클론·파싱·비밀키 스캔(트랜잭션 바깥) 후
   * 슬러그 무중단 인계(Slug Handover) 규칙으로 DB에 반영합니다.
   */
  async syncRepository(
    connectionId: string,
    repoId: string,
    actorUserId: string | null,
    options?: { etag?: string | null },
  ): Promise<SyncGitRepoResultView> {
    if (this.inFlightRepoIds.has(repoId)) {
      const current = await this.tx.inReadTx(() => this.gitRepo.findRepoById(repoId));
      return {
        repoId,
        repoFullName: current?.repoFullName ?? repoId,
        commitSha: current?.lastSyncedCommit ?? "",
        pluginCount: current?.pluginCount ?? 0,
        summary: current ? { ...current.lastSyncSummary } : { ...PluginSyncService.EMPTY_SUMMARY },
        diagnostics: [
          {
            severity: "info",
            code: "SYNC_ALREADY_RUNNING",
            message: "이미 동기화가 진행 중입니다.",
          },
        ],
        warnings: ["이미 동기화가 진행 중입니다."],
      };
    }

    this.inFlightRepoIds.add(repoId);
    try {
      const loaded = await this.tx.inReadTx(async () => {
        const [conn, repo] = await Promise.all([
          this.gitRepo.findById(connectionId),
          this.gitRepo.findRepoById(repoId),
        ]);
        return { conn, repo };
      });
      if (!loaded.conn) {
        throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
      }
      if (!loaded.repo || loaded.repo.connectionId !== connectionId) {
        throw new BusinessException(CatalogErrorCode.GIT_REPO_NOT_FOUND);
      }

      const { conn, repo } = loaded;
      const startNow = this.clock.now();
      repo.markSyncStarted(startNow);
      await this.tx.inWriteTx(() => this.gitRepo.saveRepo(repo));

      let fetched: FetchedGitRepoAssets;
      try {
        const token = decryptSecret(conn.tokenEncrypted, PluginSyncService.masterSecret());
        fetched = await this.gitHost.fetchRepositoryAssets({
          provider: conn.provider,
          authMethod: conn.authMethod,
          baseUrl: conn.baseUrl,
          token,
          allowPrivateNetwork: conn.allowPrivateNetwork,
          repoFullName: repo.repoFullName,
          cloneUrl: repo.cloneUrl,
          branch: repo.defaultBranch,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const failNow = this.clock.now();
        repo.markSyncFailed(msg, failNow, [
          { severity: "error", code: "SYNC_CLONE_FAILED", message: msg.slice(0, 500) },
        ]);
        await this.tx.inWriteTx(async () => {
          await this.gitRepo.saveRepo(repo);
          await this.markRepoDisconnected(
            repo.id,
            "원본 저장소 접근 또는 클론에 실패했습니다. 토큰과 저장소 주소를 확인해 주세요.",
            failNow,
          );
        });
        this.failedStreakByRepo.set(repo.id, (this.failedStreakByRepo.get(repo.id) ?? 0) + 1);
        throw new BusinessException(CatalogErrorCode.GIT_SYNC_FAILED, msg);
      }

      const parsedBundle = parsePluginRepoBundle({
        commitSha: fetched.commitSha,
        repoFullName: repo.repoFullName,
        defaultBranch: repo.defaultBranch,
        webUrl: repo.webUrl,
        marketplaceJson: fetched.marketplaceJson,
        pluginJsonFiles: fetched.pluginJsonFiles,
        mcpJsonFiles: fetched.mcpJsonFiles,
        logoFiles: fetched.logoFiles,
        skills: fetched.skills,
      });

      const existingItemsForLogos = await this.tx.inReadTx(() =>
        this.itemRepo.listBySourceRepoId(repo.id),
      );
      const resolvedLogos = await this.ingestPluginLogos({
        plugins: parsedBundle.plugins,
        logoFiles: fetched.logoFiles ?? [],
        existingItems: existingItemsForLogos,
        diagnostics: parsedBundle.diagnostics,
      });
      const storedSkillFilesByKey = await this.storeAllPluginSkillFiles(parsedBundle.plugins);

      const syncNow = this.clock.now();
      const applyResult = await this.tx.inWriteTx(async () => {
        const res = await this.applyParsedPlugins({
          plugins: parsedBundle.plugins,
          storedSkillFilesByKey,
          resolvedLogos,
          sourceOrigin: "org",
          sourceRepoId: repo.id,
          feedSourceId: null,
          commitSha: fetched.commitSha,
          actorUserId,
          now: syncNow,
        });

        const combinedDiagnostics = [...parsedBundle.diagnostics, ...res.diagnostics];
        repo.markSyncSuccess(
          {
            commitSha: fetched.commitSha,
            etag: options?.etag !== undefined ? options.etag : repo.lastEtag,
            pluginCount: parsedBundle.plugins.length,
            detectedManifests:
              parsedBundle.detectedManifests.length > 0
                ? parsedBundle.detectedManifests
                : fetched.detectedManifests ?? [],
            diagnostics: combinedDiagnostics,
            summary: res.summary,
          },
          syncNow,
        );
        await this.gitRepo.saveRepo(repo);
        return { ...res, diagnostics: combinedDiagnostics };
      });

      this.failedStreakByRepo.delete(repo.id);
      this.lastPolledRepoAtMs.set(repo.id, syncNow.getTime());

      await this.auditFacade.record({
        actorUserId,
        action: "git_repo.synced",
        targetType: "git_connection_repo",
        targetId: repo.id,
        metadata: {
          repoFullName: repo.repoFullName,
          commitSha: fetched.commitSha,
          pluginCount: parsedBundle.plugins.length,
        },
      });

      return {
        repoId: repo.id,
        repoFullName: repo.repoFullName,
        commitSha: fetched.commitSha,
        pluginCount: parsedBundle.plugins.length,
        summary: applyResult.summary,
        diagnostics: applyResult.diagnostics,
        warnings: applyResult.diagnostics
          .filter((d) => d.severity !== "info")
          .map((d) => (d.path ? `[${d.path}] ${d.message}` : d.message)),
      };
    } finally {
      this.inFlightRepoIds.delete(repoId);
    }
  }

  async createPublicSource(
    principal: AuthPrincipal,
    input: CreatePublicSourceRequest,
  ): Promise<CreatedPublicPluginSourceView> {
    const safeUrl = parseAndValidatePublicUrl(input.repoUrl);
    await assertPublicHttpTarget(safeUrl);

    const slug = PluginSyncService.derivePublicSourceSlug(input.slug, safeUrl);
    const derivedName =
      input.name?.trim() ||
      safeUrl.pathname
        .split("/")
        .filter(Boolean)
        .slice(-2)
        .join("/")
        .replace(/\.git$/i, "") ||
      slug;

    const now = this.clock.now();
    const source = await this.tx.inWriteTx(async () => {
      const existing = await this.feedRepo.findBySlug(slug);
      if (existing) {
        throw new BusinessException(
          CommonErrorCode.CONFLICT,
          `공개 소스 '${slug}'가 이미 등록되어 있습니다.`,
        );
      }
      const created = FeedSource.create({
        id: crypto.randomUUID(),
        slug,
        name: derivedName,
        repoUrl: safeUrl.toString(),
        gitRef: input.gitRef,
        paths: ["."],
        productEntityKey: null,
        visibility: "public",
        sourceKind: input.sourceKind,
        pollIntervalSeconds: input.pollIntervalSeconds,
        enabled: input.enabled,
        now,
      });
      await this.feedRepo.save(created);
      return created;
    });

    let syncResult: SyncPublicSourceResultView | null = null;
    try {
      syncResult = await this.syncPublicSource(source.slug, principal.userId);
    } catch (err) {
      this.logger.warn(
        `공개 소스(${source.slug}) 최초 동기화 실패: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const refreshed = await this.tx.inReadTx(() => this.feedRepo.findBySlug(source.slug));
    return {
      source: PluginSyncService.toPublicSourceView(refreshed ?? source),
      syncResult,
    };
  }

  async updatePublicSource(
    principal: AuthPrincipal,
    slug: string,
    input: UpdatePublicSourceRequest,
  ): Promise<PublicPluginSourceView> {
    const now = this.clock.now();
    const updated = await this.tx.inWriteTx(async () => {
      const source = await this.feedRepo.findBySlug(slug);
      if (!source) {
        throw new BusinessException(CatalogErrorCode.FEED_SOURCE_NOT_FOUND);
      }
      source.updateConfig(
        {
          name: input.name,
          gitRef: input.gitRef,
          sourceKind: input.sourceKind,
          pollIntervalSeconds: input.pollIntervalSeconds,
          enabled: input.enabled,
        },
        now,
      );
      await this.feedRepo.save(source);
      return source;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "public_source.updated",
      targetType: "feed_source",
      targetId: updated.id,
      metadata: { slug: updated.slug, enabled: updated.enabled },
    });

    return PluginSyncService.toPublicSourceView(updated);
  }

  async deletePublicSource(principal: AuthPrincipal, slug: string): Promise<void> {
    const now = this.clock.now();
    const deleted = await this.tx.inWriteTx(async () => {
      const source = await this.feedRepo.findBySlug(slug);
      if (!source) {
        throw new BusinessException(CatalogErrorCode.FEED_SOURCE_NOT_FOUND);
      }
      source.softDelete(now);
      await this.feedRepo.save(source);
      return source;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "public_source.deleted",
      targetType: "feed_source",
      targetId: deleted.id,
      metadata: { slug: deleted.slug },
    });
  }

  /**
   * 무토큰 공개 URL 저장소 또는 Git 기반 공개 인덱스 저장소(feed_sources)를 동기화합니다.
   */
  async syncPublicSource(
    slug: string,
    actorUserId: string | null,
  ): Promise<SyncPublicSourceResultView> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (this.inFlightPublicSlugs.has(normalizedSlug)) {
      const current = await this.tx.inReadTx(() => this.feedRepo.findBySlug(normalizedSlug));
      return {
        slug: normalizedSlug,
        sourceKind: current?.sourceKind ?? "repo",
        commitSha: current?.lastSyncedCommit ?? "",
        pluginCount: 0,
        importedCount: 0,
        skippedCount: 0,
        diagnostics: [
          {
            severity: "info",
            code: "SYNC_ALREADY_RUNNING",
            message: "이미 동기화가 진행 중입니다.",
          },
        ],
        warnings: [],
      };
    }

    this.inFlightPublicSlugs.add(normalizedSlug);
    try {
      const source = await this.tx.inReadTx(() => this.feedRepo.findBySlug(normalizedSlug));
      if (!source) {
        throw new BusinessException(CatalogErrorCode.FEED_SOURCE_NOT_FOUND);
      }

      let fetched: FetchedGitRepoAssets;
      try {
        fetched = await this.gitHost.fetchPublicRepositoryAssets({
          repoUrl: source.repoUrl,
          branch: source.gitRef,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        source.markSyncFailed(msg, this.clock.now(), [
          { severity: "error", code: "PUBLIC_SYNC_FAILED", message: msg.slice(0, 500) },
        ]);
        await this.tx.inWriteTx(() => this.feedRepo.save(source));
        throw new BusinessException(CatalogErrorCode.FEED_SYNC_FAILED, msg);
      }

      const sourceOrigin = source.slug === "haekii-official" ? "official" : "external";
      const syncNow = this.clock.now();

      if (source.sourceKind === "index") {
        const indexFile = fetched.marketplaceJson;
        const parsedIndex = indexFile
          ? parsePublicIndexManifest(indexFile.content, indexFile.path)
          : {
              entries: [],
              diagnostics: [
                {
                  severity: "warning" as const,
                  code: "INDEX_MANIFEST_MISSING",
                  message: ".fellow-plugin/marketplace.json (또는 하위 호환 .cowork-plugin/marketplace.json) 파일을 찾지 못했습니다.",
                },
              ],
            };

        await this.tx.inWriteTx(async () => {
          source.markSyncSuccess(fetched.commitSha, syncNow, {
            diagnostics: parsedIndex.diagnostics,
            subscribedEntries: parsedIndex.entries.map((entry) => ({ ...entry })),
          });
          await this.feedRepo.save(source);
        });

        this.lastPolledPublicAtMs.set(source.slug, syncNow.getTime());
        return {
          slug: source.slug,
          sourceKind: "index",
          commitSha: fetched.commitSha,
          pluginCount: parsedIndex.entries.length,
          importedCount: parsedIndex.entries.length,
          skippedCount: 0,
          diagnostics: parsedIndex.diagnostics,
          warnings: parsedIndex.diagnostics
            .filter((d) => d.severity !== "info")
            .map((d) => d.message),
        };
      }

      const parsedBundle = parsePluginRepoBundle({
        commitSha: fetched.commitSha,
        repoFullName: source.name,
        defaultBranch: source.gitRef,
        webUrl: source.repoUrl.replace(/\.git$/i, ""),
        marketplaceJson: fetched.marketplaceJson,
        pluginJsonFiles: fetched.pluginJsonFiles,
        mcpJsonFiles: fetched.mcpJsonFiles,
        logoFiles: fetched.logoFiles,
        skills: fetched.skills,
      });

      const existingItemsForLogos = await this.tx.inReadTx(() => this.itemRepo.listAllActive());
      const resolvedLogos = await this.ingestPluginLogos({
        plugins: parsedBundle.plugins,
        logoFiles: fetched.logoFiles ?? [],
        existingItems: existingItemsForLogos,
        diagnostics: parsedBundle.diagnostics,
      });
      const storedSkillFilesByKey = await this.storeAllPluginSkillFiles(parsedBundle.plugins);

      const applyResult = await this.tx.inWriteTx(async () => {
        const res = await this.applyParsedPlugins({
          plugins: parsedBundle.plugins,
          storedSkillFilesByKey,
          resolvedLogos,
          sourceOrigin,
          sourceRepoId: null,
          feedSourceId: source.id,
          commitSha: fetched.commitSha,
          actorUserId,
          now: syncNow,
        });
        const combined = [...parsedBundle.diagnostics, ...res.diagnostics];
        source.markSyncSuccess(fetched.commitSha, syncNow, {
          diagnostics: combined,
          subscribedEntries: parsedBundle.plugins.map((p) => ({
            slug: p.slug,
            title: p.title,
            version: p.version,
            capabilities: p.capabilities,
          })),
        });
        await this.feedRepo.save(source);
        return { ...res, diagnostics: combined };
      });

      this.lastPolledPublicAtMs.set(source.slug, syncNow.getTime());

      return {
        slug: source.slug,
        sourceKind: "repo",
        commitSha: fetched.commitSha,
        pluginCount: parsedBundle.plugins.length,
        importedCount: applyResult.importedCount,
        skippedCount: applyResult.skippedCount,
        diagnostics: applyResult.diagnostics,
        warnings: applyResult.diagnostics
          .filter((d) => d.severity !== "info")
          .map((d) => (d.path ? `[${d.path}] ${d.message}` : d.message)),
      };
    } finally {
      this.inFlightPublicSlugs.delete(normalizedSlug);
    }
  }

  /**
   * 개별 플러그인 진단 화면에서 원본 Git 저장소 또는 공개 소스를 즉시 재동기화합니다.
   */
  async syncPluginBySlug(
    principal: AuthPrincipal,
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<SyncPluginResultView> {
    const normalizedSlug = slug.trim().toLowerCase();
    const target = await this.tx.inReadTx(async () => {
      if (itemType) {
        return this.itemRepo.findByCanonicalKey(CatalogItem.buildCanonicalKey(itemType, normalizedSlug));
      }
      const candidates = await this.itemRepo.listActiveBySlug(normalizedSlug);
      return candidates.find((c) => c.itemType === "app") ?? candidates[0] ?? null;
    });

    if (!target) {
      throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
    }

    if (target.sourceRepoId) {
      const repo = await this.tx.inReadTx(() => this.gitRepo.findRepoById(target.sourceRepoId!));
      if (!repo) {
        throw new BusinessException(
          CatalogErrorCode.GIT_REPO_NOT_FOUND,
          "연결된 원본 Git 저장소를 찾을 수 없습니다. /builder/sources에서 다시 연결해 주세요.",
        );
      }
      const res = await this.syncRepository(repo.connectionId, repo.id, principal.userId);
      return {
        slug: target.slug,
        sourceKind: "git_repo",
        commitSha: res.commitSha,
        diagnostics: res.diagnostics,
        warnings: res.warnings,
      };
    }

    if (target.feedSourceId) {
      const source = await this.tx.inReadTx(() => this.feedRepo.findById(target.feedSourceId!));
      if (!source) {
        throw new BusinessException(
          CatalogErrorCode.FEED_SOURCE_NOT_FOUND,
          "연결된 공개 소스를 찾을 수 없습니다. /builder/sources에서 다시 구독해 주세요.",
        );
      }
      const res = await this.syncPublicSource(source.slug, principal.userId);
      return {
        slug: target.slug,
        sourceKind: "public_source",
        commitSha: res.commitSha,
        diagnostics: res.diagnostics,
        warnings: res.warnings,
      };
    }

    throw new BusinessException(
      CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY,
      "이 플러그인은 아직 Git 저장소에 연결되지 않았습니다. /builder/sources에서 동일 슬러그 저장소를 연결하면 자동으로 인계됩니다.",
    );
  }

  async handleWebhook(params: {
    connectionId: string;
    headers: Readonly<Record<string, string | undefined>>;
    rawBody: string;
    payload: Record<string, unknown>;
  }): Promise<WebhookHandleResultView> {
    const conn = await this.tx.inReadTx(() => this.gitRepo.findById(params.connectionId));
    if (!conn || !conn.enabled) {
      throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
    }

    const secret = decryptSecret(
      conn.webhookSecretEncrypted,
      PluginSyncService.masterSecret(),
    );
    const valid = verifyGitWebhookSignature({
      provider: conn.provider,
      secret,
      rawBody: params.rawBody,
      headers: params.headers,
    });
    if (!valid) {
      throw new BusinessException(CatalogErrorCode.GIT_WEBHOOK_INVALID_SIGNATURE);
    }

    const push = extractWebhookPushInfo(conn.provider, params.payload);
    if (!push.repoFullName) {
      return {
        accepted: true,
        repoFullName: null,
        synced: false,
        message: "저장소 정보가 없는 이벤트라 건너뛰었습니다.",
      };
    }

    const repo = await this.tx.inReadTx(() =>
      this.gitRepo.findRepoByFullName(conn.id, push.repoFullName!),
    );
    if (!repo || repo.activationState !== "active") {
      return {
        accepted: true,
        repoFullName: push.repoFullName,
        synced: false,
        message: "활성화되지 않은 저장소 이벤트라 건너뛰었습니다.",
      };
    }

    const expectedRef = `refs/heads/${repo.defaultBranch}`;
    if (push.ref && push.ref !== expectedRef) {
      return {
        accepted: true,
        repoFullName: repo.repoFullName,
        synced: false,
        message: `기본 브랜치(${repo.defaultBranch}) 외 푸시라 건너뛰었습니다.`,
      };
    }

    await this.syncRepository(conn.id, repo.id, null);
    return {
      accepted: true,
      repoFullName: repo.repoFullName,
      synced: true,
      message: "웹훅 동기화를 완료했습니다.",
    };
  }

  /**
   * 경량 커밋 SHA/ETag 폴링: 방화벽 내부 환경에서도 무설정으로 동작하도록 활성 저장소와 공개 소스를 순회합니다.
   */
  async pollDueSources(): Promise<number> {
    const nowMs = this.clock.now().getTime();
    let syncedCount = 0;

    const [activeRepos, enabledPublic] = await this.tx.inReadTx(async () =>
      Promise.all([this.gitRepo.listAllEnabledRepos(), this.feedRepo.listAllEnabled()]),
    );

    for (const { connection, repo } of activeRepos) {
      const streak = this.failedStreakByRepo.get(repo.id) ?? 0;
      const intervalMs =
        streak > 0
          ? Math.min(3600, PluginSyncService.ERROR_BACKOFF_MIN_SECONDS * Math.pow(2, streak - 1)) * 1000
          : connection.pollIntervalSeconds * 1000;
      const lastMs = this.lastPolledRepoAtMs.get(repo.id) ?? 0;
      if (nowMs - lastMs < intervalMs) continue;

      this.lastPolledRepoAtMs.set(repo.id, nowMs);
      try {
        const token = decryptSecret(connection.tokenEncrypted, PluginSyncService.masterSecret());
        const head = await this.gitHost.checkLatestCommit({
          provider: connection.provider,
          authMethod: connection.authMethod,
          baseUrl: connection.baseUrl,
          token,
          allowPrivateNetwork: connection.allowPrivateNetwork,
          repoFullName: repo.repoFullName,
          branch: repo.defaultBranch,
          lastEtag: repo.lastEtag,
        });
        if (head.unchanged) {
          continue;
        }
        if (head.commitSha && head.commitSha === repo.lastSyncedCommit) {
          if (head.etag && head.etag !== repo.lastEtag) {
            repo.markSyncSuccess(
              {
                commitSha: repo.lastSyncedCommit,
                etag: head.etag,
                summary: repo.lastSyncSummary,
              },
              this.clock.now(),
            );
            await this.tx.inWriteTx(() => this.gitRepo.saveRepo(repo));
          }
          continue;
        }
        await this.syncRepository(connection.id, repo.id, null, { etag: head.etag });
        syncedCount++;
      } catch (err) {
        this.failedStreakByRepo.set(repo.id, streak + 1);
        this.logger.warn(
          `저장소(${repo.repoFullName}) 폴링 실패: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    for (const source of enabledPublic) {
      const lastMs = this.lastPolledPublicAtMs.get(source.slug) ?? 0;
      if (nowMs - lastMs < source.pollIntervalSeconds * 1000) continue;
      this.lastPolledPublicAtMs.set(source.slug, nowMs);
      try {
        await this.syncPublicSource(source.slug, null);
        syncedCount++;
      } catch (err) {
        this.logger.warn(
          `공개 소스(${source.slug}) 폴링 실패: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return syncedCount;
  }

  private async storeAllPluginSkillFiles(
    plugins: ReadonlyArray<ParsedPluginBundleItem>,
  ): Promise<Map<string, SkillFileInput[]>> {
    const map = new Map<string, SkillFileInput[]>();
    for (const plugin of plugins) {
      for (const skill of plugin.skills) {
        if (skill.files.length === 0) {
          map.set(`${plugin.slug}:${skill.slug}`, []);
          continue;
        }
        const prepared = prepareSkillFilePayloads(
          skill.files.map((f) => ({
            relPath: f.relPath,
            contentBase64: f.buffer.toString("base64"),
            executable: f.executable,
          })),
          `${plugin.slug}/${skill.slug}`,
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
        map.set(`${plugin.slug}:${skill.slug}`, storedInputs);
      }
    }
    return map;
  }

  private async ingestPluginLogos(params: {
    plugins: ReadonlyArray<ParsedPluginBundleItem>;
    logoFiles: ReadonlyArray<{ path: string; buffer: Buffer; mimeType: string }>;
    existingItems: ReadonlyArray<CatalogItem>;
    diagnostics: PluginDiagnostic[];
  }): Promise<Map<string, { iconUrl: string | null; logoSha256: string | null }>> {
    const results = new Map<string, { iconUrl: string | null; logoSha256: string | null }>();
    const fileMap = new Map(
      params.logoFiles.map((f) => [f.path.replace(/\\/g, "/").replace(/^\.\//, ""), f]),
    );
    const existingBySlug = new Map(params.existingItems.map((i) => [i.slug.toLowerCase(), i]));

    for (const plugin of params.plugins) {
      if (!plugin.logoRef) continue;
      if (plugin.logoRef.kind === "external") {
        results.set(plugin.slug, { iconUrl: plugin.logoRef.url, logoSha256: null });
        continue;
      }
      if (!this.mediaStorage) {
        continue;
      }

      const file = fileMap.get(plugin.logoRef.path);
      if (!file) {
        params.diagnostics.push({
          severity: "warning",
          code: "LOGO_FILE_NOT_FOUND",
          message: `로고 파일('${plugin.logoRef.path}')을 찾지 못했거나 4MB 제한·경로 검증을 통과하지 못했습니다.`,
          path: plugin.sourcePath,
        });
        continue;
      }

      try {
        let finalBuffer = file.buffer;
        let finalMime = file.mimeType;

        // SVG XSS를 원천 차단하기 위해 sharp로 안전한 256×256 PNG로 래스터화합니다.
        if (file.mimeType === "image/svg+xml" || /\.svg$/i.test(file.path)) {
          finalBuffer = await sharp(file.buffer, { density: 192 })
            .resize(256, 256, {
              fit: "contain",
              background: { r: 0, g: 0, b: 0, alpha: 0 },
            })
            .png()
            .toBuffer();
          finalMime = "image/png";
        }

        const logoSha256 = crypto.createHash("sha256").update(finalBuffer).digest("hex");
        const existing = existingBySlug.get(plugin.slug.toLowerCase());
        const existingLogoSha =
          typeof existing?.spec._logoSha256 === "string" ? existing.spec._logoSha256 : null;
        if (
          existing?.iconUrl &&
          existing.iconUrl.startsWith("/api/v1/catalog/media/") &&
          existingLogoSha === logoSha256
        ) {
          results.set(plugin.slug, { iconUrl: existing.iconUrl, logoSha256 });
          continue;
        }

        const stored = await this.mediaStorage.saveImage({
          buffer: finalBuffer,
          mimeType: finalMime,
        });
        results.set(plugin.slug, { iconUrl: stored.url, logoSha256 });
      } catch (err) {
        params.diagnostics.push({
          severity: "warning",
          code: "LOGO_INGEST_FAILED",
          message: `로고 파일('${plugin.logoRef.path}') 처리에 실패해 기본 아이콘을 사용합니다: ${
            err instanceof Error ? err.message : String(err)
          }`,
          path: plugin.sourcePath,
        });
      }
    }

    return results;
  }

  private async applyParsedPlugins(params: {
    plugins: ReadonlyArray<ParsedPluginBundleItem>;
    storedSkillFilesByKey: ReadonlyMap<string, SkillFileInput[]>;
    resolvedLogos: ReadonlyMap<string, { iconUrl: string | null; logoSha256: string | null }>;
    sourceOrigin: "official" | "org" | "external";
    sourceRepoId: string | null;
    feedSourceId: string | null;
    commitSha: string;
    actorUserId: string | null;
    now: Date;
  }): Promise<{
    summary: GitRepoSyncSummary;
    diagnostics: PluginDiagnostic[];
    importedCount: number;
    skippedCount: number;
  }> {
    const summary: GitRepoSyncSummary = { ...PluginSyncService.EMPTY_SUMMARY };
    const diagnostics: PluginDiagnostic[] = [];
    let importedCount = 0;
    let skippedCount = 0;

    const repoItems = params.sourceRepoId
      ? await this.itemRepo.listBySourceRepoId(params.sourceRepoId)
      : [];
    const seenMatchedItemIds = new Set<string>();

    for (const plugin of params.plugins) {
      const target = await this.resolveHandoverTarget({
        plugin,
        sourceRepoId: params.sourceRepoId,
        repoItems,
        diagnostics,
      });

      if (target.kind === "conflict") {
        skippedCount++;
        continue;
      }

      const resolvedLogo = params.resolvedLogos.get(plugin.slug) ?? null;
      const { item, skipMcpSync } = await this.upsertCatalogItemAndManifest({
        plugin,
        existingItem: target.item,
        resolvedLogo,
        sourceOrigin: params.sourceOrigin,
        sourceRepoId: params.sourceRepoId,
        feedSourceId: params.feedSourceId,
        commitSha: params.commitSha,
        actorUserId: params.actorUserId,
        now: params.now,
        summary,
        diagnostics,
      });
      seenMatchedItemIds.add(item.id);

      await this.syncPluginPackageContents({
        item,
        plugin,
        storedSkillFilesByKey: params.storedSkillFilesByKey,
        skipMcpSync,
        now: params.now,
      });

      summary.skills += plugin.skills.length;
      importedCount++;
    }

    // 원본 저장소에서 사라진 기존 플러그인은 삭제하지 않고 경고만 기록해 OAuth·설치·에이전트 바인딩을 유지합니다.
    if (params.sourceRepoId) {
      for (const stale of repoItems) {
        if (seenMatchedItemIds.has(stale.id)) continue;
        stale.update(
          {
            sourceDiagnostics: [
              ...stale.sourceDiagnostics.filter((d) => d.code !== "SOURCE_FILE_REMOVED"),
              {
                severity: "warning",
                code: "SOURCE_FILE_REMOVED",
                message: "원본 저장소에서 이 플러그인 정의가 감지되지 않았습니다. 기존 설치·연결은 유지됩니다.",
                path: stale.sourcePath ?? undefined,
              },
            ],
          },
          params.actorUserId,
          params.now,
        );
        await this.itemRepo.save(stale);
        if (stale.itemType === "app") {
          const appRec = await this.appRepo.findAppBySlug(stale.slug);
          if (appRec) {
            appRec.manifest.markSourceDisconnected(
              "원본 저장소에서 플러그인 정의가 제거되었습니다.",
              params.now,
            );
            await this.appRepo.saveManifest(appRec.manifest);
          }
        }
      }
    }

    return { summary, diagnostics, importedCount, skippedCount };
  }

  /**
   * 슬러그 무중단 인계(Slug Handover):
   * 1) 동일 source_repo_id + source_path 행 우선 매칭
   * 2) 없으면 lower(slug) 일치하고 source_repo_id IS NULL인 기존 수동 등록 행 인계 (ID/OAuth/설치/바인딩/즐겨찾기 보존)
   * 3) 동일 슬러그 충돌 행이 2건 이상이면 덮어쓰지 않고 진단 경고 기록
   */
  private async resolveHandoverTarget(params: {
    plugin: ParsedPluginBundleItem;
    sourceRepoId: string | null;
    repoItems: ReadonlyArray<CatalogItem>;
    diagnostics: PluginDiagnostic[];
  }): Promise<{ kind: "matched" | "new" | "conflict"; item: CatalogItem | null }> {
    if (params.sourceRepoId) {
      const byRepoAndPath = params.repoItems.find(
        (item) => item.sourcePath === params.plugin.sourcePath,
      );
      if (byRepoAndPath) {
        return { kind: "matched", item: byRepoAndPath };
      }
    }

    const activeBySlug = await this.itemRepo.listActiveBySlug(params.plugin.slug);
    if (activeBySlug.length === 0) {
      return { kind: "new", item: null };
    }

    if (params.sourceRepoId) {
      const ownedBySameRepo = activeBySlug.find((item) => item.sourceRepoId === params.sourceRepoId);
      if (ownedBySameRepo) {
        return { kind: "matched", item: ownedBySameRepo };
      }

      const manualCandidates = activeBySlug.filter((item) => item.sourceRepoId === null);
      if (manualCandidates.length === 1) {
        return { kind: "matched", item: manualCandidates[0]! };
      }
      if (manualCandidates.length >= 2 || activeBySlug.length >= 2) {
        params.diagnostics.push({
          severity: "warning",
          code: "SLUG_HANDOVER_CONFLICT",
          message: `동일 슬러그('${params.plugin.slug}')의 활성 항목이 ${activeBySlug.length}건 충돌해 자동 덮어쓰기를 건너뛰었습니다. 관리자가 확인해 주세요.`,
          path: params.plugin.sourcePath,
        });
        return { kind: "conflict", item: null };
      }

      params.diagnostics.push({
        severity: "warning",
        code: "SLUG_OWNED_BY_OTHER_REPO",
        message: `슬러그('${params.plugin.slug}')가 다른 Git 저장소에서 이미 관리 중이어서 덮어쓰기를 건너뛰었습니다.`,
        path: params.plugin.sourcePath,
      });
      return { kind: "conflict", item: null };
    }

    // 공개 소스(무토큰)는 사내 Git 저장소(source_repo_id IS NOT NULL) 항목을 절대 덮어쓰지 않습니다.
    const orgOwned = activeBySlug.find((item) => item.sourceOrigin === "org" && item.sourceRepoId !== null);
    if (orgOwned) {
      params.diagnostics.push({
        severity: "info",
        code: "ORG_OVERRIDE_ACTIVE",
        message: `슬러그('${params.plugin.slug}')는 사내 Git 저장소 항목이 우선 적용 중입니다.`,
        path: params.plugin.sourcePath,
      });
      return { kind: "conflict", item: null };
    }

    if (activeBySlug.length >= 2) {
      params.diagnostics.push({
        severity: "warning",
        code: "SLUG_HANDOVER_CONFLICT",
        message: `동일 슬러그('${params.plugin.slug}')의 활성 항목이 ${activeBySlug.length}건 충돌해 자동 덮어쓰기를 건너뛰었습니다.`,
        path: params.plugin.sourcePath,
      });
      return { kind: "conflict", item: null };
    }

    return { kind: "matched", item: activeBySlug[0]! };
  }

  private async upsertCatalogItemAndManifest(params: {
    plugin: ParsedPluginBundleItem;
    existingItem: CatalogItem | null;
    resolvedLogo: { iconUrl: string | null; logoSha256: string | null } | null;
    sourceOrigin: "official" | "org" | "external";
    sourceRepoId: string | null;
    feedSourceId: string | null;
    commitSha: string;
    actorUserId: string | null;
    now: Date;
    summary: GitRepoSyncSummary;
    diagnostics: PluginDiagnostic[];
  }): Promise<{ item: CatalogItem; skipMcpSync: boolean }> {
    const { plugin, existingItem, resolvedLogo } = params;
    const effectiveIconUrl = resolvedLogo?.iconUrl ?? plugin.iconUrl;
    const logoShaPatch = resolvedLogo?.logoSha256
      ? { _logoSha256: resolvedLogo.logoSha256 }
      : {};
    const itemType =
      existingItem?.itemType ??
      (plugin.hasAppManifest ? "app" : plugin.mcpServers.length > 0 && plugin.skills.length === 0 ? "mcp" : "skill");
    const primarySkillBody = plugin.skills[0]?.contentBody ?? null;

    // 보안 승격 여부를 라이브 catalog_items · plugin_mcp_servers 갱신 전에 먼저 판정해
    // 재승인 대기 중 미승인 launchUrl/mcpUrl/redirectUris/제목이 운영 상태에 섞이지 않도록 격리합니다.
    const existingApp =
      existingItem && existingItem.itemType === "app" && plugin.launchUrl
        ? await this.appRepo.findAppBySlug(existingItem.slug)
        : null;
    const escalationReasons = existingApp
      ? detectAppSecurityEscalation(existingApp.manifest, {
          launchUrl: plugin.launchUrl!,
          adminUrl: plugin.adminUrl,
          mcpUrl: plugin.mcpUrl,
          allowedOrigins: plugin.allowedOrigins,
          authMode: plugin.authMode,
          requestedScopes: plugin.requestedScopes,
          browserPermissions: plugin.browserPermissions,
        })
      : [];
    const needsReapproval = escalationReasons.length > 0;

    let item: CatalogItem;
    if (existingItem) {
      if (needsReapproval) {
        existingItem.update(
          {
            origin: "synced",
            sourceOrigin: params.sourceOrigin,
            sourceRepoId: params.sourceRepoId ?? existingItem.sourceRepoId,
            feedSourceId: params.feedSourceId ?? existingItem.feedSourceId,
            sourcePath: plugin.sourcePath,
            sourceCommitSha: params.commitSha,
            sourceLastSyncedAt: params.now,
            sourceDiagnostics: plugin.diagnostics,
          },
          params.actorUserId,
          params.now,
        );
      } else {
        existingItem.update(
          {
            title: plugin.title,
            description: plugin.description,
            origin: "synced",
            sourceOrigin: params.sourceOrigin,
            sourceRepoId: params.sourceRepoId ?? existingItem.sourceRepoId,
            feedSourceId: params.feedSourceId ?? existingItem.feedSourceId,
            sourcePath: plugin.sourcePath,
            sourceCommitSha: params.commitSha,
            sourceLastSyncedAt: params.now,
            sourceDiagnostics: plugin.diagnostics,
            pluginCategory: plugin.category,
            version: plugin.version,
            iconUrl: effectiveIconUrl ?? existingItem.iconUrl,
            homepageUrl: plugin.homepageUrl ?? existingItem.homepageUrl,
            tags: plugin.tags.length > 0 ? plugin.tags : existingItem.tags,
            contentBody: primarySkillBody ?? existingItem.contentBody,
            spec: {
              ...existingItem.spec,
              capabilities: plugin.capabilities,
              ...logoShaPatch,
              ...(plugin.mcpUrl ? { url: plugin.mcpUrl } : {}),
              ...(plugin.redirectUris.length > 0 ? { redirectUris: plugin.redirectUris } : {}),
            },
          },
          params.actorUserId,
          params.now,
        );
      }
      item = existingItem;
    } else {
      item = CatalogItem.create({
        id: crypto.randomUUID(),
        itemType,
        slug: plugin.slug,
        title: plugin.title,
        description: plugin.description,
        visibility: params.sourceOrigin === "org" ? "org_private" : "public",
        origin: "synced",
        feedSourceId: params.feedSourceId,
        sourceRepoId: params.sourceRepoId,
        sourcePath: plugin.sourcePath,
        sourceCommitSha: params.commitSha,
        sourceLastSyncedAt: params.now,
        sourceDiagnostics: plugin.diagnostics,
        sourceOrigin: params.sourceOrigin,
        pluginCategory: plugin.category,
        audience: "all",
        runtime: "universal",
        autonomy: null,
        tier: null,
        status: plugin.hasAppManifest ? "needs-review" : "verified",
        version: plugin.version,
        iconUrl: effectiveIconUrl,
        homepageUrl: plugin.homepageUrl,
        screenshots: [],
        activation: {},
        tags: plugin.tags,
        spec: {
          capabilities: plugin.capabilities,
          ...logoShaPatch,
          ...(plugin.launchUrl ? { launchUrl: plugin.launchUrl } : {}),
          ...(plugin.adminUrl ? { adminUrl: plugin.adminUrl } : {}),
          ...(plugin.mcpUrl ? { mcpUrl: plugin.mcpUrl, url: plugin.mcpUrl } : {}),
          authMode: plugin.authMode,
          redirectUris: plugin.redirectUris,
        },
        contentBody: primarySkillBody,
        actorId: params.actorUserId,
        now: params.now,
      });
    }

    await this.itemRepo.save(item);

    if (item.itemType === "app" && plugin.launchUrl) {
      if (existingApp) {
        existingApp.manifest.clearSourceDisconnected(params.now);
        if (needsReapproval) {
          existingApp.manifest.queueReapproval(
            {
              title: plugin.title,
              description: plugin.description,
              version: plugin.version,
              iconUrl: effectiveIconUrl,
              homepageUrl: plugin.homepageUrl,
              tags: plugin.tags,
              launchUrl: plugin.launchUrl,
              adminUrl: plugin.adminUrl,
              mcpUrl: plugin.mcpUrl,
              allowedOrigins: plugin.allowedOrigins,
              redirectUris: plugin.redirectUris,
              authMode: plugin.authMode,
              requestedScopes: plugin.requestedScopes,
              browserPermissions: plugin.browserPermissions,
              capabilities: plugin.capabilities,
              reasons: escalationReasons,
              detectedCommit: params.commitSha,
              detectedAt: params.now.toISOString(),
            },
            params.now,
          );
          params.summary.appsPendingReapproval++;
          params.diagnostics.push({
            severity: "warning",
            code: "SECURITY_REAPPROVAL_REQUIRED",
            message: `${plugin.title}: 보안 변경(${escalationReasons.join(" / ")})이 감지되어 재승인 대기 중입니다.`,
            path: plugin.sourcePath,
          });
        } else {
          existingApp.manifest.update(
            {
              capabilities: plugin.capabilities,
              sourceRepoId: params.sourceRepoId ?? existingApp.manifest.sourceRepoId,
              sourcePath: plugin.sourcePath,
            },
            params.now,
          );
          params.summary.apps++;
        }
        await this.appRepo.saveManifest(existingApp.manifest);
      } else {
        const manifest = AppManifest.create({
          catalogItemId: item.id,
          launchUrl: plugin.launchUrl,
          adminUrl: plugin.adminUrl,
          mcpUrl: plugin.mcpUrl,
          allowedOrigins: plugin.allowedOrigins,
          authMode: plugin.authMode,
          requestedScopes: plugin.requestedScopes,
          browserPermissions: plugin.browserPermissions,
          capabilities: plugin.capabilities,
          approvalStatus: "pending_install",
          sourceRepoId: params.sourceRepoId,
          sourcePath: plugin.sourcePath,
          now: params.now,
        });
        await this.appRepo.saveManifest(manifest);
        params.summary.appsPendingInstall++;
      }
    }

    return { item, skipMcpSync: needsReapproval };
  }

  private async syncPluginPackageContents(params: {
    item: CatalogItem;
    plugin: ParsedPluginBundleItem;
    storedSkillFilesByKey: ReadonlyMap<string, SkillFileInput[]>;
    skipMcpSync: boolean;
    now: Date;
  }): Promise<void> {
    const existingSkills = await this.packageRepo.listSkillsByPluginItemId(params.item.id);
    const incomingSkillSlugs = new Set(params.plugin.skills.map((s) => s.slug));

    for (let i = 0; i < params.plugin.skills.length; i++) {
      const sk = params.plugin.skills[i]!;
      const existing = existingSkills.find((e) => e.slug === sk.slug);
      let savedSkill: PluginSkill;
      if (existing) {
        existing.update(
          {
            title: sk.title,
            description: sk.description,
            runtime: sk.runtime,
            requires: sk.requires,
            deliveryHint: sk.deliveryHint,
            contentBody: sk.contentBody,
            sortOrder: i,
          },
          params.now,
        );
        savedSkill = existing;
      } else {
        savedSkill = PluginSkill.create({
          id: crypto.randomUUID(),
          pluginItemId: params.item.id,
          slug: sk.slug,
          title: sk.title,
          description: sk.description,
          runtime: sk.runtime,
          requires: sk.requires,
          deliveryHint: sk.deliveryHint,
          contentBody: sk.contentBody,
          sortOrder: i,
          now: params.now,
        });
      }
      await this.packageRepo.saveSkill(savedSkill);

      const fileInputs = params.storedSkillFilesByKey.get(`${params.plugin.slug}:${sk.slug}`) ?? [];
      await this.packageRepo.replaceSkillFiles(savedSkill.id, fileInputs, params.now);
    }

    for (const stale of existingSkills) {
      if (!incomingSkillSlugs.has(stale.slug)) {
        await this.packageRepo.deleteSkill(params.item.id, stale.slug);
      }
    }

    if (params.skipMcpSync) {
      return;
    }

    const existingServers = await this.packageRepo.listMcpServersByPluginItemId(params.item.id);
    const incomingServerKeys = new Set(params.plugin.mcpServers.map((s) => s.serverKey));

    for (const srv of params.plugin.mcpServers) {
      const existing = existingServers.find((e) => e.serverKey === srv.serverKey);
      if (existing) {
        existing.updateConfig(
          {
            title: srv.title,
            transport: srv.transport,
            mcpUrl: srv.mcpUrl,
            headers: srv.headers,
          },
          params.now,
        );
        await this.packageRepo.saveMcpServer(existing);
      } else {
        const created = PluginMcpServer.create({
          id: crypto.randomUUID(),
          pluginItemId: params.item.id,
          serverKey: srv.serverKey,
          title: srv.title,
          transport: srv.transport,
          mcpUrl: srv.mcpUrl,
          headers: srv.headers,
          now: params.now,
        });
        await this.packageRepo.saveMcpServer(created);
      }
    }

    for (const stale of existingServers) {
      if (!incomingServerKeys.has(stale.serverKey)) {
        await this.packageRepo.deleteMcpServer(params.item.id, stale.serverKey);
      }
    }
  }

  private async markRepoDisconnected(
    repoId: string,
    reason: string,
    now: Date,
  ): Promise<void> {
    const apps = await this.appRepo.listAppsBySourceRepoId(repoId);
    for (const appRec of apps) {
      appRec.manifest.markSourceDisconnected(reason, now);
      await this.appRepo.saveManifest(appRec.manifest);
    }
  }

  private static derivePublicSourceSlug(explicitSlug: string | undefined, url: URL): string {
    const raw =
      explicitSlug?.trim() ||
      url.pathname
        .replace(/\.git$/i, "")
        .split("/")
        .filter(Boolean)
        .slice(-2)
        .join("-") ||
      url.hostname;
    const normalized = raw
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64);
    return normalized.length >= 2 ? normalized : `src-${crypto.randomBytes(4).toString("hex")}`;
  }

  private static masterSecret(): string {
    const env = getEnv();
    return env.FELLOW_SECRET_KEY ?? env.SESSION_SECRET;
  }

  private static buildWebhookUrl(connectionId: string): string {
    const base = getEnv().FELLOW_PUBLIC_URL.replace(/\/+$/, "");
    return `${base}/api/v1/webhooks/git/${connectionId}`;
  }

  private static toRepoView(repo: GitConnectionRepo): GitConnectionRepoView {
    return {
      id: repo.id,
      connectionId: repo.connectionId,
      repoFullName: repo.repoFullName,
      cloneUrl: repo.cloneUrl,
      webUrl: repo.webUrl,
      defaultBranch: repo.defaultBranch,
      isPrivate: repo.isPrivate,
      enabled: repo.enabled,
      activationState: repo.activationState,
      pluginCount: repo.pluginCount,
      detectedManifests: repo.detectedManifests.map((m) => ({ ...m })),
      diagnostics: repo.diagnostics.map((d) => ({ ...d })),
      lastSyncedCommit: repo.lastSyncedCommit,
      lastSyncedAt: repo.lastSyncedAt?.toISOString() ?? null,
      lastSyncStatus: repo.lastSyncStatus,
      lastSyncError: repo.lastSyncError,
      lastSyncSummary: { ...repo.lastSyncSummary },
      createdAt: repo.createdAt.toISOString(),
      updatedAt: repo.updatedAt.toISOString(),
    };
  }

  private static toConnectionView(
    conn: GitConnection,
    repos: ReadonlyArray<GitConnectionRepo>,
  ): GitConnectionView {
    return {
      id: conn.id,
      name: conn.name,
      provider: conn.provider,
      authMethod: conn.authMethod,
      baseUrl: conn.baseUrl,
      allowPrivateNetwork: conn.allowPrivateNetwork,
      tokenHint: conn.tokenHint,
      appId: conn.appId,
      installationId: conn.installationId,
      webhookUrl: PluginSyncService.buildWebhookUrl(conn.id),
      webhookSecretHint: conn.webhookSecretHint,
      enabled: conn.enabled,
      pollIntervalSeconds: conn.pollIntervalSeconds,
      verifiedAccount: conn.verifiedAccount,
      verifiedAt: conn.verifiedAt?.toISOString() ?? null,
      lastError: conn.lastError,
      repos: repos.map((r) => PluginSyncService.toRepoView(r)),
      createdAt: conn.createdAt.toISOString(),
      updatedAt: conn.updatedAt.toISOString(),
    };
  }

  private static toPublicSourceView(source: FeedSource): PublicPluginSourceView {
    return {
      id: source.id,
      slug: source.slug,
      name: source.name,
      repoUrl: source.repoUrl,
      gitRef: source.gitRef,
      sourceKind: source.sourceKind,
      enabled: source.enabled,
      pollIntervalSeconds: source.pollIntervalSeconds,
      lastEtag: source.lastEtag,
      lastSyncedCommit: source.lastSyncedCommit,
      lastSyncedAt: source.lastSyncedAt?.toISOString() ?? null,
      lastSyncStatus: source.lastSyncStatus,
      lastSyncError: source.lastSyncError,
      diagnostics: source.diagnostics.map((d) => ({ ...d })),
      subscribedEntries: source.subscribedEntries.map((entry) => structuredClone(entry)),
      createdAt: source.createdAt.toISOString(),
      updatedAt: source.updatedAt.toISOString(),
    };
  }
}

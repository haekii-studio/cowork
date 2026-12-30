import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import {
  CATALOG_FACADE_TOKEN,
  SkillEligibilityPolicy,
  type CatalogFacade,
  type CatalogItemType,
  type ResolvedPluginInfo,
} from "../../../catalog";
import type { AuthPrincipal } from "../../../identity";
import {
  ASSISTANT_REPOSITORY,
  type AssistantRepository,
  type StoredAssistantEquipment,
} from "../../domain/assistant.repository";
import { AssistantErrorCode } from "../assistant.error-code";
import type { UpdatePluginAgentBindingRequest } from "./plugin-binding.requests";
import type {
  PluginAgentBindingsView,
  PluginAgentBindingView,
} from "./plugin-binding.views";

/**
 * 단일 원본(assistant_equipments) 기준으로 플러그인-에이전트 N:M 연결 상태와
 * 에이전트별 권한 모드(read_only | ask_write | auto_allow) 및 역량 기반 스킬 자격을 관리합니다.
 */
@Injectable()
export class PluginBindingService {
  constructor(
    @Inject(ASSISTANT_REPOSITORY) private readonly repo: AssistantRepository,
    @Inject(CATALOG_FACADE_TOKEN) private readonly catalog: CatalogFacade,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async listPluginAgents(
    principal: AuthPrincipal,
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<PluginAgentBindingsView> {
    const plugin = await this.catalog.resolvePluginBySlug(slug, itemType);
    if (!plugin) {
      throw new BusinessException(AssistantErrorCode.EQUIPMENT_NOT_FOUND);
    }

    const { orgProfiles, bindings, equipmentsByProfile } = await this.tx.inReadTx(async () => {
      const [profiles, rows] = await Promise.all([
        this.repo.listOrgProfiles(),
        this.repo.listEquipmentsByCanonicalKey(plugin.canonicalKey),
      ]);
      const eqMap =
        profiles.length > 0 && typeof this.repo.listEquipmentsByProfileIds === "function"
          ? await this.repo.listEquipmentsByProfileIds(profiles.map((p) => p.id))
          : new Map<string, StoredAssistantEquipment[]>();
      return { orgProfiles: profiles, bindings: rows, equipmentsByProfile: eqMap };
    });

    const pluginCache = new Map<string, ResolvedPluginInfo | null>();
    pluginCache.set(`${plugin.itemType}:${plugin.slug}`, plugin);
    const bindingByProfileId = new Map(bindings.map((row) => [row.profileId, row]));
    const canManage =
      principal.role === "owner" ||
      principal.role === "admin" ||
      (principal.permissions ?? []).includes("agents.manage");

    const hasSkill = PluginBindingService.hasAnySkill(plugin);
    const hasMcp = PluginBindingService.hasAnyMcp(plugin);
    const agentConnectable = PluginBindingService.isPluginConnectable(plugin);

    const agents: PluginAgentBindingView[] = [];
    for (const profile of orgProfiles) {
      const binding = bindingByProfileId.get(profile.id);
      const profileEquipments =
        equipmentsByProfile.get(profile.id) ??
        (binding ? [binding] : []);
      const eligibility = await this.evaluatePluginEligibilityForEquipments(
        plugin,
        profileEquipments,
        pluginCache,
      );

      agents.push({
        agentId: profile.id,
        name: profile.name,
        handle: profile.handle,
        description: profile.description,
        avatarShape: profile.avatarShape,
        avatarColor: profile.avatarColor,
        avatarStyle: profile.avatarStyle,
        avatarUrl: profile.avatarUrl,
        avatarDominantColor: profile.avatarDominantColor,
        enabled: binding ? binding.enabled : false,
        permissionMode: binding ? binding.permissionMode : "ask_write",
        updatedAt: binding ? binding.updatedAt.toISOString() : null,
        agentCapabilities: eligibility.agentCapabilities,
        eligibleSkillCount: eligibility.eligibleSkillCount,
        totalSkillCount: eligibility.totalSkillCount,
        ineligibleSkills: eligibility.ineligibleSkills,
      });
    }

    return {
      pluginSlug: plugin.slug,
      canonicalKey: plugin.canonicalKey,
      itemType: plugin.itemType,
      canManage,
      agentConnectable,
      hasSkill,
      hasMcp,
      agents,
    };
  }

  async updatePluginAgentBinding(
    slug: string,
    agentId: string,
    body: UpdatePluginAgentBindingRequest,
  ): Promise<PluginAgentBindingView> {
    const plugin = await this.catalog.resolvePluginBySlug(slug, body.itemType);
    if (!plugin) {
      throw new BusinessException(AssistantErrorCode.EQUIPMENT_NOT_FOUND);
    }

    const now = this.clock.now();

    const saved = await this.tx.inWriteTx(async () => {
      const profile = await this.repo.findProfileById(agentId);
      if (!profile || profile.scope !== "org" || profile.deletedAt !== null) {
        throw new BusinessException(AssistantErrorCode.BOT_NOT_FOUND);
      }

      const existingRows = await this.repo.listEquipments(profile.id);
      const existing = existingRows.find((r) => r.canonicalKey === plugin.canonicalKey);

      const nextEnabled = body.enabled ?? existing?.enabled ?? true;
      const nextPermissionMode = body.permissionMode ?? existing?.permissionMode ?? "ask_write";

      if (nextEnabled && !PluginBindingService.isPluginConnectable(plugin)) {
        throw new BusinessException(
          AssistantErrorCode.EQUIPMENT_UNSUPPORTED,
          AssistantErrorCode.EQUIPMENT_UNSUPPORTED.defaultMessage,
        );
      }

      await this.repo.upsertEquipment({
        id: existing?.id ?? crypto.randomUUID(),
        profileId: profile.id,
        itemType: plugin.itemType,
        canonicalKey: plugin.canonicalKey,
        enabled: nextEnabled,
        permissionMode: nextPermissionMode,
        now,
      });

      // 에이전트 연결을 다시 켤 때 프로필의 비활성 목록에 같은 키가 남아 있으면 함께 제거해 정합성을 맞춥니다.
      if (nextEnabled && profile.disabledEquipmentKeys.includes(plugin.canonicalKey)) {
        const nextDisabled = profile.disabledEquipmentKeys.filter(
          (key) => key !== plugin.canonicalKey,
        );
        profile.update({ disabledEquipmentKeys: nextDisabled, now });
        await this.repo.saveProfile(profile);
      }

      const updatedEquipments = await this.repo.listEquipments(profile.id);
      return {
        profile,
        nextEnabled,
        nextPermissionMode,
        updatedEquipments,
      };
    });

    const pluginCache = new Map<string, ResolvedPluginInfo | null>();
    pluginCache.set(`${plugin.itemType}:${plugin.slug}`, plugin);
    const eligibility = await this.evaluatePluginEligibilityForEquipments(
      plugin,
      saved.updatedEquipments,
      pluginCache,
    );

    return {
      agentId: saved.profile.id,
      name: saved.profile.name,
      handle: saved.profile.handle,
      description: saved.profile.description,
      avatarShape: saved.profile.avatarShape,
      avatarColor: saved.profile.avatarColor,
      avatarStyle: saved.profile.avatarStyle,
      avatarUrl: saved.profile.avatarUrl,
      avatarDominantColor: saved.profile.avatarDominantColor,
      enabled: saved.nextEnabled,
      permissionMode: saved.nextPermissionMode,
      updatedAt: now.toISOString(),
      agentCapabilities: eligibility.agentCapabilities,
      eligibleSkillCount: eligibility.eligibleSkillCount,
      totalSkillCount: eligibility.totalSkillCount,
      ineligibleSkills: eligibility.ineligibleSkills,
    };
  }

  private async evaluatePluginEligibilityForEquipments(
    targetPlugin: ResolvedPluginInfo,
    equipments: ReadonlyArray<StoredAssistantEquipment>,
    pluginCache: Map<string, ResolvedPluginInfo | null>,
  ): Promise<{
    agentCapabilities: string[];
    eligibleSkillCount: number;
    totalSkillCount: number;
    ineligibleSkills: PluginAgentBindingView["ineligibleSkills"];
  }> {
    const equippedMcpRefs: string[] = [];

    for (const eq of equipments) {
      if (!eq.enabled) continue;
      const eqSlug = eq.canonicalKey.replace(/^(skill|mcp|app|guide|bundle)\./, "");
      const cacheKey = `${eq.itemType}:${eqSlug}`;
      let resolved: ResolvedPluginInfo | null;
      if (pluginCache.has(cacheKey)) {
        resolved = pluginCache.get(cacheKey) ?? null;
      } else {
        resolved = await this.catalog.resolvePluginBySlug(eqSlug, eq.itemType);
        pluginCache.set(cacheKey, resolved);
      }
      if (!resolved) {
        if (eq.itemType === "mcp") equippedMcpRefs.push(eqSlug);
        continue;
      }
      if (resolved.itemType === "app" && !resolved.installed) continue;
      equippedMcpRefs.push(...PluginBindingService.extractMcpRefs(resolved));
    }

    const targetPluginMcpRefs = PluginBindingService.extractMcpRefs(targetPlugin);
    const agentCapabilities = SkillEligibilityPolicy.buildAgentCapabilities({
      equippedMcpRefs,
      targetPluginMcpRefs,
    });

    const skills = PluginBindingService.extractSkillsForEligibility(targetPlugin);
    const result = SkillEligibilityPolicy.evaluatePluginForAgent(skills, agentCapabilities);
    return {
      agentCapabilities,
      eligibleSkillCount: result.eligibleSkillCount,
      totalSkillCount: result.totalSkillCount,
      ineligibleSkills: result.ineligibleSkills,
    };
  }

  private static extractMcpRefs(plugin: ResolvedPluginInfo): string[] {
    const refs: string[] = [];
    if (plugin.mcpServers && plugin.mcpServers.length > 0) {
      refs.push(plugin.slug);
      for (const server of plugin.mcpServers) {
        if (server.serverKey) refs.push(server.serverKey);
      }
      return refs;
    }
    if (plugin.mcpUrl || plugin.itemType === "mcp") {
      refs.push(plugin.slug);
    }
    return refs;
  }

  private static extractSkillsForEligibility(
    plugin: ResolvedPluginInfo,
  ): Array<{ slug: string; title: string; requires: string[] }> {
    if (plugin.skills !== undefined) {
      return plugin.skills.map((skill) => ({
        slug: skill.slug,
        title: skill.title,
        requires:
          skill.requires && skill.requires.length > 0
            ? SkillEligibilityPolicy.normalizeRequires(skill.requires)
            : SkillEligibilityPolicy.parseRequiresFromFrontmatter(
                undefined,
                skill.runtime,
                skill.slug,
              ),
      }));
    }
    if (plugin.hasSkill) {
      return [
        {
          slug: plugin.slug,
          title: plugin.title,
          requires: SkillEligibilityPolicy.parseRequiresFromFrontmatter(
            plugin.contentBody,
            undefined,
            plugin.slug,
          ),
        },
      ];
    }
    return [];
  }

  private static hasAnySkill(plugin: ResolvedPluginInfo): boolean {
    if (plugin.skills !== undefined) {
      return plugin.skills.length > 0 || Boolean(plugin.hasSkill);
    }
    return Boolean(plugin.hasSkill);
  }

  private static hasAnyMcp(plugin: ResolvedPluginInfo): boolean {
    if (plugin.mcpServers && plugin.mcpServers.length > 0) return true;
    return Boolean(plugin.mcpUrl);
  }

  private static isPluginConnectable(plugin: ResolvedPluginInfo): boolean {
    if (typeof plugin.agentConnectable === "boolean") {
      return plugin.agentConnectable;
    }
    return PluginBindingService.hasAnySkill(plugin) || PluginBindingService.hasAnyMcp(plugin);
  }
}

import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import {
  CATALOG_FACADE_TOKEN,
  type CatalogFacade,
  type CatalogItemType,
  type ResolvedPluginInfo,
} from "../../../catalog";
import type { AuthPrincipal } from "../../../identity";
import { ASSISTANT_REPOSITORY, type AssistantRepository } from "../../domain/assistant.repository";
import { AssistantErrorCode } from "../assistant.error-code";
import type { UpdatePluginAgentBindingRequest } from "./plugin-binding.requests";
import type {
  PluginAgentBindingsView,
  PluginAgentBindingView,
} from "./plugin-binding.views";

/**
 * 단일 원본(assistant_equipments) 기준으로 플러그인-에이전트 N:M 연결 상태와
 * 에이전트별 권한 모드(read_only | ask_write | auto_allow)를 관리합니다.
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

    const { orgProfiles, bindings } = await this.tx.inReadTx(async () => {
      const [profiles, rows] = await Promise.all([
        this.repo.listOrgProfiles(),
        this.repo.listEquipmentsByCanonicalKey(plugin.canonicalKey),
      ]);
      return { orgProfiles: profiles, bindings: rows };
    });

    const bindingByProfileId = new Map(bindings.map((row) => [row.profileId, row]));
    const canManage =
      principal.role === "owner" ||
      principal.role === "admin" ||
      (principal.permissions ?? []).includes("agents.manage");

    const agents: PluginAgentBindingView[] = orgProfiles.map((profile) => {
      const binding = bindingByProfileId.get(profile.id);
      return {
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
      };
    });

    return {
      pluginSlug: plugin.slug,
      canonicalKey: plugin.canonicalKey,
      itemType: plugin.itemType,
      canManage,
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

    return this.tx.inWriteTx(async () => {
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
          "스킬이나 원격 MCP가 없는 화면 전용 플러그인은 에이전트에 연결할 수 없습니다.",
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

      return {
        agentId: profile.id,
        name: profile.name,
        handle: profile.handle,
        description: profile.description,
        avatarShape: profile.avatarShape,
        avatarColor: profile.avatarColor,
        avatarStyle: profile.avatarStyle,
        avatarUrl: profile.avatarUrl,
        avatarDominantColor: profile.avatarDominantColor,
        enabled: nextEnabled,
        permissionMode: nextPermissionMode,
        updatedAt: now.toISOString(),
      };
    });
  }

  private static isPluginConnectable(plugin: ResolvedPluginInfo): boolean {
    if (typeof plugin.agentConnectable === "boolean") {
      return plugin.agentConnectable;
    }
    if (plugin.mcpServers && plugin.mcpServers.length > 0) return true;
    if (plugin.skills && plugin.skills.some((s) => s.runtime !== "workspace")) return true;
    return Boolean(plugin.hasSkill || plugin.mcpUrl);
  }
}

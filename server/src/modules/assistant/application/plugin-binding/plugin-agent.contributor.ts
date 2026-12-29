import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import type {
  PluginAgentContributor,
  PluginConnectedAgentSummary,
} from "../../../catalog";
import { ASSISTANT_REPOSITORY, type AssistantRepository } from "../../domain/assistant.repository";

/**
 * catalog 컨텍스트의 PluginAgentContributor SPI 구현체입니다.
 * 플러그인 상세의 '연결된 에이전트' 탭에 assistant_equipments 기준 연결 상태를 공급합니다.
 */
@Injectable()
export class PluginAgentContributorImpl implements PluginAgentContributor {
  constructor(
    @Inject(ASSISTANT_REPOSITORY) private readonly repo: AssistantRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  async findConnectedAgents(canonicalKey: string): Promise<PluginConnectedAgentSummary[]> {
    return this.tx.inReadTx(async () => {
      const bindings = await this.repo.listEquipmentsByCanonicalKey(canonicalKey);
      if (bindings.length === 0) return [];
      const profiles = await this.repo.findProfilesByIds(bindings.map((b) => b.profileId));
      const profileById = new Map(profiles.map((p) => [p.id, p]));

      const summaries: PluginConnectedAgentSummary[] = [];
      for (const binding of bindings) {
        const profile = profileById.get(binding.profileId);
        if (!profile || profile.deletedAt !== null) continue;
        summaries.push({
          agentId: profile.id,
          name: profile.name,
          handle: profile.handle,
          description: profile.description,
          avatarShape: profile.avatarShape,
          avatarColor: profile.avatarColor,
          avatarStyle: profile.avatarStyle,
          avatarUrl: profile.avatarUrl,
          avatarDominantColor: profile.avatarDominantColor,
          enabled: binding.enabled,
          permissionMode: binding.permissionMode,
          updatedAt: binding.updatedAt.toISOString(),
        });
      }
      return summaries;
    });
  }
}

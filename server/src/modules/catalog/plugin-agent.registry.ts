import type { PluginConnectedAgentSummary } from "./catalog.facade";

/**
 * assistant 등 상위 컨텍스트가 플러그인 상세 조회에 연결된 에이전트 요약을 등록하는 확장 SPI 레지스트리입니다.
 */
export class PluginAgentRegistry {
  private readonly contributors: PluginAgentContributor[] = [];

  register(contributor: PluginAgentContributor): void {
    if (!this.contributors.includes(contributor)) {
      this.contributors.push(contributor);
    }
  }

  async collect(canonicalKey: string): Promise<PluginConnectedAgentSummary[]> {
    if (!canonicalKey || this.contributors.length === 0) {
      return [];
    }
    const nested = await Promise.all(
      this.contributors.map((contributor) => contributor.findConnectedAgents(canonicalKey)),
    );
    const merged = nested.flat();
    return merged.sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      return a.name.localeCompare(b.name, "ko");
    });
  }
}

export interface PluginAgentContributor {
  findConnectedAgents(canonicalKey: string): Promise<PluginConnectedAgentSummary[]>;
}

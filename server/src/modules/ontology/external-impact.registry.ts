import type { ExternalImpactAsset, ExternalImpactContributor } from "./ontology.facade";

/**
 * 레이어 2(catalog) 등 하위 컨텍스트가 레이어 1 영향도 분석에 역참조 자산을 등록하는 확장 SPI 레지스트리입니다.
 */
export class ExternalImpactRegistry {
  private readonly contributors: ExternalImpactContributor[] = [];

  register(contributor: ExternalImpactContributor): void {
    if (!this.contributors.includes(contributor)) {
      this.contributors.push(contributor);
    }
  }

  async collect(layer1Keys: ReadonlyArray<string>): Promise<ExternalImpactAsset[]> {
    if (layer1Keys.length === 0 || this.contributors.length === 0) {
      return [];
    }
    const nested = await Promise.all(
      this.contributors.map((contributor) => contributor.findImpactedAssets(layer1Keys)),
    );
    return nested.flat();
  }
}

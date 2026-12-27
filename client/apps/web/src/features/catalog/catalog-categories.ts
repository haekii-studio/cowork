import type { CatalogItemSummary, CatalogItemType, CatalogRuntime } from "@/shared/api/types";
import type { IconName } from "@/shared/ui/icon";

export interface CatalogCategorySpec {
  readonly slug: string;
  readonly label: string;
  readonly description: string;
  readonly icon: IconName;
  readonly accent: string;
  readonly kicker: string;
  readonly verticalLabel: string;
  readonly artPosition: string;
  readonly defaultType: CatalogItemType;
  readonly defaultTag: string;
  readonly matches: (item: CatalogItemSummary) => boolean;
}

function haystackFor(item: CatalogItemSummary): string {
  return `${item.slug} ${item.title} ${item.description} ${item.tags.join(" ")}`.toLowerCase();
}

function hasKeyword(item: CatalogItemSummary, pattern: RegExp): boolean {
  return pattern.test(haystackFor(item));
}

export const CATALOG_CATEGORIES: readonly CatalogCategorySpec[] = [
  {
    slug: "apps",
    label: "인앱",
    description:
      "Cowork 워크스페이스 안에서 바로 열어 쓰고 OAuth 2.0으로 안전하게 연결하는 업무 미니앱입니다.",
    icon: "grid",
    accent: "oklch(0.60 0.20 258)",
    kicker: "IN-APPS",
    verticalLabel: "MINI-APPS · WORKSPACE · OAUTH",
    artPosition: "38% 48%",
    defaultType: "app",
    defaultTag: "",
    matches: (item) => item.itemType === "app",
  },
  {
    slug: "skills",
    label: "스킬",
    description:
      "에이전트가 검증된 절차대로 작업을 수행하도록 돕는 실행 스킬과 플레이북을 모아두었습니다.",
    icon: "wand",
    accent: "oklch(0.62 0.20 292)",
    kicker: "SKILLS",
    verticalLabel: "SKILLS · PROMPTS · PLAYBOOKS",
    artPosition: "20% 42%",
    defaultType: "skill",
    defaultTag: "",
    matches: (item) => item.itemType === "skill",
  },
  {
    slug: "mcp",
    label: "MCP 도구",
    description:
      "사내 시스템과 외부 API를 안전하게 연결하는 승인된 Remote MCP 서버와 커넥터입니다.",
    icon: "link",
    accent: "oklch(0.64 0.19 32)",
    kicker: "REMOTE MCP",
    verticalLabel: "SERVERS · TOOLS · CONNECTORS",
    artPosition: "78% 34%",
    defaultType: "mcp",
    defaultTag: "",
    matches: (item) => item.itemType === "mcp",
  },
  {
    slug: "guides",
    label: "가이드",
    description:
      "프로젝트 저장소에 배포되어 자동 추적되는 코딩 컨벤션, 아키텍처 기준, 운영 규칙 문서입니다.",
    icon: "document",
    accent: "oklch(0.62 0.16 238)",
    kicker: "GUIDES",
    verticalLabel: "SPECS · STANDARDS · RULES",
    artPosition: "48% 26%",
    defaultType: "guide",
    defaultTag: "",
    matches: (item) => item.itemType === "guide",
  },
  {
    slug: "bundles",
    label: "번들",
    description:
      "새 프로젝트나 특정 팀 역할에 필요한 가이드·스킬·MCP를 한 번에 설치하는 스타터 번들입니다.",
    icon: "shapes",
    accent: "oklch(0.62 0.16 158)",
    kicker: "BUNDLES",
    verticalLabel: "PACKS · STARTERS · KITS",
    artPosition: "64% 68%",
    defaultType: "bundle",
    defaultTag: "",
    matches: (item) => item.itemType === "bundle",
  },
  {
    slug: "engineering",
    label: "개발 · 코드",
    description:
      "백엔드·프론트엔드 구현, 코드 리뷰, 테스트, 리팩터링 생산성을 높이는 엔지니어링 도구입니다.",
    icon: "code",
    accent: "oklch(0.60 0.19 262)",
    kicker: "ENGINEERING",
    verticalLabel: "BACKEND · FRONTEND · REVIEW",
    artPosition: "26% 70%",
    defaultType: "skill",
    defaultTag: "engineering",
    matches: (item) =>
      hasKeyword(
        item,
        /\b(code|coding|backend|frontend|nest|nestjs|react|angular|api|dev|test|review|engineer|ts|typescript|sql|db|architecture|sdlc|issue|refactor|debug)\b|개발|코드|백엔드|프론트|리뷰|테스트|아키텍처/,
      ),
  },
  {
    slug: "design",
    label: "디자인 · UI",
    description:
      "디자인 시스템 토큰, 레이아웃 검수, 인터랙션 마감과 시각 품질을 다루는 크래프트 도구입니다.",
    icon: "palette",
    accent: "oklch(0.64 0.19 352)",
    kicker: "DESIGN",
    verticalLabel: "UI CRAFT · TOKENS · LAYOUT",
    artPosition: "54% 52%",
    defaultType: "skill",
    defaultTag: "design",
    matches: (item) =>
      hasKeyword(
        item,
        /\b(ui|ux|design|css|craft|haekii|impeccable|layout|theme|brand|visual|fig|figma|component|style)\b|디자인|화면|레이아웃|토큰|컴포넌트|테마/,
      ),
  },
  {
    slug: "writing",
    label: "문서 · 기획",
    description:
      "기술 명세서, ADR, 제안서, 사용자 안내 문구를 명확하고 일관되게 작성하는 문서화 도구입니다.",
    icon: "bookmark",
    accent: "oklch(0.70 0.16 74)",
    kicker: "WRITING",
    verticalLabel: "DOCS · SPECS · PROPOSALS",
    artPosition: "34% 22%",
    defaultType: "guide",
    defaultTag: "docs",
    matches: (item) =>
      hasKeyword(
        item,
        /\b(doc|docs|write|writing|korean|ste100|humanizer|proposal|deck|plan|spec|adr|prd|summary|copy)\b|문서|기획|작성|제안서|명세|글쓰기|한국어/,
      ),
  },
  {
    slug: "ops-security",
    label: "운영 · 보안",
    description:
      "시크릿 보호, 권한 통제, 정책 감사와 Git 릴리스·배포 자동화를 지원하는 운영 도구입니다.",
    icon: "shield",
    accent: "oklch(0.60 0.15 190)",
    kicker: "OPS & SECURITY",
    verticalLabel: "SECURITY · RELEASE · WORKFLOW",
    artPosition: "84% 62%",
    defaultType: "guide",
    defaultTag: "ops",
    matches: (item) =>
      hasKeyword(
        item,
        /\b(security|guard|auth|secret|audit|policy|compliance|access|permission|safe|privacy|git|release|deploy|ci|cd|sync|workflow|agent|auto|automation|vibe|context|ops|infra|docker)\b|보안|정책|권한|감사|시크릿|보호|배포|릴리스|자동화|워크플로|동기화|운영/,
      ),
  },
];

export const RUNTIME_SHORT_LABELS: Record<CatalogRuntime, string> = {
  workspace: "코딩 에이전트",
  assistant: "AI 비서",
  universal: "AI 비서 · 코딩 공통",
};

export const RUNTIME_EXPLORER_TABS: ReadonlyArray<{
  readonly value: "all" | CatalogRuntime;
  readonly label: string;
}> = [
  { value: "all", label: "전체" },
  { value: "assistant", label: "AI 비서용" },
  { value: "workspace", label: "코딩 에이전트용" },
  { value: "universal", label: "공통" },
];

export function findCatalogCategory(slug?: string | null): CatalogCategorySpec | undefined {
  if (!slug) return undefined;
  return CATALOG_CATEGORIES.find((cat) => cat.slug === slug);
}

export function filterItemsByCategory(
  items: readonly CatalogItemSummary[],
  category: CatalogCategorySpec,
): CatalogItemSummary[] {
  return items.filter((item) => category.matches(item));
}

/**
 * 항목에 가장 잘 어울리는 대표 카테고리를 반환합니다.
 * 도메인 특화 카테고리(개발·디자인·문서·보안·자동화)를 우선 찾고, 없으면 유형별 기본 카테고리로 연결합니다.
 */
export function getPrimaryCategoryForItem(item: CatalogItemSummary): CatalogCategorySpec {
  if (item.itemType === "app") {
    return findCatalogCategory("apps") ?? CATALOG_CATEGORIES[0]!;
  }
  const domainCats = CATALOG_CATEGORIES.slice(5);
  const matchedDomain = domainCats.find((cat) => cat.matches(item));
  if (matchedDomain) return matchedDomain;

  const byTypeSlug: Record<CatalogItemType, string> = {
    app: "apps",
    skill: "skills",
    mcp: "mcp",
    guide: "guides",
    bundle: "bundles",
  };
  return (
    findCatalogCategory(byTypeSlug[item.itemType]) ??
    CATALOG_CATEGORIES[0]!
  );
}

export interface TagExplorerEntry {
  readonly tag: string;
  readonly count: number;
  readonly accent: string;
  readonly icon: IconName;
}

const TAG_ACCENTS = [
  "oklch(0.64 0.18 32)",
  "oklch(0.62 0.18 292)",
  "oklch(0.62 0.16 158)",
  "oklch(0.62 0.16 238)",
  "oklch(0.68 0.16 74)",
  "oklch(0.64 0.19 352)",
  "oklch(0.60 0.15 190)",
  "oklch(0.62 0.16 214)",
] as const;

const TAG_ICONS: readonly IconName[] = [
  "sparkles",
  "code",
  "palette",
  "layers",
  "document",
  "shield",
  "refresh",
  "wand",
];

export function extractTopTags(
  items: readonly CatalogItemSummary[],
  limit = 8,
): TagExplorerEntry[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const rawTag of item.tags) {
      const tag = rawTag.trim().toLowerCase();
      if (!tag) continue;
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag, count], idx) => ({
      tag,
      count,
      accent: TAG_ACCENTS[idx % TAG_ACCENTS.length]!,
      icon: TAG_ICONS[idx % TAG_ICONS.length]!,
    }));
}

import { Link } from "@tanstack/react-router";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import type { CatalogItemSummary } from "@/shared/api/types";
import { Icon, type IconName } from "@/shared/ui/icon";
import { usePageChrome } from "@/shared/ui/layout/page-chrome";
import { CatalogSquareTile } from "./catalog-artwork";

interface ShowcaseSpec {
  readonly id: string;
  readonly kicker: string;
  readonly title: string;
  readonly icon: IconName;
  readonly glyph?: string;
  readonly bg: string;
  readonly fg: string;
  readonly sub: string;
  readonly glow: string;
}

const DEFAULT_ORBIT_TILES: readonly ShowcaseSpec[] = [
  {
    id: "code-review",
    kicker: "SKILL",
    title: "CODE REVIEW",
    icon: "code",
    glyph: "</>",
    bg: "linear-gradient(145deg, #2541ff 0%, #1727c9 100%)",
    fg: "#ffffff",
    sub: "rgba(255,255,255,0.72)",
    glow: "rgba(147,197,253,0.34)",
  },
  {
    id: "ontology-guard",
    kicker: "GUIDE",
    title: "ARCH SPEC",
    icon: "shield",
    bg: "linear-gradient(145deg, #1b3b2b 0%, #0f2419 100%)",
    fg: "#d9f99d",
    sub: "rgba(217,249,157,0.72)",
    glow: "rgba(134,239,172,0.28)",
  },
  {
    id: "ui-craft",
    kicker: "SKILL",
    title: "UI CRAFT",
    icon: "palette",
    bg: "linear-gradient(145deg, #d8c7ff 0%, #b79eff 100%)",
    fg: "#1e1635",
    sub: "rgba(30,22,53,0.68)",
    glow: "rgba(255,255,255,0.5)",
  },
  {
    id: "mcp-bridge",
    kicker: "MCP",
    title: "REMOTE MCP",
    icon: "link",
    bg: "linear-gradient(145deg, #ff7a59 0%, #d93f3b 100%)",
    fg: "#fff7ed",
    sub: "rgba(255,247,237,0.78)",
    glow: "rgba(254,215,170,0.32)",
  },
  {
    id: "workflow-sync",
    kicker: "BUNDLE",
    title: "DEV PACK",
    icon: "shapes",
    bg: "linear-gradient(145deg, #111827 0%, #070b14 100%)",
    fg: "#93c5fd",
    sub: "rgba(147,197,253,0.74)",
    glow: "rgba(96,165,250,0.36)",
  },
  {
    id: "prompt-studio",
    kicker: "SKILL",
    title: "WRITING",
    icon: "document",
    bg: "linear-gradient(145deg, #fef08a 0%, #f59e0b 100%)",
    fg: "#291d06",
    sub: "rgba(41,29,6,0.7)",
    glow: "rgba(255,255,255,0.5)",
  },
  {
    id: "release-flow",
    kicker: "GUIDE",
    title: "RELEASE",
    icon: "refresh",
    bg: "linear-gradient(145deg, #0f766e 0%, #115e59 100%)",
    fg: "#ccfbf1",
    sub: "rgba(204,251,241,0.74)",
    glow: "rgba(94,234,212,0.3)",
  },
  {
    id: "design-kit",
    kicker: "BUNDLE",
    title: "UI SYSTEM",
    icon: "sparkles",
    bg: "linear-gradient(145deg, #f9a8d4 0%, #c084fc 100%)",
    fg: "#2e1036",
    sub: "rgba(46,16,54,0.7)",
    glow: "rgba(255,255,255,0.48)",
  },
  {
    id: "deep-search",
    kicker: "MCP",
    title: "SEARCH",
    icon: "search",
    bg: "linear-gradient(145deg, #312e81 0%, #1e1b4b 100%)",
    fg: "#c7d2fe",
    sub: "rgba(199,210,254,0.72)",
    glow: "rgba(129,140,248,0.36)",
  },
  {
    id: "agent-wand",
    kicker: "SKILL",
    title: "AUTOMATE",
    icon: "wand",
    bg: "linear-gradient(145deg, #fecdd3 0%, #fb7185 100%)",
    fg: "#3b0a18",
    sub: "rgba(59,10,24,0.68)",
    glow: "rgba(255,255,255,0.46)",
  },
  {
    id: "audit-log",
    kicker: "MCP",
    title: "INSPECTOR",
    icon: "sliders",
    bg: "linear-gradient(145deg, #0284c7 0%, #0369a1 100%)",
    fg: "#e0f2fe",
    sub: "rgba(224,242,254,0.75)",
    glow: "rgba(125,211,252,0.34)",
  },
  {
    id: "team-layers",
    kicker: "GUIDE",
    title: "PLAYBOOK",
    icon: "layers",
    bg: "linear-gradient(145deg, #3f3f46 0%, #18181b 100%)",
    fg: "#fafafa",
    sub: "rgba(250,250,250,0.68)",
    glow: "rgba(212,212,216,0.24)",
  },
];

interface CatalogWelcomeSplashProps {
  items: readonly CatalogItemSummary[];
  isAdmin: boolean;
  onExplore: () => void;
  onCreate: () => void;
}

/**
 * 사용자별 최초 마켓스토어 진입 시 표시되는 오비탈 스퀘어 타일 웰컴 화면.
 * "마켓스토어 둘러보기"를 누르기 전까지 표시되며, 실제 등록된 항목과 대표 도구 타일이
 * 중앙 타이틀 주변을 감싸며 마켓스토어의 정체성을 전달합니다.
 */
export function CatalogWelcomeSplash({
  items,
  isAdmin,
  onExplore,
  onCreate,
}: CatalogWelcomeSplashProps) {
  const branding = useWorkspaceBranding();
  const { sidebarToggle } = usePageChrome();

  const slots = Array.from({ length: 12 }, (_, idx) => {
    const realItem = items[idx];
    if (realItem) {
      return { kind: "real" as const, item: realItem, slot: idx + 1 };
    }
    return {
      kind: "showcase" as const,
      spec: DEFAULT_ORBIT_TILES[idx % DEFAULT_ORBIT_TILES.length]!,
      slot: idx + 1,
    };
  });

  return (
    <div className="cowork-welcome-stage">
      <div className="cowork-welcome-top-chrome">
        <span className="cowork-desktop-only">{sidebarToggle}</span>
      </div>

      <div className="cowork-welcome-orbit" aria-hidden="true">
        {slots.map((entry) =>
          entry.kind === "real" ? (
            <Link
              key={entry.item.id}
              to="/catalog/$itemType/$slug"
              params={{ itemType: entry.item.itemType, slug: entry.item.slug }}
              className="cowork-welcome-orbit-tile"
              data-slot={entry.slot}
              tabIndex={-1}
              onClick={onExplore}
            >
              <CatalogSquareTile item={entry.item} size="orbit" />
            </Link>
          ) : (
            <div
              key={entry.spec.id}
              className="cowork-welcome-orbit-tile"
              data-slot={entry.slot}
            >
              <div className="cowork-store-tile-bezel" data-size="orbit">
                <div className="cowork-store-tile-inner">
                  <div
                    className="cowork-store-logo-poster"
                    style={{
                      background: `radial-gradient(95% 95% at 18% 14%, ${entry.spec.glow} 0%, transparent 56%), ${entry.spec.bg}`,
                      color: entry.spec.fg,
                    }}
                  >
                    <span className="cowork-store-logo-kicker" style={{ color: entry.spec.sub }}>
                      {entry.spec.kicker}
                    </span>
                    <div className="cowork-store-logo-mark">
                      {entry.spec.glyph ? (
                        <span className="cowork-store-logo-glyph">{entry.spec.glyph}</span>
                      ) : (
                        <Icon name={entry.spec.icon} variant="duotone" size={38} />
                      )}
                    </div>
                    <span className="cowork-store-logo-stamp" style={{ color: entry.spec.sub }}>
                      {entry.spec.title}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ),
        )}
      </div>

      <div className="cowork-welcome-center">
        <p className="cowork-welcome-eyebrow">{branding.name} 익스텐션</p>
        <h1 className="cowork-welcome-headline">
          팀의 에이전트 도구
          <br />
          <span className="cowork-welcome-headline-accent">여기서 시작</span>
        </h1>
        <p className="cowork-welcome-desc">
          코딩 에이전트 스킬부터 승인된 MCP 도구, 운영 가이드까지.
          <br />
          우리 팀이 바로 꺼내 쓰는 모든 도구가 한곳에 모여 있습니다.
        </p>

        <div className="cowork-welcome-actions">
          <button
            type="button"
            className="cowork-welcome-cta-primary"
            onClick={onExplore}
          >
            익스텐션 둘러보기
          </button>
          <button
            type="button"
            className="cowork-welcome-cta-secondary"
            onClick={onCreate}
          >
            <span>{isAdmin ? "첫 스킬 · 도구 등록" : "새 스킬 · 도구 등록 요청"}</span>
            <Icon name="arrow-right" size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

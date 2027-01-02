import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Button, Divider, Select, useToast } from "@haekii-studio/ui-react";
import {
  BUILDER_DOC_GROUPS,
  BUILDER_DOC_SECTIONS,
  buildDocMarkdown,
  BuilderMobileHeader,
  DocSectionContent,
  getAdjacentDocSections,
  isKnownDocSectionParam,
  LocalAgentOnboardingGuide,
  normalizeDocSectionId,
  type BuilderDocSectionId,
  type BuilderDocSectionParam,
} from "@/features/builder";
import { meQueryOptions } from "@/shared/api/fellow-api";
import { canViewBuilderSources } from "@/shared/lib/permissions";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

export const Route = createFileRoute("/_app/builder/docs/local-agents")({
  validateSearch: (search: Record<string, unknown>): { section?: BuilderDocSectionParam } => ({
    section: isKnownDocSectionParam(search.section)
      ? normalizeDocSectionId(search.section)
      : undefined,
  }),
  component: BuilderDocsPage,
});

function BuilderDocsPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const { data: user } = useQuery(meQueryOptions());
  const canViewSources = canViewBuilderSources(user);
  const { setTopbarMeta } = useWorkspaceShell();

  const activeSectionId = normalizeDocSectionId(search.section);
  const [serverAlias, setServerAlias] = useState("fellow");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const activeSection = useMemo(
    () =>
      BUILDER_DOC_SECTIONS.find((s) => s.id === activeSectionId) ??
      BUILDER_DOC_SECTIONS.find((s) => s.id === "local-agents")!,
    [activeSectionId],
  );

  const { prev: prevSection, next: nextSection } = useMemo(
    () => getAdjacentDocSections(activeSectionId),
    [activeSectionId],
  );

  const [activeTocId, setActiveTocId] = useState<string>(
    activeSection.toc[0]?.id ?? "",
  );
  const effectiveActiveTocId = activeSection.toc.some((item) => item.id === activeTocId)
    ? activeTocId
    : (activeSection.toc[0]?.id ?? "");

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://fellow.example.com";

  useEffect(() => {
    setTopbarMeta({
      crumbs: [
        { label: "가이드", to: "/builder/docs/local-agents" },
        { label: activeSection.groupLabel },
        { label: activeSection.label },
      ],
    });
    return () => setTopbarMeta(null);
  }, [activeSection.groupLabel, activeSection.label, setTopbarMeta]);

  // 문서 전환 시 스크롤을 최상단으로 되돌립니다.
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [activeSection]);

  // 우측 sticky 목차 스크롤 스파이
  useEffect(() => {
    const root = scrollRef.current;
    if (!root || activeSection.toc.length === 0) return;

    const targets = activeSection.toc
      .map((item) => root.querySelector<HTMLElement>(`#${CSS.escape(item.id)}`))
      .filter((el): el is HTMLElement => el !== null);

    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveTocId(visible[0].target.id);
        }
      },
      {
        root,
        rootMargin: "-10% 0px -65% 0px",
        threshold: 0,
      },
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [activeSection]);

  const switchSection = (sectionId: BuilderDocSectionId) => {
    void navigate({
      to: "/builder/docs/local-agents",
      search: sectionId === "local-agents" ? {} : { section: sectionId },
      replace: true,
    });
  };

  const handleCopyMarkdown = async () => {
    const markdown = buildDocMarkdown(activeSectionId, origin, serverAlias);
    try {
      await navigator.clipboard.writeText(markdown);
      toast.show({ title: "페이지 마크다운을 복사했어요.", color: "success" });
    } catch {
      toast.show({ title: "클립보드 복사에 실패했어요.", color: "warning" });
    }
  };

  const scrollToHeading = (headingId: string) => {
    const root = scrollRef.current;
    const target = root?.querySelector<HTMLElement>(`#${CSS.escape(headingId)}`);
    if (!target) return;
    setActiveTocId(headingId);
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface">
      <BuilderMobileHeader />

      {/* 모바일 전용 그룹형 가이드 문서 선택 */}
      <div className="md:hidden px-4 py-2.5 border-b border-surface shrink-0 bg-surface">
        <Select
          variant="filled"
          size="m"
          aria-label="가이드 문서 선택"
          value={activeSectionId}
          onChange={(e) => switchSection(normalizeDocSectionId(e.target.value))}
        >
          {BUILDER_DOC_GROUPS.map((group) => (
            <optgroup key={group.id} label={group.label}>
              {group.items.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>

      {/* 중앙 오픈 문서 캔버스 + 우측 Sticky 목차 레일 */}
      <div className="flex-1 min-h-0 flex">
        <div ref={scrollRef} className="flex-1 min-w-0 overflow-y-auto">
          <div className="max-w-[780px] mx-auto px-5 sm:px-10 lg:px-14 py-7 md:py-9 pb-24 md:pb-14 flex flex-col gap-8">
            <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-surface">
              <div className="flex flex-col gap-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-quiet">
                  <span>가이드</span>
                  <span aria-hidden="true">/</span>
                  <span>{activeSection.groupLabel}</span>
                  <span aria-hidden="true">/</span>
                  <span className="text-normal font-medium">{activeSection.label}</span>
                </div>
                <h1 className="text-[24px] leading-[32px] font-semibold tracking-[-0.025em] text-normal m-0">
                  {activeSection.title}
                </h1>
                <p className="text-[14px] leading-[1.6] text-quiet m-0 mt-0.5">
                  {activeSection.summary}
                </p>
              </div>

              <Button
                variant="outlined"
                size="s"
                start={<Icon name="copy" size={14} />}
                onClick={() => void handleCopyMarkdown()}
                className="shrink-0 self-start"
              >
                마크다운 복사
              </Button>
            </header>

            <article className="min-w-0">
              {activeSectionId === "local-agents" ? (
                <LocalAgentOnboardingGuide
                  origin={origin}
                  serverAlias={serverAlias}
                  onServerAliasChange={setServerAlias}
                />
              ) : (
                <DocSectionContent
                  sectionId={activeSectionId}
                  origin={origin}
                  serverAlias={serverAlias}
                  workspaceName={branding.name}
                />
              )}
            </article>

            {/* 이전 / 다음 문서 이동 */}
            <footer className="pt-6 border-t border-surface flex flex-wrap items-center justify-between gap-4">
              {prevSection ? (
                <Link
                  to="/builder/docs/local-agents"
                  search={prevSection.id === "local-agents" ? {} : { section: prevSection.id }}
                  className="inline-flex items-center gap-2.5 text-left group min-w-0"
                >
                  <Icon
                    name="arrow-left"
                    size={15}
                    className="text-quiet group-hover:text-normal shrink-0 transition-colors"
                  />
                  <span className="min-w-0">
                    <span className="block text-[11.5px] text-quiet">이전 문서</span>
                    <span className="block text-[13.5px] font-medium text-normal group-hover:underline truncate">
                      {prevSection.label}
                    </span>
                  </span>
                </Link>
              ) : (
                <span />
              )}

              {nextSection ? (
                <Link
                  to="/builder/docs/local-agents"
                  search={nextSection.id === "local-agents" ? {} : { section: nextSection.id }}
                  className="inline-flex items-center gap-2.5 text-right group ml-auto min-w-0"
                >
                  <span className="min-w-0">
                    <span className="block text-[11.5px] text-quiet">다음 문서</span>
                    <span className="block text-[13.5px] font-medium text-normal group-hover:underline truncate">
                      {nextSection.label}
                    </span>
                  </span>
                  <Icon
                    name="arrow-right"
                    size={15}
                    className="text-quiet group-hover:text-normal shrink-0 transition-colors"
                  />
                </Link>
              ) : null}
            </footer>
          </div>
        </div>

        {/* 우측 Sticky 목차 레일 */}
        <aside
          aria-label="이 페이지 목차"
          className="hidden xl:block w-56 shrink-0 border-l border-surface bg-surface overflow-y-auto"
        >
          <div className="sticky top-0 px-5 py-9 flex flex-col gap-5">
            <div className="flex flex-col gap-2.5">
              <p className="text-[12px] font-semibold text-normal m-0">이 페이지 목차</p>
              <nav aria-label="섹션 바로가기" className="flex flex-col border-l border-surface">
                {activeSection.toc.map((item) => {
                  const active = effectiveActiveTocId === item.id;
                  return (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        scrollToHeading(item.id);
                      }}
                      className={`pl-3 py-1.5 text-[12px] leading-[1.45] border-l-2 -ml-px transition-colors ${
                        active
                          ? "border-[var(--hkui-sys-color-brand-fill-loud)] text-normal font-medium"
                          : "border-transparent text-quiet hover:text-normal"
                      }`}
                    >
                      {item.label}
                    </a>
                  );
                })}
              </nav>
            </div>

            <Divider />

            <div className="flex flex-col gap-2">
              <p className="text-[11.5px] font-medium text-quiet m-0">빠른 이동</p>
              {canViewSources ? (
                <Link
                  to="/builder/sources"
                  className="inline-flex items-center gap-2 text-[12.5px] text-quiet hover:text-normal transition-colors"
                >
                  <Icon name="git-branch" size={14} className="shrink-0" />
                  <span>소스 연결</span>
                </Link>
              ) : null}
              <Link
                to="/builder/plugins"
                className="inline-flex items-center gap-2 text-[12.5px] text-quiet hover:text-normal transition-colors"
              >
                <Icon name="layers" size={14} className="shrink-0" />
                <span>내 플러그인</span>
              </Link>
              <Link
                to="/builder/tester"
                className="inline-flex items-center gap-2 text-[12.5px] text-quiet hover:text-normal transition-colors"
              >
                <Icon name="workflow" size={14} className="shrink-0" />
                <span>연결 테스트</span>
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

import { useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  SegmentedControl,
  Spinner,
  Tabs,
  TabsList,
  TabsTab,
  TextField,
  Tooltip,
  useToast,
} from "@haekii-studio/ui-react";
import { RegisterAppDialog } from "@/features/apps";
import { CatalogSquareTile } from "@/features/catalog";
import { RUNTIME_EXPLORER_TABS, RUNTIME_SHORT_LABELS } from "@/features/catalog";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  AppCapability,
  AppSummaryView,
  CatalogItemSummary,
  CatalogRuntime,
  CatalogSourceOrigin,
} from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import {
  patchAppsFavoriteCache,
  restoreAppsCaches,
  snapshotAppsCaches,
} from "@/shared/lib/optimistic-apps";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DitherArtwork } from "@/shared/ui/dither-artwork";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { FlatSection } from "@/shared/ui/layout/settings-page";

type ExtensionTab = "apps" | "skills";
type SourceFilter = "all" | "official" | "org";
type CapabilityFilter = "all" | AppCapability;

const APP_CAPABILITY_LABELS: Record<AppCapability, string> = {
  ui: "화면 UI",
  mcp: "MCP",
  a2ui: "A2UI",
};

const SKILL_KIND_LABELS: Record<string, string> = {
  skill: "절차 스킬",
  guide: "상시 규칙",
  mcp: "MCP 커넥터",
  bundle: "추천 팩",
};

const SOURCE_LABELS: Record<CatalogSourceOrigin, string> = {
  official: "Haekii 공식",
  org: "우리 조직",
  external: "외부 피드",
};

export const Route = createFileRoute("/_app/catalog/")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: ExtensionTab; source?: SourceFilter; category?: string } => {
    const rawTab = search.tab;
    const rawCat = typeof search.category === "string" ? search.category.trim() : undefined;
    const tab: ExtensionTab | undefined =
      rawTab === "apps" || rawTab === "skills"
        ? rawTab
        : rawCat === "apps"
          ? "apps"
          : rawCat
            ? "skills"
            : undefined;
    const source: SourceFilter | undefined =
      search.source === "official" || search.source === "org" || search.source === "all"
        ? search.source
        : undefined;
    return { tab, source, category: rawCat };
  },
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.apps,
        queryFn: () => coworkApi.apps.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.catalogList({ size: 100 }),
        queryFn: () => coworkApi.catalog.list({ size: 100 }),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.assistantProfile,
        queryFn: () => coworkApi.assistant.getProfile(),
      }),
    ]),
  component: ExtensionsPage,
});

function resolveSourceOrigin(item: Pick<CatalogItemSummary, "sourceOrigin" | "origin" | "tags">): CatalogSourceOrigin {
  if (item.sourceOrigin) return item.sourceOrigin;
  if (item.tags.includes("haekii-official")) return "official";
  if (item.origin === "synced") return "external";
  return "org";
}

function ExtensionsPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const queryClient = useQueryClient();
  const toast = useToast();
  const isMobile = useIsMobile();
  const segmentSize = isMobile ? "m" : "s";
  const registerAppDialogRef = useRef<HTMLDialogElement>(null);
  const favInFlightRef = useRef<Set<string>>(new Set());

  const activeTab: ExtensionTab = search.tab ?? "apps";
  const [queryText, setQueryText] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>(search.source ?? "all");
  const [capabilityFilter, setCapabilityFilter] = useState<CapabilityFilter>("all");
  const [runtimeFilter, setRuntimeFilter] = useState<"all" | CatalogRuntime>("all");
  const [issuedOAuth, setIssuedOAuth] = useState<{
    appTitle: string;
    clientId: string;
    clientSecret: string;
  } | null>(null);

  const appsQuery = useQuery({
    queryKey: coworkQueryKeys.apps,
    queryFn: () => coworkApi.apps.list(),
  });

  const catalogQuery = useQuery({
    queryKey: coworkQueryKeys.catalogList({ size: 100 }),
    queryFn: () => coworkApi.catalog.list({ size: 100 }),
  });

  const profileQuery = useQuery({
    queryKey: coworkQueryKeys.assistantProfile,
    queryFn: () => coworkApi.assistant.getProfile(),
  });

  const allApps = useMemo(() => appsQuery.data ?? [], [appsQuery.data]);
  const allCatalogItems = useMemo(() => catalogQuery.data?.items ?? [], [catalogQuery.data]);
  const equippedKeys = useMemo(
    () => new Set((profileQuery.data?.equipments ?? []).map((eq) => eq.canonicalKey)),
    [profileQuery.data],
  );

  // 앱 축: 승인 대기(미설치 · 재승인) 분리 + 필터
  const pendingApprovalApps = useMemo(
    () =>
      allApps.filter(
        (a) =>
          a.approvalStatus === "pending_install" || a.approvalStatus === "pending_reapproval",
      ),
    [allApps],
  );

  const filteredApps = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return allApps.filter((app) => {
      const origin = app.sourceOrigin ?? "org";
      if (sourceFilter === "official" && origin !== "official") return false;
      if (sourceFilter === "org" && origin !== "org") return false;
      const caps = app.capabilities && app.capabilities.length > 0 ? app.capabilities : (["ui"] as AppCapability[]);
      if (capabilityFilter !== "all" && !caps.includes(capabilityFilter)) return false;
      if (!q) return true;
      return (
        app.title.toLowerCase().includes(q) ||
        app.slug.toLowerCase().includes(q) ||
        app.description.toLowerCase().includes(q) ||
        app.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [allApps, queryText, sourceFilter, capabilityFilter]);

  // 스킬 축: skill + guide + mcp (번들은 상단 추천 팩으로 분리)
  const bundleItems = useMemo(
    () => allCatalogItems.filter((item) => item.itemType === "bundle"),
    [allCatalogItems],
  );

  const skillItems = useMemo(
    () =>
      allCatalogItems.filter(
        (item) =>
          item.itemType === "skill" || item.itemType === "guide" || item.itemType === "mcp",
      ),
    [allCatalogItems],
  );

  const filteredSkills = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return skillItems.filter((item) => {
      const origin = resolveSourceOrigin(item);
      if (sourceFilter === "official" && origin !== "official") return false;
      if (sourceFilter === "org" && origin !== "org") return false;
      if (runtimeFilter !== "all" && item.runtime !== runtimeFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [skillItems, queryText, sourceFilter, runtimeFilter]);

  const approveAppMutation = useMutation({
    mutationFn: (slug: string) => coworkApi.apps.approve(slug, { installForOrg: true }),
    onSuccess: (res) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.adminNavApps }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      ]);
      if (res.oauthCredentials) {
        setIssuedOAuth({
          appTitle: res.app.title,
          clientId: res.oauthCredentials.clientId,
          clientSecret: res.oauthCredentials.clientSecret,
        });
      }
      toast.show({
        title: `'${res.app.title}' 앱을 승인·활성화했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "앱 승인에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const rejectUpdateMutation = useMutation({
    mutationFn: (slug: string) => coworkApi.apps.rejectUpdate(slug),
    onSuccess: (app) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps });
      toast.show({
        title: `'${app.title}' 변경 요청을 거절하고 기존 설정을 유지했습니다.`,
        color: "neutral",
      });
    },
  });

  const favoriteMutation = useMutation({
    mutationFn: async ({ slug, favorited }: { slug: string; favorited: boolean }) => {
      if (favorited) {
        await coworkApi.apps.removeFavorite(slug);
      } else {
        await coworkApi.apps.addFavorite(slug);
      }
      return !favorited;
    },
    onMutate: async ({ slug, favorited }) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: coworkQueryKeys.apps }),
        queryClient.cancelQueries({ queryKey: coworkQueryKeys.appFavorites }),
      ]);
      const snapshot = snapshotAppsCaches(queryClient);
      patchAppsFavoriteCache(queryClient, slug, !favorited);
      return { snapshot };
    },
    onSuccess: (next) => {
      toast.show({
        title: next ? "앱 즐겨찾기에 고정했어요." : "즐겨찾기에서 해제했어요.",
        color: next ? "success" : "neutral",
      });
    },
    onError: (err, _vars, context) => {
      if (context) {
        restoreAppsCaches(queryClient, context.snapshot);
      }
      toast.show({
        title:
          err instanceof ProblemDetailsError
            ? err.message
            : "즐겨찾기를 변경하지 못했어요. 잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
    },
    onSettled: (_data, _err, { slug }) => {
      favInFlightRef.current.delete(slug);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appFavorites }),
      ]);
    },
  });

  const handleToggleFavorite = (slug: string, favorited: boolean) => {
    if (favInFlightRef.current.has(slug)) return;
    favInFlightRef.current.add(slug);
    favoriteMutation.mutate({ slug, favorited });
  };

  const setTab = (next: ExtensionTab) => {
    void navigate({
      to: "/catalog",
      search: { tab: next, source: sourceFilter !== "all" ? sourceFilter : undefined },
      replace: true,
    });
  };

  return (
    <Page
      crumbs={[{ label: "익스텐션" }]}
      maxWidth={1000}
      borderlessChrome
      backdrop={
        <div className="cowork-store-banner-art">
          <DitherArtwork
            src="/brand/market-banner.webp"
            pixelSize={2}
            focalX={0.5}
            focalY={0.56}
            fadeBottom
            className="cowork-store-banner-dither"
          />
        </div>
      }
      actions={
        isAdmin ? (
          <Button
            variant="outlined"
            size="s"
            className="cowork-header-mobile-circle"
            aria-label="인앱 수동 등록"
            title="인앱 수동 등록"
            start={<Icon name="plus" size={16} />}
            onClick={() => registerAppDialogRef.current?.showModal()}
          >
            <span className="cowork-desktop-only">인앱 수동 등록</span>
          </Button>
        ) : null
      }
      create={
        isAdmin ? (
          <Button
            render={<Link to="/admin/git" />}
            color="brand"
            variant="accent"
            size="s"
            className="cowork-header-mobile-circle"
            aria-label="Git 저장소 연동"
            title="Git 저장소 연동"
            start={<Icon name="git-branch" size={16} />}
          >
            <span className="cowork-desktop-only">Git 연동</span>
          </Button>
        ) : null
      }
    >
      <div className="cowork-store-shell">
        {/* 에디토리얼 헤더 + 통합 검색 */}
        <header className="cowork-store-hero">
          <div className="cowork-store-hero-row">
            <div className="cowork-stack-2xs" style={{ minWidth: 0 }}>
              <h2 className="cowork-store-hero-title">익스텐션</h2>
              <p className="cowork-store-hero-sub">
                연결된 Git 저장소와 Haekii 공식 피드에서 자동 동기화되는 사내 앱과 AI 스킬을
                탐색하고 장착합니다.
              </p>
            </div>

            <div className="cowork-store-hero-search">
              <TextField
                variant="filled"
                size="s"
                aria-label="익스텐션 검색"
                placeholder={
                  activeTab === "apps"
                    ? "앱 이름, 슬러그, #태그 검색..."
                    : "스킬, 가이드, #태그 검색..."
                }
                start={<Icon name="search" size={15} />}
                end={
                  queryText ? (
                    <button
                      type="button"
                      className="cowork-table-search-clear"
                      aria-label="검색어 지우기"
                      onClick={() => setQueryText("")}
                    >
                      <Icon name="close" size={13} />
                    </button>
                  ) : undefined
                }
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
              />
            </div>
          </div>

          {/* 2축 메인 탭 (앱 · 스킬) + 출처 필터 */}
          <div className="cowork-ext-toolbar">
            <Tabs
              label="익스텐션 분류"
              variant="plain"
              size="m"
              value={activeTab}
              onValueChange={(next) => setTab(next as ExtensionTab)}
            >
              <TabsList>
                <TabsTab value="apps">
                  앱 ({allApps.length})
                  {isAdmin && pendingApprovalApps.length > 0 ? (
                    <Badge color="warning" variant="filled" size="xs" style={{ marginInlineStart: 6 }}>
                      {pendingApprovalApps.length}
                    </Badge>
                  ) : null}
                </TabsTab>
                <TabsTab value="skills">스킬 ({skillItems.length})</TabsTab>
              </TabsList>
            </Tabs>

            <div className="cowork-ext-source-chips" role="group" aria-label="출처 필터">
              {(
                [
                  { value: "all", label: "전체 출처" },
                  { value: "official", label: "Haekii 공식" },
                  { value: "org", label: "우리 조직" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className="cowork-source-chip"
                  data-active={sourceFilter === opt.value ? "" : undefined}
                  onClick={() => setSourceFilter(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* OAuth 클라이언트 최초 발급 자격증명 1회 표시 */}
        {issuedOAuth ? (
          <div className="cowork-stack-xs">
            <Callout color="success" size="s">
              <div className="cowork-row-between">
                <strong>
                  &lsquo;{issuedOAuth.appTitle}&rsquo; OAuth 2.0 SSO 클라이언트가 발급되었습니다
                </strong>
                <Button
                  type="button"
                  variant="plain"
                  size="xs"
                  onClick={() => setIssuedOAuth(null)}
                >
                  닫기
                </Button>
              </div>
              <p>Client Secret은 보안을 위해 지금 1회만 표시됩니다. 앱 서버 환경변수에 저장하세요.</p>
            </Callout>
            <CodeSnippet
              title="발급된 OAuth 자격증명"
              code={`COWORK_OAUTH_CLIENT_ID=${issuedOAuth.clientId}\nCOWORK_OAUTH_CLIENT_SECRET=${issuedOAuth.clientSecret}`}
            />
          </div>
        ) : null}

        {/* =============================================================== */}
        {/* 축 1: 앱 (Apps)                                                  */}
        {/* =============================================================== */}
        {activeTab === "apps" ? (
          <div className="cowork-stack-l">
            {/* 관리자용 보안 승인 게이트 배너 (최초 미설치 · 스코프/Origin 변경 재승인) */}
            {isAdmin && pendingApprovalApps.length > 0 ? (
              <section className="cowork-pending-banner" aria-label="앱 설치 및 보안 재승인 대기">
                <div className="cowork-row-between">
                  <div className="cowork-row" style={{ gap: "8px" }}>
                    <Icon name="shield" variant="duotone" size={18} />
                    <strong>관리자 승인이 필요한 앱 ({pendingApprovalApps.length})</strong>
                  </div>
                  <Badge color="warning" variant="filled-outlined" size="xs">
                    SSO 보안 경계
                  </Badge>
                </div>

                {pendingApprovalApps.map((app) => {
                  const isReapproval = app.approvalStatus === "pending_reapproval";
                  return (
                    <div key={app.id} className="cowork-pending-row">
                      <div className="cowork-stack-2xs" style={{ minWidth: 0, flex: "1 1 280px" }}>
                        <div className="cowork-row" style={{ gap: "6px", flexWrap: "wrap" }}>
                          <strong>{app.title}</strong>
                          <span className="cowork-mono cowork-muted">/{app.slug}</span>
                          <Badge
                            color={isReapproval ? "danger" : "warning"}
                            variant="filled"
                            size="xs"
                          >
                            {isReapproval ? "스코프·Origin 변경 재승인 대기" : "Git 감지 · 미설치"}
                          </Badge>
                        </div>
                        {isReapproval && app.pendingManifest?.reasons?.length ? (
                          <div className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                            {app.pendingManifest.reasons.join(" · ")}
                          </div>
                        ) : (
                          <div className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                            {app.launchUrl} ·{" "}
                            {app.authMode === "oauth"
                              ? `OAuth 스코프: ${app.requestedScopes.join(", ")}`
                              : "무인증 (Tier 1)"}
                          </div>
                        )}
                      </div>

                      <div className="cowork-row" style={{ gap: "6px" }}>
                        {isReapproval ? (
                          <Button
                            type="button"
                            variant="outlined"
                            size="xs"
                            loading={
                              rejectUpdateMutation.isPending &&
                              rejectUpdateMutation.variables === app.slug
                            }
                            onClick={() => rejectUpdateMutation.mutate(app.slug)}
                          >
                            변경 거절
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          color="brand"
                          variant="accent"
                          size="xs"
                          loading={
                            approveAppMutation.isPending &&
                            approveAppMutation.variables === app.slug
                          }
                          onClick={() => approveAppMutation.mutate(app.slug)}
                        >
                          {isReapproval ? "변경 재승인" : "설치 · SSO 활성화"}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </section>
            ) : null}

            {/* 능력 배지 필터 */}
            <div className="cowork-ext-subfilter-bar">
              <SegmentedControl
                label="앱 능력 필터"
                size={segmentSize}
                fit="content"
                value={capabilityFilter}
                onValueChange={(v) => setCapabilityFilter(v as CapabilityFilter)}
                options={[
                  { value: "all", label: "전체 능력" },
                  { value: "ui", label: "화면 UI" },
                  { value: "mcp", label: "MCP" },
                  { value: "a2ui", label: "A2UI" },
                ]}
              />
              <span className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                {filteredApps.length}개 앱
              </span>
            </div>

            {appsQuery.isLoading ? (
              <div className="cowork-row" style={{ justifyContent: "center", padding: "48px 0" }}>
                <Spinner label="앱 목록 불러오는 중" />
              </div>
            ) : filteredApps.length === 0 ? (
              <CoworkEmptyState
                kind={queryText.trim() || capabilityFilter !== "all" ? "search" : "empty"}
                title={
                  queryText.trim() || capabilityFilter !== "all"
                    ? "조건에 맞는 앱이 없습니다"
                    : "연결된 업무 앱이 없습니다"
                }
                description="사내 Git 저장소 루트에 cowork-app.json을 푸시하거나 Git 연동에서 저장소를 연결하면 자동으로 감지됩니다."
                actions={
                  isAdmin ? (
                    <div className="cowork-row" style={{ gap: "8px" }}>
                      <Button
                        render={<Link to="/admin/git" />}
                        color="brand"
                        variant="accent"
                        size="s"
                        start={<Icon name="git-branch" size={14} />}
                      >
                        Git 저장소 연결
                      </Button>
                      <Button
                        variant="outlined"
                        size="s"
                        onClick={() => registerAppDialogRef.current?.showModal()}
                      >
                        수동 등록
                      </Button>
                    </div>
                  ) : null
                }
              />
            ) : (
              <div className="cowork-store-featured-grid">
                {filteredApps.map((app) => (
                  <AppExtensionCard
                    key={app.id}
                    app={app}
                    onToggleFavorite={() =>
                      handleToggleFavorite(app.slug, Boolean(app.favorited))
                    }
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          /* =============================================================== */
          /* 축 2: 스킬 (Skills + Guides + 추천 팩)                           */
          /* =============================================================== */
          <div className="cowork-stack-l">
            {bundleItems.length > 0 && !queryText.trim() && sourceFilter === "all" ? (
              <FlatSection title={`추천 팩 (${bundleItems.length})`}>
                <div className="cowork-store-featured-grid">
                  {bundleItems.map((bundle) => (
                    <SkillExtensionCard
                      key={bundle.id}
                      item={bundle}
                      equipped={equippedKeys.has(bundle.canonicalKey)}
                    />
                  ))}
                </div>
              </FlatSection>
            ) : null}

            <div className="cowork-ext-subfilter-bar">
              <SegmentedControl
                label="실행 환경 필터"
                size={segmentSize}
                fit="content"
                value={runtimeFilter}
                onValueChange={(v) => setRuntimeFilter(v as "all" | CatalogRuntime)}
                options={[...RUNTIME_EXPLORER_TABS]}
              />
              <span className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                {filteredSkills.length}개 스킬 · 규칙
              </span>
            </div>

            {catalogQuery.isLoading ? (
              <div className="cowork-row" style={{ justifyContent: "center", padding: "48px 0" }}>
                <Spinner label="스킬 목록 불러오는 중" />
              </div>
            ) : filteredSkills.length === 0 ? (
              <CoworkEmptyState
                kind={
                  queryText.trim() || sourceFilter !== "all" || runtimeFilter !== "all"
                    ? "search"
                    : "empty"
                }
                title={
                  queryText.trim() || sourceFilter !== "all" || runtimeFilter !== "all"
                    ? "조건에 맞는 스킬이 없습니다"
                    : "동기화된 스킬이 없습니다"
                }
                description="Git 연동에서 사내 저장소를 연결하거나 Haekii 공식 스킬 피드를 동기화하면 자동으로 채워집니다."
                actions={
                  isAdmin ? (
                    <Button
                      render={<Link to="/admin/git" />}
                      color="brand"
                      variant="accent"
                      size="s"
                      start={<Icon name="git-branch" size={14} />}
                    >
                      Git 연동 · 공식 피드 보기
                    </Button>
                  ) : null
                }
              />
            ) : (
              <div className="cowork-store-featured-grid">
                {filteredSkills.map((item) => (
                  <SkillExtensionCard
                    key={item.id}
                    item={item}
                    equipped={equippedKeys.has(item.canonicalKey)}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <RegisterAppDialog dialogRef={registerAppDialogRef} />
    </Page>
  );
}

function AppExtensionCard({
  app,
  onToggleFavorite,
}: {
  app: AppSummaryView;
  onToggleFavorite: () => void;
}) {
  const caps =
    app.capabilities && app.capabilities.length > 0 ? app.capabilities : (["ui"] as AppCapability[]);
  const isPendingInstall = app.approvalStatus === "pending_install";
  const isPendingReapproval = app.approvalStatus === "pending_reapproval";

  return (
    <Link
      to="/catalog/$itemType/$slug"
      params={{ itemType: "app", slug: app.slug }}
      className="cowork-ext-card"
    >
      <div className="cowork-ext-card-top">
        <CatalogSquareTile
          item={{
            canonicalKey: app.canonicalKey,
            itemType: "app",
            slug: app.slug,
            title: app.title,
            iconUrl: app.iconUrl,
            screenshots: [],
            tags: app.tags,
            version: app.version,
          }}
          size="compact"
        />

        <div className="cowork-row" style={{ gap: "4px", alignItems: "center" }}>
          {isPendingInstall ? (
            <Badge color="warning" variant="filled" size="xs">
              미설치
            </Badge>
          ) : isPendingReapproval ? (
            <Badge color="danger" variant="filled" size="xs">
              재승인 필요
            </Badge>
          ) : app.sourceDisconnected ? (
            <Badge color="warning" variant="outlined" size="xs">
              원본 끊김
            </Badge>
          ) : null}

          {!isPendingInstall ? (
            <Tooltip content={app.favorited ? "즐겨찾기 해제" : "사이드바 즐겨찾기"}>
              <button
                type="button"
                className="cowork-app-fav-btn"
                data-favorited={app.favorited ? "" : undefined}
                aria-label={app.favorited ? `${app.title} 즐겨찾기 해제` : `${app.title} 즐겨찾기 추가`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleFavorite();
                }}
              >
                <Icon name="star" variant={app.favorited ? "solid" : "linear"} size={15} />
              </button>
            </Tooltip>
          ) : null}
        </div>
      </div>

      <div className="cowork-ext-card-body">
        <div className="cowork-ext-card-title">{app.title}</div>
        <p className="cowork-ext-card-desc">{app.description}</p>
      </div>

      <div className="cowork-ext-card-foot">
        <div className="cowork-cap-badges">
          {caps.map((cap) => (
            <Badge
              key={cap}
              color={cap === "mcp" ? "brand" : cap === "a2ui" ? "success" : "neutral"}
              variant="outlined"
              size="xs"
            >
              {APP_CAPABILITY_LABELS[cap]}
            </Badge>
          ))}
        </div>
        <span className="cowork-mono cowork-tabular">v{app.version}</span>
      </div>
    </Link>
  );
}

function SkillExtensionCard({
  item,
  equipped,
}: {
  item: CatalogItemSummary;
  equipped: boolean;
}) {
  const sourceOrigin = resolveSourceOrigin(item);

  return (
    <Link
      to="/catalog/$itemType/$slug"
      params={{ itemType: item.itemType, slug: item.slug }}
      className="cowork-ext-card"
    >
      <div className="cowork-ext-card-top">
        <CatalogSquareTile item={item} size="compact" />
        <div className="cowork-row" style={{ gap: "4px" }}>
          <Badge
            color={sourceOrigin === "official" ? "brand" : "neutral"}
            variant="filled-outlined"
            size="xs"
          >
            {SOURCE_LABELS[sourceOrigin]}
          </Badge>
          {equipped ? (
            <Badge color="success" variant="filled" size="xs">
              장착됨
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="cowork-ext-card-body">
        <div className="cowork-ext-card-title">{item.title}</div>
        <p className="cowork-ext-card-desc">{item.description}</p>
      </div>

      <div className="cowork-ext-card-foot">
        <div className="cowork-cap-badges">
          <Badge variant="outlined" size="xs">
            {SKILL_KIND_LABELS[item.itemType] ?? item.itemType}
          </Badge>
          <span>{RUNTIME_SHORT_LABELS[item.runtime]}</span>
        </div>
        <span className="cowork-mono cowork-tabular">v{item.version}</span>
      </div>
    </Link>
  );
}

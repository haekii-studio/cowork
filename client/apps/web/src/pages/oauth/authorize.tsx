import { useMemo, useState } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  Divider,
  SegmentedControl,
  Spinner,
} from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { fellowApi, meQueryOptions } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { OAuthScope } from "@/shared/api/types";
import { groupOAuthScopes } from "@/shared/lib/oauth-scopes";
import { FellowEntryBrandMark, EntryStageShell } from "@/shared/ui/entry-stage-shell";
import { Icon } from "@/shared/ui/icon";

interface AuthorizeSearch {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  scope?: string;
  state?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  resource?: string;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function buildCallbackUrl(redirectUri: string, params: Record<string, string | undefined>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

export const Route = createFileRoute("/oauth/authorize")({
  validateSearch: (search: Record<string, unknown>): AuthorizeSearch => ({
    response_type: asString(search.response_type),
    client_id: asString(search.client_id),
    redirect_uri: asString(search.redirect_uri),
    scope: asString(search.scope),
    state: asString(search.state),
    code_challenge: asString(search.code_challenge),
    code_challenge_method: asString(search.code_challenge_method),
    resource: asString(search.resource),
  }),
  beforeLoad: async ({ context, location }) => {
    try {
      await context.queryClient.ensureQueryData(meQueryOptions());
    } catch {
      const returnPath = `${location.pathname}${location.searchStr ?? ""}`;
      throw redirect({
        to: "/login",
        search: { redirect: returnPath },
      });
    }
  },
  component: OAuthAuthorizePage,
});

/**
 * Fellow CLI 및 외부 클라이언트 OAuth 2.1 (PKCE S256) 연결 동의 화면 (/oauth/authorize).
 * 클라이언트 정보와 등록된 redirect_uri를 검증한 뒤 사용자가 허용/거절을 선택합니다.
 */
function OAuthAuthorizePage() {
  const search = Route.useSearch();
  const branding = useWorkspaceBranding();
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [projectScopeMode, setProjectScopeMode] = useState<"all" | "selected">("all");
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);

  const validationError = useMemo(() => {
    if (search.response_type !== "code") {
      return "지원하지 않는 response_type이에요. authorization_code(code) 흐름만 지원해요.";
    }
    if (!search.client_id) {
      return "client_id 파라미터가 빠져 있어요.";
    }
    if (!search.redirect_uri) {
      return "redirect_uri 파라미터가 빠져 있어요.";
    }
    if (!search.code_challenge || search.code_challenge.length < 43) {
      return "유효한 PKCE code_challenge가 필요해요.";
    }
    if (search.code_challenge_method !== "S256") {
      return "OAuth 2.1 보안 기준상 S256 PKCE만 허용돼요.";
    }
    return null;
  }, [search]);

  const clientQuery = useQuery({
    queryKey: ["oauth", "client-preview", search.client_id ?? ""],
    queryFn: () => fellowApi.oauth.getClientPreview(search.client_id!),
    enabled: !validationError && Boolean(search.client_id),
    retry: false,
  });

  const redirectMismatch = useMemo(() => {
    if (!clientQuery.data || !search.redirect_uri) return false;
    return !clientQuery.data.redirectUris.includes(search.redirect_uri);
  }, [clientQuery.data, search.redirect_uri]);

  const requestedScopes = useMemo<OAuthScope[]>(() => {
    if (!clientQuery.data) return [];
    const allowedSet = new Set<string>(clientQuery.data.allowedScopes);
    if (!search.scope) {
      return [...clientQuery.data.allowedScopes];
    }
    const parsed = search.scope
      .split(/\s+/)
      .filter((s): s is OAuthScope => allowedSet.has(s));
    return Array.from(new Set(parsed));
  }, [clientQuery.data, search.scope]);

  const scopeGroups = useMemo(() => groupOAuthScopes(requestedScopes), [requestedScopes]);

  const unknownScopeError = useMemo(() => {
    if (!clientQuery.data || !search.scope) return null;
    const allowedSet = new Set<string>(clientQuery.data.allowedScopes);
    const invalid = search.scope.split(/\s+/).filter((s) => s && !allowedSet.has(s));
    return invalid.length > 0
      ? `요청된 권한 중 허용되지 않은 항목이 있어요: ${invalid.join(", ")}`
      : null;
  }, [clientQuery.data, search.scope]);

  const needsProjectScope = requestedScopes.includes("mcp:read");

  const projectsQuery = useQuery({
    queryKey: ["oauth", "projects-scope"],
    queryFn: () => fellowApi.projects.list(),
    enabled: !validationError && Boolean(clientQuery.data) && needsProjectScope,
    retry: false,
  });

  const toggleProjectId = (projectId: string) => {
    setSelectedProjectIds((prev) =>
      prev.includes(projectId) ? prev.filter((id) => id !== projectId) : [...prev, projectId],
    );
  };

  const projectScopeInvalid =
    needsProjectScope &&
    (projectsQuery.data?.length ?? 0) > 0 &&
    projectScopeMode === "selected" &&
    selectedProjectIds.length === 0;

  const handleApprove = async () => {
    if (!search.client_id || !search.redirect_uri || !search.code_challenge) return;
    if (projectScopeInvalid) return;
    setActionError(null);
    setSubmitting(true);
    try {
      const allowedProjectIds =
        needsProjectScope && projectScopeMode === "selected" ? selectedProjectIds : null;
      const res = await fellowApi.oauth.authorizeDecide({
        clientId: search.client_id,
        scopes: requestedScopes,
        codeChallenge: search.code_challenge,
        codeChallengeMethod: "S256",
        redirectUri: search.redirect_uri,
        resource: search.resource,
        allowedProjectIds,
        approve: true,
      });
      if (res.status !== "authorized" || !res.code) {
        setActionError("인가 코드를 발급하지 못했어요. 다시 시도해 주세요.");
        return;
      }
      const nextUrl = buildCallbackUrl(search.redirect_uri, {
        code: res.code,
        state: search.state,
      });
      window.location.assign(nextUrl);
    } catch (err) {
      setActionError(
        err instanceof ProblemDetailsError
          ? err.message
          : "연결 허용 처리 중 문제가 생겼어요.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeny = () => {
    if (!search.redirect_uri || redirectMismatch) return;
    const nextUrl = buildCallbackUrl(search.redirect_uri, {
      error: "access_denied",
      error_description: "User denied the request",
      state: search.state,
    });
    window.location.assign(nextUrl);
  };

  const fatalError =
    validationError ??
    (clientQuery.isError
      ? "등록되지 않았거나 비활성화된 OAuth 클라이언트예요."
      : null) ??
    (redirectMismatch ? "등록된 redirect_uri와 일치하지 않아 연결을 중단했어요." : null) ??
    unknownScopeError;

  return (
    <EntryStageShell
      ariaLabel="외부 클라이언트 연결 승인"
      constrained
      mobileBannerHeight={188}
      mobileOverlapClass="-mt-6"
      footer={
        <div className="flex items-center gap-2 shrink-0">
          <FellowEntryBrandMark branding={branding} />
          <span className="text-[13px] font-medium text-normal truncate">{branding.name}</span>
        </div>
      }
    >
      <header className="flex flex-col gap-1.5 shrink-0">
        <h1 className="text-[24px] leading-[32px] font-semibold tracking-[-0.025em] text-normal break-keep">
          외부 클라이언트 연결을 허용할까요?
        </h1>
        <p className="text-[14px] leading-5 text-quiet break-keep">
          요청한 권한 범위를 확인한 뒤 승인 여부를 선택해 주세요.
        </p>
      </header>

      {clientQuery.isLoading ? (
        <div className="flex items-center gap-2.5 py-6 text-[13.5px] text-quiet">
          <Spinner size="s" label="클라이언트 정보 확인 중" />
          <span>연결 요청 정보를 확인하고 있어요...</span>
        </div>
      ) : fatalError ? (
        <Callout color="danger" size="s" role="alert">
          <p>{fatalError}</p>
        </Callout>
      ) : clientQuery.data ? (
        <div className="flex flex-col gap-4 min-h-0 flex-1">
          {actionError ? (
            <Callout color="danger" size="s" role="alert" className="shrink-0">
              <p>{actionError}</p>
            </Callout>
          ) : null}

          <div className="rounded-field bg-surface-lowered px-3.5 py-2.5 flex flex-col gap-0.5 shrink-0">
            <span className="text-[11.5px] text-quiet">연결 요청 클라이언트</span>
            <strong className="text-[14.5px] font-semibold text-normal truncate">
              {clientQuery.data.name}
            </strong>
            <span className="text-[11.5px] font-mono text-quiet truncate">
              {search.redirect_uri}
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto flex flex-col gap-3 pr-0.5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-quiet">요청 권한</span>
                <span className="text-[11.5px] text-quiet">
                  총 {requestedScopes.length}개 · 항목을 눌러 상세 확인
                </span>
              </div>

              <div className="rounded-field bg-surface-lowered overflow-hidden">
                {scopeGroups.map((group, idx) => (
                  <div key={group.id}>
                    {idx > 0 ? <Divider decorative /> : null}
                    <details className="group">
                      <summary className="list-none flex items-center gap-2.5 px-3.5 py-2.5 cursor-pointer select-none [&::-webkit-details-marker]:hidden">
                        <span className="w-7 h-7 rounded-selector bg-surface flex items-center justify-center text-normal shrink-0">
                          <Icon name={group.icon} variant="duotone" size={15} />
                        </span>
                        <span className="text-[13.5px] font-medium text-normal truncate min-w-0 flex-1">
                          {group.label}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {group.items.map((item) => (
                            <Badge
                              key={item.scope}
                              size="xs"
                              variant="filled"
                              color={item.isWrite ? "brand" : "neutral"}
                              shape="pill"
                            >
                              {item.shortLabel}
                            </Badge>
                          ))}
                        </div>
                        <Icon
                          name="chevron-down"
                          variant="linear"
                          size={14}
                          className="text-quiet shrink-0 transition-transform duration-150 group-open:rotate-180"
                        />
                      </summary>
                      <div className="px-3.5 pb-3 pt-1.5 flex flex-col gap-2">
                        {group.items.map((item) => (
                          <div
                            key={item.scope}
                            className="rounded-selector bg-surface px-3 py-2 flex flex-col gap-0.5 min-w-0"
                          >
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <span className="text-[12.5px] font-medium text-normal truncate">
                                {item.meta.label}
                              </span>
                              <span className="text-[11px] font-mono text-quiet shrink-0">
                                {item.scope}
                              </span>
                            </div>
                            <p className="text-[11.5px] text-quiet leading-4">
                              {item.meta.description}
                            </p>
                          </div>
                        ))}
                      </div>
                    </details>
                  </div>
                ))}
              </div>
            </div>

            {needsProjectScope && projectsQuery.data && projectsQuery.data.length > 0 ? (
              <div className="flex flex-col gap-2.5">
                <span className="text-[12.5px] font-medium text-quiet">접근 허용 프로젝트</span>
                <SegmentedControl
                  label="접근 허용 프로젝트 범위"
                  size="s"
                  fit="equal"
                  value={projectScopeMode}
                  onValueChange={(next) => setProjectScopeMode(next as "all" | "selected")}
                  options={[
                    { value: "all", label: "모든 허용 프로젝트" },
                    { value: "selected", label: "선택한 프로젝트만" },
                  ]}
                />
                {projectScopeMode === "selected" ? (
                  <div className="flex flex-col gap-2 rounded-field bg-surface-lowered px-3.5 py-2.5 max-h-48 overflow-y-auto">
                    {projectsQuery.data.map((project) => (
                      <label
                        key={project.id}
                        className="flex items-center gap-2.5 text-[13px] text-normal cursor-pointer min-w-0"
                      >
                        <Checkbox
                          checked={selectedProjectIds.includes(project.id)}
                          onChange={() => toggleProjectId(project.id)}
                        />
                        <span className="truncate font-medium">{project.name}</span>
                        <span className="text-[12px] font-mono text-quiet shrink-0">
                          {project.slug}
                        </span>
                      </label>
                    ))}
                    {selectedProjectIds.length === 0 ? (
                      <p className="text-[12px] text-danger pt-1">
                        최소 1개 이상의 프로젝트를 선택해 주세요.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="shrink-0 flex items-center gap-2.5 pt-1">
            <Button
              variant="filled"
              size="l"
              disabled={submitting}
              onClick={handleDeny}
              className="flex-1"
            >
              거절
            </Button>
            <Button
              variant="accent"
              color="brand"
              size="l"
              disabled={submitting || requestedScopes.length === 0 || projectScopeInvalid}
              onClick={() => void handleApprove()}
              className="flex-1"
            >
              {submitting ? "연결 중..." : "연결 허용"}
            </Button>
          </div>
        </div>
      ) : null}
    </EntryStageShell>
  );
}

import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Callout, Checkbox, Spinner, TextField, useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { DeviceType, PatScope, PatView, UserSessionView } from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { OAUTH_SCOPE_MAP } from "@/shared/lib/oauth-scopes";
import { isAdminRole } from "@/shared/lib/permissions";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PLACEHOLDER,
  validateNewPassword,
} from "@/shared/lib/password-policy";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { Icon, type IconName } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";

function deviceIcon(type: DeviceType): IconName {
  if (type === "mobile") return "smartphone";
  if (type === "tablet") return "tablet";
  return "monitor";
}

export const Route = createFileRoute("/_app/account/developer")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.tokens,
        queryFn: () => coworkApi.tokens.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.oauthGrants,
        queryFn: () => coworkApi.oauth.listGrants(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.mySessions,
        queryFn: () => coworkApi.auth.listMySessions(),
      }),
    ]),
  component: AccountSecurityDeveloperPage,
});

const MEMBER_SCOPES: Array<{ scope: PatScope; label: string }> = [
  { scope: "mcp:read", label: "mcp:read · MCP 기본 연결 (필수)" },
  { scope: "ontology:read", label: "ontology:read · 회사 지식 조회" },
  { scope: "ontology:propose", label: "ontology:propose · 회사 지식 등록 요청" },
  { scope: "catalog:read", label: "catalog:read · 플러그인 · 스킬 · 규칙 조회" },
  { scope: "projects:write", label: "projects:write · 프로젝트 온보딩 (권장)" },
];

const ADMIN_EXTRA_SCOPES: Array<{ scope: PatScope; label: string }> = [
  { scope: "ontology:write", label: "ontology:write · 회사 지식 수정 · 승인" },
  { scope: "catalog:write", label: "catalog:write · 플러그인 등록 · Git 동기화" },
];

/**
 * S-5(개인). 보안 · 연결 · 토큰 (/account/developer).
 * 비밀번호 변경, 로그인 기기(멀티 디바이스), 연결된 외부 제품(SSO), 로컬 에이전트 MCP 토큰(PAT)을 통합 관리해요.
 */
function AccountSecurityDeveloperPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [createTokenOpen, setCreateTokenOpen] = useState(false);
  const [tokenName, setTokenName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState("90");
  const [selectedScopes, setSelectedScopes] = useState<PatScope[]>([
    "mcp:read",
    "ontology:read",
    "ontology:propose",
    "catalog:read",
    "projects:write",
  ]);
  const [issuedRawToken, setIssuedRawToken] = useState<string | null>(null);
  const [tokenFormError, setTokenFormError] = useState<string | null>(null);
  const [pendingRevokePat, setPendingRevokePat] = useState<PatView | null>(null);

  const sessionsQuery = useQuery({
    queryKey: coworkQueryKeys.mySessions,
    queryFn: () => coworkApi.auth.listMySessions(),
  });
  const grantsQuery = useQuery({
    queryKey: coworkQueryKeys.oauthGrants,
    queryFn: () => coworkApi.oauth.listGrants(),
  });
  const tokensQuery = useQuery({
    queryKey: coworkQueryKeys.tokens,
    queryFn: () => coworkApi.tokens.list(),
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId: string) => coworkApi.auth.revokeMySession(sessionId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.mySessions });
      toast.show({ title: "선택한 기기를 로그아웃했어요.", color: "success" });
    },
  });

  const revokeOthersMutation = useMutation({
    mutationFn: () => coworkApi.auth.revokeOtherSessions(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.mySessions });
      toast.show({
        title:
          res.revokedCount > 0
            ? `다른 기기 ${res.revokedCount}대를 로그아웃했어요.`
            : "로그아웃할 다른 기기가 없어요.",
        color: "success",
      });
    },
  });

  const revokeGrantMutation = useMutation({
    mutationFn: (clientId: string) => coworkApi.oauth.revokeGrant(clientId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.oauthGrants });
      toast.show({ title: "외부 제품 연결을 해제했어요.", color: "success" });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: (payload: { currentPassword: string; newPassword: string }) =>
      coworkApi.auth.changePassword(payload),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordError(null);
      setPasswordOpen(false);
      toast.show({ title: "비밀번호를 변경했어요.", color: "success" });
    },
    onError: (err) => {
      setPasswordError(
        err instanceof ProblemDetailsError ? err.message : "비밀번호를 변경하지 못했어요.",
      );
    },
  });

  const createTokenMutation = useMutation({
    mutationFn: coworkApi.tokens.create,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.tokens });
      setIssuedRawToken(res.rawToken);
      setTokenName("");
      setTokenFormError(null);
      setCreateTokenOpen(false);
      toast.show({
        title: "새 액세스 토큰을 발급했어요.",
        description: "토큰 원문은 지금 화면에서만 1회 표시돼요.",
        color: "success",
      });
    },
    onError: (err) => {
      setTokenFormError(
        err instanceof ProblemDetailsError ? err.message : "토큰을 발급하지 못했어요.",
      );
    },
  });

  const revokeTokenMutation = useMutation({
    mutationFn: coworkApi.tokens.revoke,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.tokens });
      toast.show({ title: "토큰을 폐기했어요.", color: "neutral" });
    },
  });

  const handlePasswordSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    const validationError = validateNewPassword(newPassword);
    if (validationError) {
      setPasswordError(validationError);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("새 비밀번호 확인이 일치하지 않아요.");
      return;
    }
    changePasswordMutation.mutate({ currentPassword, newPassword });
  };

  const handleTokenSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTokenFormError(null);
    const days = Number.parseInt(expiresInDays, 10);
    createTokenMutation.mutate({
      name: tokenName.trim(),
      scopes: selectedScopes,
      expiresInDays: Number.isFinite(days) && days > 0 ? days : null,
    });
  };

  const handleLogout = async () => {
    await coworkApi.auth.logout();
    queryClient.removeQueries({ queryKey: coworkQueryKeys.me });
    queryClient.removeQueries({ queryKey: coworkQueryKeys.mySessions });
    toast.show({ title: "로그아웃했어요.", color: "neutral" });
    await navigate({ to: "/login" });
  };

  const toggleScope = (scope: PatScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const sessions: UserSessionView[] = sessionsQuery.data?.items ?? [];
  const otherSessionCount = sessions.filter((s) => !s.isCurrent).length;
  const grants = grantsQuery.data ?? [];
  const tokens = tokensQuery.data ?? [];
  const availableScopes = isAdmin ? [...MEMBER_SCOPES, ...ADMIN_EXTRA_SCOPES] : MEMBER_SCOPES;

  const mcpBaseUrl =
    typeof window !== "undefined" ? `${window.location.origin}/mcp` : "https://cowork.example/mcp";

  const globalMcpJson = JSON.stringify(
    {
      mcpServers: {
        cowork: {
          type: "http",
          url: mcpBaseUrl,
          headers: {
            Authorization: "Bearer ${COWORK_PAT}",
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <SettingsPageFrame
      title="보안 · 연결 · 토큰"
      mobileTitle="보안 · 연결"
      backTo="/account"
      description="로그인 보안, 외부 제품 SSO 권한, 로컬 코딩 에이전트 MCP 토큰을 관리해요."
    >
      {/* 1. 비밀번호 · 기기 세션 */}
      <section aria-label="비밀번호 및 기기" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-surface">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="text-[13.5px] font-medium text-normal">비밀번호 · 이메일 2단계 인증</h2>
            <span className="text-[12.5px] text-quiet">
              비밀번호는 영문·숫자 포함 8자 이상 또는 12자 이상으로 유지해요.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              className="cowork-btn-secondary h-9 px-3.5"
              onClick={() => {
                setPasswordError(null);
                setPasswordOpen(true);
              }}
            >
              비밀번호 변경
            </button>
            <button
              type="button"
              className="cowork-btn-secondary h-9 px-3.5 text-danger"
              onClick={() => void handleLogout()}
            >
              로그아웃
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold tracking-[0.02em] text-quiet">
              로그인된 기기 ({sessions.length} / {sessionsQuery.data?.maxDevices ?? 5})
            </span>
            {otherSessionCount > 0 ? (
              <button
                type="button"
                onClick={() => revokeOthersMutation.mutate()}
                disabled={revokeOthersMutation.isPending}
                className="inline-flex items-center min-h-9 px-2 -mr-2 text-[12px] font-medium text-danger hover:underline"
              >
                다른 기기 모두 로그아웃
              </button>
            ) : null}
          </div>

          {sessionsQuery.isLoading ? (
            <div className="py-4">
              <Spinner size="s" label="로그인된 기기 불러오는 중" />
            </div>
          ) : sessions.length === 0 ? (
            <p className="text-[13px] text-quiet py-2 m-0">표시할 기기 세션이 없어요.</p>
          ) : (
            <div className="flex flex-col divide-y divide-surface">
              {sessions.map((sess) => (
                <div key={sess.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-[8px] bg-surface-lowered inline-flex items-center justify-center shrink-0 text-quiet">
                      <Icon name={deviceIcon(sess.deviceType)} variant="duotone" size={18} />
                    </span>
                    <div className="flex flex-col min-w-0">
                      <span className="text-[13.5px] font-medium text-normal truncate">
                        {sess.deviceName}
                      </span>
                      <span className="text-[12px] text-quiet truncate">
                        최근 활동 {formatRelativeDate(sess.lastSeenAt)}
                        {sess.ipAddress ? ` · ${sess.ipAddress}` : ""}
                      </span>
                    </div>
                  </div>
                  {sess.isCurrent ? (
                    <span className="inline-flex items-center h-6 px-2.5 rounded-full bg-surface-lowered text-[11.5px] font-medium text-normal shrink-0">
                      현재
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={revokeSessionMutation.isPending}
                      onClick={() => revokeSessionMutation.mutate(sess.id)}
                      className="cowork-btn-secondary min-h-9 md:min-h-0 h-9 md:h-8 px-3 text-danger shrink-0"
                    >
                      로그아웃
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 2. 연결된 외부 제품 (Cowork SSO) */}
      <section
        aria-label="연결된 외부 제품"
        className="border-t border-surface pt-6 flex flex-col gap-3"
      >
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
            연결된 외부 제품 (Cowork SSO)
          </h2>
          <p className="text-[12.5px] text-quiet">
            내 Cowork 계정으로 연결을 승인한 제품이에요. 해제하면 토큰이 바로 폐기돼요.
          </p>
        </div>

        {grantsQuery.isLoading ? (
          <div className="py-4">
            <Spinner size="s" label="연결된 제품 불러오는 중" />
          </div>
        ) : grants.length === 0 ? (
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-[13px] text-quiet">연결된 외부 제품이 아직 없어요.</span>
            <Link to="/plugins" className="cowork-btn-secondary min-h-9 md:min-h-0 h-9 md:h-8 px-3 shrink-0">
              플러그인 보기
            </Link>
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-surface">
            {grants.map((grant) => (
              <div key={grant.id} className="py-3 flex items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[13.5px] font-medium text-normal truncate">
                    {grant.appName}
                  </span>
                  <span className="text-[12px] text-quiet truncate">
                    {grant.approvedScopes
                      .map((scope) => OAUTH_SCOPE_MAP[scope]?.label ?? scope)
                      .join(" · ")}{" "}
                    스코프
                  </span>
                </div>
                <button
                  type="button"
                  disabled={revokeGrantMutation.isPending}
                  onClick={() => revokeGrantMutation.mutate(grant.clientId)}
                  className="cowork-btn-secondary min-h-9 md:min-h-0 h-9 md:h-8 px-3 text-danger shrink-0"
                >
                  연결 해제
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. 로컬 에이전트 MCP 토큰 (PAT) */}
      <section
        aria-label="로컬 에이전트 MCP 토큰"
        className="border-t border-surface pt-6 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
              로컬 에이전트 MCP 토큰 (PAT)
            </h2>
            <p className="text-[12.5px] text-quiet">
              Claude Code · Codex · Cursor에서 Cowork MCP에 연결할 때 써요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setTokenFormError(null);
              setCreateTokenOpen(true);
            }}
            className="h-9 px-3.5 rounded-[8px] bg-brand hover:opacity-90 text-brand-on-loud text-[13px] font-medium shrink-0"
          >
            + 토큰 발급
          </button>
        </div>

        {issuedRawToken ? (
          <div className="flex flex-col gap-2">
            <Callout color="warning" variant="filled-outlined">
              <p>
                토큰 원문은 지금 화면에서만 1회 표시돼요. 복사해서{" "}
                <code className="font-mono">COWORK_PAT</code> 환경변수에 보관해 주세요.
              </p>
            </Callout>
            <CodeSnippet title="발급된 액세스 토큰 (1회 표시)" code={issuedRawToken} />
          </div>
        ) : null}

        {tokensQuery.isLoading ? (
          <div className="py-4">
            <Spinner size="s" label="토큰 목록 불러오는 중" />
          </div>
        ) : tokens.length === 0 ? (
          <p className="text-[13px] text-quiet py-1 m-0">
            아직 발급된 액세스 토큰이 없어요.
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-surface">
            {tokens.map((t) => (
              <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[13.5px] font-medium text-normal truncate">{t.name}</span>
                    <span
                      className={
                        t.revokedAt
                          ? "inline-flex items-center h-5 px-1.5 rounded-[5px] bg-danger-quiet text-[11px] font-medium text-danger"
                          : "inline-flex items-center h-5 px-1.5 rounded-[5px] bg-success-quiet text-[11px] font-medium text-success-on-quiet"
                      }
                    >
                      {t.revokedAt ? "폐기됨" : "활성"}
                    </span>
                  </div>
                  <span className="text-[12px] text-quiet font-mono truncate">
                    {t.tokenPrefix}… · {t.scopes.join(", ")}
                  </span>
                </div>
                {!t.revokedAt ? (
                  <button
                    type="button"
                    onClick={() => setPendingRevokePat(t)}
                    className="cowork-btn-secondary min-h-9 md:min-h-0 h-9 md:h-8 px-3 text-danger shrink-0"
                  >
                    폐기
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}

        <CodeSnippet
          title="전역 MCP 설정 예시 (JSON)"
          description="로컬 코딩 에이전트 MCP 설정에 붙여 넣어 사용해요."
          code={globalMcpJson}
        />
      </section>

      <ResponsiveFormDialog
        id="cowork-change-password-dialog"
        open={passwordOpen}
        label="비밀번호 변경"
        size="s"
        onClose={() => setPasswordOpen(false)}
      >
        <form onSubmit={handlePasswordSubmit} className="flex flex-col gap-3.5 p-5 md:p-0">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold text-normal m-0">비밀번호 변경</h2>
            <button
              type="button"
              className="w-7 h-7 rounded-[6px] bg-surface-lowered hover:bg-surface-hover active:bg-surface-active hover:text-normal text-quiet inline-flex items-center justify-center transition-colors cursor-pointer"
              aria-label="닫기"
              onClick={() => setPasswordOpen(false)}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
          {passwordError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{passwordError}</p>
            </Callout>
          ) : null}
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-normal">현재 비밀번호</span>
            <TextField
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-normal">새 비밀번호</span>
            <TextField
              type="password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
              placeholder={PASSWORD_PLACEHOLDER}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-normal">새 비밀번호 확인</span>
            <TextField
              type="password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </label>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-surface">
            <button
              type="button"
              className="cowork-btn-secondary h-9 px-3.5"
              onClick={() => setPasswordOpen(false)}
            >
              취소
            </button>
            <button
              type="submit"
              disabled={changePasswordMutation.isPending}
              className="h-9 px-4 rounded-[8px] bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[13px] font-medium transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {changePasswordMutation.isPending ? "저장 중..." : "저장"}
            </button>
          </div>
        </form>
      </ResponsiveFormDialog>

      <ResponsiveFormDialog
        id="cowork-create-pat-dialog"
        open={createTokenOpen}
        label="새 액세스 토큰 발급"
        size="m"
        onClose={() => setCreateTokenOpen(false)}
      >
        <form onSubmit={handleTokenSubmit} className="flex flex-col gap-3.5 p-5 md:p-0">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold text-normal m-0">새 액세스 토큰 발급</h2>
            <button
              type="button"
              className="w-7 h-7 rounded-[6px] bg-surface-lowered hover:bg-surface-hover active:bg-surface-active hover:text-normal text-quiet inline-flex items-center justify-center transition-colors cursor-pointer"
              aria-label="닫기"
              onClick={() => setCreateTokenOpen(false)}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
          {tokenFormError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{tokenFormError}</p>
            </Callout>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">토큰 이름</span>
              <TextField
                type="text"
                placeholder="예: 내 노트북 코딩 에이전트"
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                required
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">유효 기간 (일)</span>
              <TextField
                type="number"
                min={1}
                max={365}
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
                className="tabular-nums"
              />
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[12.5px] font-medium text-normal">권한 범위</span>
            <div className="flex flex-col gap-2">
              {availableScopes.map((item) => (
                <label
                  key={item.scope}
                  className="flex items-center gap-2.5 text-[13px] text-normal cursor-pointer"
                >
                  <Checkbox
                    checked={selectedScopes.includes(item.scope)}
                    onChange={() => toggleScope(item.scope)}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-surface">
            <button
              type="button"
              className="cowork-btn-secondary h-9 px-3.5"
              onClick={() => setCreateTokenOpen(false)}
            >
              취소
            </button>
            <button
              type="submit"
              disabled={createTokenMutation.isPending || selectedScopes.length === 0 || !tokenName.trim()}
              className="h-9 px-4 rounded-[8px] bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[13px] font-medium transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {createTokenMutation.isPending ? "발급 중..." : "토큰 발급"}
            </button>
          </div>
        </form>
      </ResponsiveFormDialog>

      <ConfirmAlertDialog
        id="revoke-pat-dialog"
        open={pendingRevokePat !== null}
        title="액세스 토큰을 폐기할까요?"
        description={
          pendingRevokePat ? (
            <>
              <strong>{pendingRevokePat.name}</strong> (
              <code className="font-mono">{pendingRevokePat.tokenPrefix}…</code>) 토큰을 쓰는
              에이전트 연결이 즉시 차단돼요.
            </>
          ) : null
        }
        confirmLabel="토큰 폐기"
        loading={revokeTokenMutation.isPending}
        onCancel={() => setPendingRevokePat(null)}
        onConfirm={() => {
          if (!pendingRevokePat) return;
          revokeTokenMutation.mutate(pendingRevokePat.id, {
            onSettled: () => setPendingRevokePat(null),
          });
        }}
      />
    </SettingsPageFrame>
  );
}

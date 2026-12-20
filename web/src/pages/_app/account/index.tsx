import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Avatar, Badge, Button, Spinner, useToast } from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { OAUTH_SCOPE_MAP } from "@/shared/lib/oauth-scopes";
import { getRoleLabel, isAdminRole } from "@/shared/lib/permissions";
import { Icon } from "@/shared/ui/icon";
import {
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/shared/ui/layout/settings-page";

export const Route = createFileRoute("/_app/account/")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.oauthGrants,
      queryFn: () => denApi.oauth.listGrants(),
    }),
  component: AccountProfilePage,
});

function AccountProfilePage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { avatarStyle } = useDenTheme();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const isAdmin = isAdminRole(user.role);
  const avatarSrc = avatarPresetDataUri({ style: avatarStyle, seed: user.email });

  const grantsQuery = useQuery({
    queryKey: denQueryKeys.oauthGrants,
    queryFn: () => denApi.oauth.listGrants(),
  });

  const revokeMutation = useMutation({
    mutationFn: (clientId: string) => denApi.oauth.revokeGrant(clientId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.oauthGrants });
      toast.show({ title: "인앱 계정 연결을 해제했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "연결 해제에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const handleLogout = async () => {
    await denApi.auth.logout();
    queryClient.removeQueries({ queryKey: denQueryKeys.me });
    toast.show({ title: "로그아웃했습니다.", color: "neutral" });
    await navigate({ to: "/login" });
  };

  const grants = grantsQuery.data ?? [];

  return (
    <SettingsPage
      crumbs={[{ label: "내 계정" }, { label: "내 정보" }]}
      description="현재 로그인한 계정 정보, 권한 범위 및 연결된 인앱을 관리합니다."
    >
      <SettingsSection title="프로필">
        <SettingsRow
          label="표시 이름"
          description="워크스페이스와 이력에 표시되는 이름입니다."
          control={
            <div className="den-row">
              <Avatar src={avatarSrc} name={user.displayName} size="s" color="brand" />
              <strong>{user.displayName}</strong>
            </div>
          }
        />
        <SettingsRow
          label="이메일"
          description="로그인 계정으로 사용됩니다."
          control={<span className="den-mono">{user.email}</span>}
        />
        <SettingsRow
          label="역할 · 권한"
          description={
            isAdmin
              ? "회사 지식·마켓·인앱 승인, 초대장, 그룹, SMTP 및 사용자 관리를 수행할 수 있습니다."
              : "허용된 인앱을 사용하고 승인된 회사 지식과 마켓스토어를 탐색할 수 있습니다."
          }
          control={
            <Badge color={isAdmin ? "brand" : "neutral"} size="s">
              {getRoleLabel(user.role)}
            </Badge>
          }
        />
        <SettingsRow
          label="계정 생성 시각"
          control={
            <span className="den-muted">{new Date(user.createdAt).toLocaleString("ko-KR")}</span>
          }
        />
      </SettingsSection>

      <SettingsSection
        title="연결된 인앱 (OAuth 2.0)"
        description="내 Den 계정과 연결을 승인한 미니앱 목록입니다. 연결을 해제하면 발급된 액세스 토큰이 즉시 폐기됩니다."
      >
        {grantsQuery.isLoading ? (
          <div style={{ padding: "16px 0" }}>
            <Spinner size="s" label="연결된 앱 불러오는 중" />
          </div>
        ) : grants.length === 0 ? (
          <SettingsRow
            label="연결된 인앱이 없습니다"
            description="OAuth 인증을 사용하는 인앱을 열고 연결을 허용하면 여기에 표시됩니다."
            control={
              <Button variant="outlined" size="s" render={<Link to="/catalog" search={{ category: "apps" }} />}>
                인앱 보기
              </Button>
            }
          />
        ) : (
          grants.map((grant) => (
            <SettingsRow
              key={grant.id}
              label={grant.appName}
              description={
                <span className="den-row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                  {grant.approvedScopes.map((scope) => (
                    <Badge key={scope} variant="outlined" size="xs">
                      {OAUTH_SCOPE_MAP[scope]?.label ?? scope}
                    </Badge>
                  ))}
                  <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-2xs)" }}>
                    · {formatRelativeDate(grant.updatedAt)} 연결
                  </span>
                </span>
              }
              control={
                <Button
                  variant="outlined"
                  color="danger"
                  size="xs"
                  loading={revokeMutation.isPending}
                  onClick={() => revokeMutation.mutate(grant.clientId)}
                >
                  연결 해제
                </Button>
              }
            />
          ))
        )}
      </SettingsSection>

      <SettingsSection title="계정 도구">
        <SettingsRow
          label="화면 설정"
          description="다크 모드, 화면 배치, 아트 쉐이더와 프로필 아이콘 스타일을 조정합니다."
          control={
            <Button
              render={<Link to="/account/display" />}
              variant="outlined"
              size="s"
              end={<Icon name="chevron-right" size={14} />}
            >
              열기
            </Button>
          }
        />
        <SettingsRow
          label="개발자 연동"
          description="Claude Code · Codex · Cursor용 액세스 토큰과 프로젝트 설정 코드를 관리합니다."
          control={
            <Button
              render={<Link to="/account/developer" />}
              variant="outlined"
              size="s"
              end={<Icon name="chevron-right" size={14} />}
            >
              열기
            </Button>
          }
        />
        {isAdmin ? (
          <SettingsRow
            label="운영 · 관리"
            description="인앱 · 그룹 · 초대장 · SMTP · 보안 감사 로그를 관리합니다."
            control={
              <Button
                render={<Link to="/admin/governance" />}
                variant="outlined"
                size="s"
                end={<Icon name="arrow-right" size={14} />}
              >
                이동
              </Button>
            }
          />
        ) : null}
      </SettingsSection>

      <SettingsSection title="로그인">
        <SettingsRow
          label="로그아웃"
          description="이 브라우저에서 로그아웃하고 로그인 화면으로 돌아갑니다."
          control={
            <Button
              variant="outlined"
              color="danger"
              size="s"
              start={<Icon name="lock" size={15} />}
              onClick={() => void handleLogout()}
            >
              로그아웃
            </Button>
          }
        />
      </SettingsSection>
    </SettingsPage>
  );
}

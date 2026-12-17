import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Avatar, Badge, Button, useToast } from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { getRoleLabel, isAdminRole } from "@/shared/lib/permissions";
import { HkIcon } from "@/shared/ui/hk-icon";
import {
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/shared/ui/layout/settings-page";

export const Route = createFileRoute("/_app/account/")({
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

  const handleLogout = async () => {
    await denApi.auth.logout();
    queryClient.removeQueries({ queryKey: denQueryKeys.me });
    toast.show({ title: "로그아웃했습니다.", color: "neutral" });
    await navigate({ to: "/login" });
  };

  return (
    <SettingsPage
      crumbs={[{ label: "내 계정" }, { label: "내 정보" }]}
      description="현재 로그인한 계정 정보와 권한 범위를 확인합니다."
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
          description="로그인 식별자와 아바타 시드로 사용됩니다."
          control={<span className="den-mono">{user.email}</span>}
        />
        <SettingsRow
          label="역할 · 권한"
          description={
            isAdmin
              ? "온톨로지·마켓 승인, 피드 동기화, 프로젝트 화이트리스트, 사용자 관리를 수행할 수 있습니다."
              : "승인된 지식·마켓을 탐색하고 초안 제안 및 개인 PAT를 발급할 수 있습니다."
          }
          control={
            <Badge color={isAdmin ? "brand" : "neutral"} size="s">
              {getRoleLabel(user.role)} ({user.role})
            </Badge>
          }
        />
        <SettingsRow
          label="계정 생성 시각"
          control={<span className="den-muted">{new Date(user.createdAt).toLocaleString("ko-KR")}</span>}
        />
      </SettingsSection>

      <SettingsSection title="계정 도구">
        <SettingsRow
          label="화면 설정"
          description="Haekii UI 테마(Modern · Retro · Soft), 색 모드, 레이아웃과 배율을 조정합니다."
          control={
            <Link to="/account/display">
              <Button variant="outlined" size="s" end={<HkIcon name="chevron-right" size={14} />}>
                열기
              </Button>
            </Link>
          }
        />
        <SettingsRow
          label="개발자 연동 (PAT · MCP)"
          description="Claude Code · Codex · Cursor용 개인 토큰과 프로젝트 스니펫을 관리합니다."
          control={
            <Link to="/account/developer">
              <Button variant="outlined" size="s" end={<HkIcon name="chevron-right" size={14} />}>
                열기
              </Button>
            </Link>
          }
        />
        {isAdmin ? (
          <SettingsRow
            label="운영 · 관리 공간"
            description="승인 큐, YAML 시드 임포트, 피드 동기화, 프로젝트 화이트리스트를 관리합니다."
            control={
              <Link to="/admin/governance">
                <Button variant="outlined" size="s" end={<HkIcon name="arrow-right" size={14} />}>
                  이동
                </Button>
              </Link>
            }
          />
        ) : null}
      </SettingsSection>

      <SettingsSection title="세션">
        <SettingsRow
          label="현재 세션 종료"
          description="이 브라우저의 인증 쿠키를 만료하고 로그인 화면으로 돌아갑니다."
          control={
            <Button
              variant="outlined"
              color="danger"
              size="s"
              start={<HkIcon name="lock" size={15} />}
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

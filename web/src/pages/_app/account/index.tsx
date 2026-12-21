import { useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Field,
  FieldGroup,
  ModalDialog,
  Spinner,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { DeviceType, UserSessionView } from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { OAUTH_SCOPE_MAP } from "@/shared/lib/oauth-scopes";
import { getRoleLabel, isAdminRole } from "@/shared/lib/permissions";
import { Icon, type IconName } from "@/shared/ui/icon";
import {
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/shared/ui/layout/settings-page";
import { TableRowMenu, type TableRowMenuItem } from "@/shared/ui/table-controls";

function deviceIcon(type: DeviceType): IconName {
  if (type === "mobile") return "smartphone";
  if (type === "tablet") return "tablet";
  return "monitor";
}

export const Route = createFileRoute("/_app/account/")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.oauthGrants,
        queryFn: () => denApi.oauth.listGrants(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.mySessions,
        queryFn: () => denApi.auth.listMySessions(),
      }),
    ]),
  component: AccountProfilePage,
});

function AccountProfilePage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { avatarStyle } = useDenTheme();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const passwordDialogRef = useRef<HTMLDialogElement>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const isAdmin = isAdminRole(user.role);
  const avatarSrc = avatarPresetDataUri({ style: avatarStyle, seed: user.id });

  const grantsQuery = useQuery({
    queryKey: denQueryKeys.oauthGrants,
    queryFn: () => denApi.oauth.listGrants(),
  });

  const sessionsQuery = useQuery({
    queryKey: denQueryKeys.mySessions,
    queryFn: () => denApi.auth.listMySessions(),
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

  const renameSessionMutation = useMutation({
    mutationFn: ({ sessionId, deviceName }: { sessionId: string; deviceName: string }) =>
      denApi.auth.renameMySession(sessionId, deviceName),
    onSuccess: () => {
      setEditingSessionId(null);
      setEditingName("");
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.mySessions });
      toast.show({ title: "기기 이름을 저장했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "기기 이름 변경에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId: string) => denApi.auth.revokeMySession(sessionId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.mySessions });
      toast.show({ title: "선택한 기기를 로그아웃했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "기기 로그아웃에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const revokeOthersMutation = useMutation({
    mutationFn: () => denApi.auth.revokeOtherSessions(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.mySessions });
      toast.show({
        title:
          res.revokedCount > 0
            ? `다른 기기 ${res.revokedCount}대를 모두 로그아웃했습니다.`
            : "로그아웃할 다른 기기가 없습니다.",
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "일괄 로그아웃에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: (payload: { currentPassword: string; newPassword: string }) =>
      denApi.auth.changePassword(payload),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordError(null);
      passwordDialogRef.current?.close();
      toast.show({ title: "비밀번호를 변경했습니다.", color: "success" });
    },
    onError: (err) => {
      setPasswordError(
        err instanceof ProblemDetailsError ? err.message : "비밀번호 변경에 실패했습니다.",
      );
    },
  });

  const handleChangePasswordSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 12) {
      setPasswordError("새 비밀번호는 12자 이상으로 입력해 주세요.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("새 비밀번호 확인이 일치하지 않습니다.");
      return;
    }
    changePasswordMutation.mutate({ currentPassword, newPassword });
  };

  const handleLogout = async () => {
    await denApi.auth.logout();
    queryClient.removeQueries({ queryKey: denQueryKeys.me });
    queryClient.removeQueries({ queryKey: denQueryKeys.mySessions });
    toast.show({ title: "로그아웃했습니다.", color: "neutral" });
    await navigate({ to: "/login" });
  };

  const grants = grantsQuery.data ?? [];
  const sessionsData = sessionsQuery.data;
  const sessions: UserSessionView[] = sessionsData?.items ?? [];
  const maxDevices = sessionsData?.maxDevices ?? 5;
  const otherSessionCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <SettingsPage
      crumbs={[{ label: "내 계정" }, { label: "내 정보" }]}
      description="현재 로그인한 계정 정보, 등록된 멀티 디바이스(최대 5대) 및 연결된 인앱을 관리합니다."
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
        title={`로그인된 기기 (${sessions.length} / ${maxDevices})`}
        description="개인당 최대 5대까지 동시에 로그인할 수 있습니다. 6번째 기기에서 로그인할 때는 기존 기기 1대를 직접 선택해 해제해야 합니다."
      >
        {sessionsQuery.isLoading ? (
          <div style={{ padding: "16px 0" }}>
            <Spinner size="s" label="로그인된 기기 불러오는 중" />
          </div>
        ) : sessions.length === 0 ? (
          <SettingsRow
            label="활성 기기 세션이 없습니다"
            description="현재 세션 정보를 불러오지 못했습니다."
            control={null}
          />
        ) : (
          <>
            {sessions.map((sess) => {
              const isEditing = editingSessionId === sess.id;
              const defaultDeviceLabel = `${sess.os} · ${sess.browser}`;
              const hasCustomAlias = sess.deviceName.trim() !== defaultDeviceLabel;
              const metaParts = [
                ...(hasCustomAlias ? [defaultDeviceLabel] : []),
                ...(sess.ipAddress ? [sess.ipAddress] : []),
                `최근 활동 ${formatRelativeDate(sess.lastSeenAt)}`,
                `최초 로그인 ${formatRelativeDate(sess.createdAt)}`,
              ];
              const menuItems: Array<TableRowMenuItem | "separator"> = [
                {
                  id: "rename",
                  label: "이름 변경",
                  icon: "edit",
                  onSelect: () => {
                    setEditingSessionId(sess.id);
                    setEditingName(sess.deviceName);
                  },
                },
                ...(!sess.isCurrent
                  ? ([
                      "separator",
                      {
                        id: "revoke",
                        label: "이 기기 로그아웃",
                        icon: "logout",
                        danger: true,
                        disabled: revokeSessionMutation.isPending,
                        onSelect: () => revokeSessionMutation.mutate(sess.id),
                      },
                    ] as Array<TableRowMenuItem | "separator">)
                  : []),
              ];
              return (
                <SettingsRow
                  key={sess.id}
                  label={
                    <span className="den-row" style={{ gap: "8px", flexWrap: "wrap" }}>
                      <Icon name={deviceIcon(sess.deviceType)} variant="duotone" size={18} />
                      <span>{sess.deviceName}</span>
                      {sess.isCurrent ? (
                        <Badge color="brand" variant="filled" size="xs">
                          현재 이 기기
                        </Badge>
                      ) : null}
                    </span>
                  }
                  description={
                    isEditing ? (
                      <form
                        className="den-row"
                        style={{ gap: "6px", marginTop: "6px", flexWrap: "wrap" }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!editingName.trim()) return;
                          renameSessionMutation.mutate({
                            sessionId: sess.id,
                            deviceName: editingName.trim(),
                          });
                        }}
                      >
                        <TextField
                          variant="filled"
                          size="s"
                          aria-label="기기 별칭"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          placeholder="예: 회사 맥북 프로"
                          style={{ minWidth: "180px" }}
                        />
                        <Button
                          type="submit"
                          color="brand"
                          variant="accent"
                          size="xs"
                          loading={renameSessionMutation.isPending}
                        >
                          저장
                        </Button>
                        <Button
                          type="button"
                          variant="plain"
                          size="xs"
                          onClick={() => {
                            setEditingSessionId(null);
                            setEditingName("");
                          }}
                        >
                          취소
                        </Button>
                      </form>
                    ) : (
                      <span>{metaParts.join(" · ")}</span>
                    )
                  }
                  control={
                    !isEditing ? (
                      <TableRowMenu
                        label={`${sess.deviceName} 작업 메뉴`}
                        items={menuItems}
                      />
                    ) : null
                  }
                />
              );
            })}
            {otherSessionCount > 0 ? (
              <SettingsRow
                label={<span className="den-danger-text">다른 모든 기기 로그아웃</span>}
                description={`현재 기기를 제외한 ${otherSessionCount}대의 활성 세션과 실시간 연결을 즉시 종료합니다.`}
                control={
                  <Button
                    variant="filled"
                    color="danger"
                    size="s"
                    loading={revokeOthersMutation.isPending}
                    onClick={() => revokeOthersMutation.mutate()}
                  >
                    모두 해제
                  </Button>
                }
              />
            ) : null}
          </>
        )}
      </SettingsSection>

      <SettingsSection
        title="연결된 인앱 (OAuth 2.0)"
        description="내 Co-op 계정과 연결을 승인한 미니앱 목록입니다. 연결을 해제하면 발급된 액세스 토큰이 즉시 폐기됩니다."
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
              <Button
                variant="filled"
                size="s"
                render={<Link to="/catalog" search={{ category: "apps" }} />}
              >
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
                    <Badge key={scope} variant="filled" size="xs">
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
                  variant="filled"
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
              variant="plain"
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
              variant="plain"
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
                variant="plain"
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
          label="비밀번호 변경"
          description="초기 비밀번호를 받았거나 보안을 위해 새 비밀번호(12자 이상)로 바꿉니다."
          control={
            <Button
              variant="filled"
              size="s"
              start={<Icon name="lock" size={15} />}
              onClick={() => {
                setPasswordError(null);
                passwordDialogRef.current?.showModal();
              }}
            >
              변경
            </Button>
          }
        />
        <SettingsRow
          label="로그아웃"
          description="이 브라우저에서 로그아웃하고 로그인 화면으로 돌아갑니다."
          control={
            <Button
              variant="filled"
              color="danger"
              size="s"
              start={<Icon name="logout" size={15} />}
              onClick={() => void handleLogout()}
            >
              로그아웃
            </Button>
          }
        />
      </SettingsSection>

      <ModalDialog
        id="den-change-password-dialog"
        ref={passwordDialogRef}
        size="s"
        label="비밀번호 변경"
      >
        <form className="den-dialog-content" onSubmit={handleChangePasswordSubmit}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">비밀번호 변경</h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => passwordDialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

          {passwordError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{passwordError}</p>
            </Callout>
          ) : null}

          <FieldGroup>
            <Field label="현재 비밀번호" required>
              <TextField
                variant="filled"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </Field>
            <Field label="새 비밀번호 (12자 이상)" required>
              <TextField
                variant="filled"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </Field>
            <Field label="새 비밀번호 확인" required>
              <TextField
                variant="filled"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </Field>
          </FieldGroup>

          <div className="den-linear-footer">
            <span />
            <div className="den-row">
              <Button
                type="button"
                variant="plain"
                size="s"
                onClick={() => passwordDialogRef.current?.close()}
              >
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={changePasswordMutation.isPending}
              >
                비밀번호 저장
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </SettingsPage>
  );
}

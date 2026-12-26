import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Checkbox,
  Field,
  FieldGroup,
  Spinner,
  Switch,
  Tabs,
  TabsList,
  TabsTab,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useCoworkTheme } from "@/app/providers/theme-store";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { DeviceType, MemberDetailView } from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { Icon, type IconName } from "@/shared/ui/icon";
import { SettingsRow, SettingsSection } from "@/shared/ui/layout/settings-page";
import { StatusDotBadge } from "@/shared/ui/status-badge";

type DetailTab = "profile" | "access" | "sessions" | "ai";

function deviceIcon(type: DeviceType): IconName {
  if (type === "mobile") return "smartphone";
  if (type === "tablet") return "tablet";
  return "monitor";
}

function formatTokens(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString("ko-KR");
}

function quotaStatusBadge(status: MemberDetailView["aiUsage"]["status"]) {
  switch (status) {
    case "blocked":
      return <StatusDotBadge color="danger">차단됨 (100%+)</StatusDotBadge>;
    case "warn_100":
      return <StatusDotBadge color="danger">한도 초과 경고</StatusDotBadge>;
    case "warn_80":
      return <StatusDotBadge color="warning">80% 도달 경고</StatusDotBadge>;
    default:
      return <StatusDotBadge color="success">정상</StatusDotBadge>;
  }
}

interface AdminMemberDetailProps {
  userId: string;
  onClose?: () => void;
  compactHeader?: boolean;
}

export function AdminMemberDetail({
  userId,
  onClose,
  compactHeader = false,
}: AdminMemberDetailProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { crew } = useCoworkTheme();

  const [tab, setTab] = useState<DetailTab>("profile");
  const [prevUserId, setPrevUserId] = useState(userId);
  if (prevUserId !== userId) {
    setPrevUserId(userId);
    setTab("profile");
  }

  const detailQuery = useQuery({
    queryKey: coworkQueryKeys.memberDetail(userId),
    queryFn: () => coworkApi.auth.getMemberDetail(userId),
  });

  const rolesQuery = useQuery({
    queryKey: coworkQueryKeys.roles,
    queryFn: () => coworkApi.roles.list(),
  });

  const teamsQuery = useQuery({
    queryKey: coworkQueryKeys.teams,
    queryFn: () => coworkApi.teams.list(),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.memberDetail(userId) });
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.roles });
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.teams });
  };

  if (detailQuery.isLoading) {
    return (
      <div className="cowork-detail-loading">
        <Spinner size="s" label="멤버 정보 불러오는 중" />
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <Callout color="danger" size="s">
        <p>멤버 상세 정보를 불러오지 못했습니다.</p>
      </Callout>
    );
  }

  const member = detailQuery.data;
  const roles = rolesQuery.data ?? [];
  const teamsData = teamsQuery.data;
  const teams = teamsData?.items ?? [];
  const teamsEnabled = Boolean(teamsData?.teamsEnabled && teams.length > 0);

  return (
    <div className="cowork-detail-root">
      <div className="cowork-detail-header">
        <div className="cowork-detail-identity">
          <Avatar
            src={avatarPresetDataUri({ crew, seed: member.id })}
            name={member.displayName}
            size={compactHeader ? "m" : "l"}
            color={member.isActive ? "brand" : "neutral"}
          />
          <div className="cowork-detail-identity-text">
            <div className="cowork-detail-title-row">
              <h2 className="cowork-detail-title">{member.displayName}</h2>
              <StatusDotBadge color={member.isActive ? "success" : "neutral"}>
                {member.isActive ? "활성" : "비활성"}
              </StatusDotBadge>
            </div>
            <div className="cowork-detail-subtitle">
              <span className="cowork-mono">{member.email}</span>
              {member.title ? <span> · {member.title}</span> : null}
            </div>
          </div>
        </div>
        {onClose ? (
          <Button
            type="button"
            variant="plain"
            size="xs"
            aria-label="상세 패널 닫기"
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </Button>
        ) : null}
      </div>

      <Tabs
        label="멤버 상세 섹션"
        variant="plain"
        size="s"
        value={tab}
        onValueChange={(next) => setTab(next as DetailTab)}
      >
        <TabsList>
          <TabsTab value="profile">프로필</TabsTab>
          <TabsTab value="access">{teamsEnabled ? "역할 / 팀" : "역할"}</TabsTab>
          <TabsTab value="sessions">로그인 기기 ({member.sessions.items.length})</TabsTab>
          <TabsTab value="ai">AI 사용량</TabsTab>
        </TabsList>
      </Tabs>

      {tab === "profile" ? (
        <MemberProfileTab
          member={member}
          onUpdated={invalidateAll}
          toast={toast}
        />
      ) : null}

      {tab === "access" ? (
        <MemberAccessTab
          member={member}
          roles={roles}
          teams={teams}
          teamsEnabled={teamsEnabled}
          onUpdated={invalidateAll}
          toast={toast}
        />
      ) : null}

      {tab === "sessions" ? (
        <MemberSessionsTab
          member={member}
          onUpdated={invalidateAll}
          toast={toast}
        />
      ) : null}

      {tab === "ai" ? (
        <MemberAiQuotaTab
          member={member}
          onUpdated={invalidateAll}
          toast={toast}
        />
      ) : null}
    </div>
  );
}

function MemberProfileTab({
  member,
  onUpdated,
  toast,
}: {
  member: MemberDetailView;
  onUpdated: () => void;
  toast: ReturnType<typeof useToast>;
}) {
  const [displayName, setDisplayName] = useState(member.displayName);
  const [title, setTitle] = useState(member.title ?? "");
  const [syncId, setSyncId] = useState(member.id);
  if (syncId !== member.id) {
    setSyncId(member.id);
    setDisplayName(member.displayName);
    setTitle(member.title ?? "");
  }

  const saveMutation = useMutation({
    mutationFn: () => coworkApi.auth.updateMember(member.id, { displayName, title }),
    onSuccess: () => {
      onUpdated();
      toast.show({ title: "프로필을 저장했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "프로필 저장에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (isActive: boolean) => coworkApi.auth.updateUserStatus(member.id, isActive),
    onSuccess: (updated) => {
      onUpdated();
      toast.show({
        title: updated.isActive
          ? "계정을 다시 활성화했습니다."
          : "계정을 비활성화하고 모든 기기 세션을 종료했습니다.",
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "상태 변경에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate();
  };

  return (
    <form className="cowork-settings-stack" onSubmit={handleSubmit}>
      <SettingsSection title="기본 정보" padded>
        <FieldGroup>
          <Field label="표시 이름" required>
            <TextField
              variant="filled"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
          </Field>
          <Field
            label="타이틀"
            description="직함 또는 담당 업무를 자유롭게 입력합니다. (예: 백엔드 리드, HR 담당)"
          >
            <TextField
              variant="filled"
              placeholder="예: 프로덕트 엔지니어"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <div className="cowork-inline-actions">
            <Button
              type="submit"
              color="brand"
              variant="accent"
              size="s"
              loading={saveMutation.isPending}
            >
              프로필 저장
            </Button>
          </div>
        </FieldGroup>
      </SettingsSection>

      <SettingsSection title="보안 · 계정 상태">
        <SettingsRow
          label="이메일 2단계 인증(2FA)"
          description="워크스페이스 SMTP 설정의 전역 2FA 정책이 적용됩니다."
          control={
            <Badge color={member.emailMfaEnabledByOrg ? "success" : "neutral"} size="xs">
              {member.emailMfaEnabledByOrg ? "조직 전역 필수" : "미사용"}
            </Badge>
          }
        />
        <SettingsRow
          label="가입 일시"
          control={
            <span className="cowork-muted">
              {new Date(member.createdAt).toLocaleDateString("ko-KR")}
            </span>
          }
        />
        <SettingsRow
          label="계정 활성 상태"
          description="비활성화하면 모든 로그인 세션과 외부 인앱 OAuth 토큰이 즉시 폐기됩니다."
          control={
            <Switch
              checked={member.isActive}
              disabled={statusMutation.isPending}
              onChange={(e) => statusMutation.mutate(e.target.checked)}
              aria-label="계정 활성 상태"
            />
          }
        />
      </SettingsSection>
    </form>
  );
}

function MemberAccessTab({
  member,
  roles,
  teams,
  teamsEnabled,
  onUpdated,
  toast,
}: {
  member: MemberDetailView;
  roles: Array<{ id: string; slug: string; name: string; description: string; isSystem: boolean }>;
  teams: Array<{ id: string; slug: string; name: string; depth: number }>;
  teamsEnabled: boolean;
  onUpdated: () => void;
  toast: ReturnType<typeof useToast>;
}) {
  const [selectedRoleIds, setSelectedRoleIds] = useState<Set<string>>(
    () => new Set(member.roleIds ?? []),
  );
  const [selectedTeamIds, setSelectedTeamIds] = useState<Set<string>>(
    () => new Set((member.teams ?? []).map((t) => t.id)),
  );
  const [primaryTeamId, setPrimaryTeamId] = useState<string | null>(member.primaryTeamId ?? null);
  const [syncId, setSyncId] = useState(member.id);
  if (syncId !== member.id) {
    setSyncId(member.id);
    setSelectedRoleIds(new Set(member.roleIds ?? []));
    setSelectedTeamIds(new Set((member.teams ?? []).map((t) => t.id)));
    setPrimaryTeamId(member.primaryTeamId ?? null);
  }

  const saveRolesMutation = useMutation({
    mutationFn: () => coworkApi.auth.replaceUserRoles(member.id, Array.from(selectedRoleIds)),
    onSuccess: () => {
      onUpdated();
      toast.show({ title: "역할 구성을 저장했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "역할 저장에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const saveTeamsMutation = useMutation({
    mutationFn: () =>
      coworkApi.auth.replaceUserTeams(
        member.id,
        Array.from(selectedTeamIds),
        primaryTeamId && selectedTeamIds.has(primaryTeamId)
          ? primaryTeamId
          : (Array.from(selectedTeamIds)[0] ?? null),
      ),
    onSuccess: () => {
      onUpdated();
      toast.show({ title: "소속 팀을 저장했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "소속 팀 저장에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const toggleRole = (roleId: string, checked: boolean) => {
    setSelectedRoleIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(roleId);
      else next.delete(roleId);
      return next;
    });
  };

  const toggleTeam = (teamId: string, checked: boolean) => {
    setSelectedTeamIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(teamId);
        if (!primaryTeamId) setPrimaryTeamId(teamId);
      } else {
        next.delete(teamId);
        if (primaryTeamId === teamId) {
          setPrimaryTeamId(Array.from(next)[0] ?? null);
        }
      }
      return next;
    });
  };

  return (
    <div className="cowork-settings-stack">
      <SettingsSection
        title="부여된 역할 (다중 선택)"
        description="기능 스위치 권한은 부여된 모든 역할의 합집합으로 계산됩니다."
        actions={
          <Button
            type="button"
            color="brand"
            variant="accent"
            size="xs"
            loading={saveRolesMutation.isPending}
            onClick={() => saveRolesMutation.mutate()}
          >
            역할 저장
          </Button>
        }
      >
        {roles.map((r) => {
          const checked = selectedRoleIds.has(r.id);
          return (
            <SettingsRow
              key={r.id}
              label={
                <span className="cowork-row" style={{ gap: "6px" }}>
                  <span>{r.name}</span>
                  {r.isSystem ? (
                    <Badge variant="outlined" size="xs">
                      기본
                    </Badge>
                  ) : null}
                </span>
              }
              description={r.description || `@${r.slug}`}
              control={
                <Checkbox
                  checked={checked}
                  onChange={(e) => toggleRole(r.id, e.target.checked)}
                  aria-label={`${r.name} 역할 부여`}
                />
              }
            />
          );
        })}
      </SettingsSection>

      {teamsEnabled ? (
        <SettingsSection
          title="소속 팀 (겸직 가능)"
          description="결재선과 인앱 HR에 전달할 대표 소속 팀 1개를 지정할 수 있습니다."
          actions={
            <Button
              type="button"
              color="brand"
              variant="accent"
              size="xs"
              loading={saveTeamsMutation.isPending}
              onClick={() => saveTeamsMutation.mutate()}
            >
              팀 저장
            </Button>
          }
        >
          {teams.map((t) => {
            const checked = selectedTeamIds.has(t.id);
            const isPrimary = checked && primaryTeamId === t.id;
            return (
              <SettingsRow
                key={t.id}
                label={
                  <span style={{ paddingInlineStart: `${t.depth * 14}px` }}>
                    {t.depth > 0 ? "└ " : ""}
                    {t.name}
                  </span>
                }
                description={isPrimary ? "대표 소속 팀" : `@${t.slug}`}
                control={
                  <div className="cowork-row" style={{ gap: "8px" }}>
                    {checked ? (
                      <Button
                        type="button"
                        variant={isPrimary ? "filled" : "plain"}
                        color={isPrimary ? "brand" : "neutral"}
                        size="xs"
                        onClick={() => setPrimaryTeamId(t.id)}
                      >
                        {isPrimary ? "대표" : "대표 지정"}
                      </Button>
                    ) : null}
                    <Checkbox
                      checked={checked}
                      onChange={(e) => toggleTeam(t.id, e.target.checked)}
                      aria-label={`${t.name} 소속`}
                    />
                  </div>
                }
              />
            );
          })}
        </SettingsSection>
      ) : null}
    </div>
  );
}

function MemberSessionsTab({
  member,
  onUpdated,
  toast,
}: {
  member: MemberDetailView;
  onUpdated: () => void;
  toast: ReturnType<typeof useToast>;
}) {
  const revokeOneMutation = useMutation({
    mutationFn: (sessionId: string) => coworkApi.auth.revokeUserSession(member.id, sessionId),
    onSuccess: () => {
      onUpdated();
      toast.show({ title: "선택한 기기 세션을 해제했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "세션 해제에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const revokeAllMutation = useMutation({
    mutationFn: () => coworkApi.auth.revokeUserSessions(member.id),
    onSuccess: (res) => {
      onUpdated();
      toast.show({
        title: `활성 기기 ${res.revokedCount}대의 세션을 종료했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "일괄 해제에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const items = member.sessions.items;

  return (
    <SettingsSection
      title={`로그인된 기기 (${items.length} / ${member.sessions.maxDevices})`}
      description="개인당 최대 5대까지 동시에 로그인할 수 있습니다."
      actions={
        items.length > 0 ? (
          <Button
            type="button"
            variant="plain"
            color="danger"
            size="xs"
            loading={revokeAllMutation.isPending}
            onClick={() => revokeAllMutation.mutate()}
          >
            전체 해제
          </Button>
        ) : null
      }
    >
      {items.length === 0 ? (
        <SettingsRow
          label="활성 로그인 기기가 없습니다"
          description="현재 로그인된 브라우저나 앱 세션이 없습니다."
          control={null}
        />
      ) : (
        items.map((sess) => (
          <SettingsRow
            key={sess.id}
            label={
              <span className="cowork-row" style={{ gap: "8px" }}>
                <Icon name={deviceIcon(sess.deviceType)} variant="duotone" size={16} />
                <span>{sess.deviceName}</span>
              </span>
            }
            description={[
              `${sess.os} · ${sess.browser}`,
              ...(sess.ipAddress ? [sess.ipAddress] : []),
              `최근 활동 ${formatRelativeDate(sess.lastSeenAt)}`,
            ].join(" · ")}
            control={
              <Button
                type="button"
                variant="plain"
                color="danger"
                size="xs"
                loading={revokeOneMutation.isPending && revokeOneMutation.variables === sess.id}
                onClick={() => revokeOneMutation.mutate(sess.id)}
              >
                해제
              </Button>
            }
          />
        ))
      )}
    </SettingsSection>
  );
}

function MemberAiQuotaTab({
  member,
  onUpdated,
  toast,
}: {
  member: MemberDetailView;
  onUpdated: () => void;
  toast: ReturnType<typeof useToast>;
}) {
  const usage = member.aiUsage;
  const [limitText, setLimitText] = useState(
    member.monthlyTokenLimit ? String(member.monthlyTokenLimit) : "",
  );
  const [hardBlock, setHardBlock] = useState(Boolean(member.quotaEnforceHardBlock));
  const [syncId, setSyncId] = useState(member.id);
  if (syncId !== member.id) {
    setSyncId(member.id);
    setLimitText(member.monthlyTokenLimit ? String(member.monthlyTokenLimit) : "");
    setHardBlock(Boolean(member.quotaEnforceHardBlock));
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const parsed = limitText.trim() === "" ? null : Number.parseInt(limitText.trim(), 10);
      return coworkApi.auth.updateMember(member.id, {
        monthlyTokenLimit: parsed && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
        quotaEnforceHardBlock: hardBlock,
      });
    },
    onSuccess: () => {
      onUpdated();
      toast.show({ title: "AI 토큰 한도 설정을 저장했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "한도 저장에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const percentClamped = Math.min(100, Math.max(0, usage.usagePercent));

  return (
    <div className="cowork-settings-stack">
      <SettingsSection
        title={`당월 사용량 (${usage.monthKey})`}
        description="회사 공용 키(org)와 개인 BYOK 키(personal)를 분리 집계합니다."
      >
        <SettingsRow
          label="회사 공용 키 (org)"
          description={`입력 ${formatTokens(usage.orgInputTokens)} · 출력 ${formatTokens(usage.orgOutputTokens)} · 추정 $${usage.orgEstimatedCostUsd.toFixed(4)}`}
          control={
            <div className="cowork-usage-right">
              <strong className="cowork-tabular">{formatTokens(usage.orgTotalTokens)}</strong>
              {quotaStatusBadge(usage.status)}
            </div>
          }
        />
        {usage.monthlyTokenLimit ? (
          <div className="cowork-quota-bar-wrap">
            <div className="cowork-quota-bar-track">
              <div
                className="cowork-quota-bar-fill"
                data-status={usage.status}
                style={{ width: `${percentClamped}%` }}
              />
            </div>
            <div className="cowork-quota-bar-meta">
              <span>{usage.usagePercent}% 사용</span>
              <span>한도 {formatTokens(usage.monthlyTokenLimit)} 토큰</span>
            </div>
          </div>
        ) : null}
        <SettingsRow
          label="개인 BYOK 키 (personal)"
          description="추후 데스크탑 앱 개인 LLM 키 사용량입니다. 한도 초과 시에도 차단되지 않습니다."
          control={
            <span className="cowork-tabular cowork-muted">
              {formatTokens(usage.personalTotalTokens)} 토큰
            </span>
          }
        />
      </SettingsSection>

      <SettingsSection title="월간 한도 정책" padded>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
        >
          <FieldGroup>
            <Field
              label="월간 토큰 한도 (회사 공용 키 기준)"
              description="비워 두면 무제한입니다. 80%·100% 도달 시 본인과 관리자에게 알림을 보냅니다."
            >
              <TextField
                variant="filled"
                type="number"
                min={0}
                step={10000}
                placeholder="예: 1000000 (비우면 무제한)"
                value={limitText}
                onChange={(e) => setLimitText(e.target.value)}
              />
            </Field>
            <div className="cowork-switch-row">
              <div>
                <div className="cowork-settings-row-label">한도 초과 시 회사 키 호출 차단</div>
                <div className="cowork-settings-row-desc">
                  켜면 100% 도달 시 회사 공용 키 호출을 차단합니다. 개인 BYOK 키는 항상 허용됩니다.
                </div>
              </div>
              <Switch
                checked={hardBlock}
                onChange={(e) => setHardBlock(e.target.checked)}
                aria-label="한도 초과 시 회사 키 호출 차단"
              />
            </div>
            <div className="cowork-inline-actions">
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={saveMutation.isPending}
              >
                한도 저장
              </Button>
            </div>
          </FieldGroup>
        </form>
      </SettingsSection>
    </div>
  );
}

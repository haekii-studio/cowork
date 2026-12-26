import { useImperativeHandle, useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Checkbox,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Spinner,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useCoworkTheme } from "@/app/providers/theme-store";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { TeamView } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { SettingsRow, SettingsSection } from "@/shared/ui/layout/settings-page";

export interface AdminTeamsPanelHandle {
  openCreate: () => void;
}

interface AdminTeamsPanelProps {
  actionRef?: RefObject<AdminTeamsPanelHandle | null>;
}

function collectDescendantIds(teams: readonly TeamView[], rootId: string): Set<string> {
  const excluded = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of teams) {
      if (t.parentId && excluded.has(t.parentId) && !excluded.has(t.id)) {
        excluded.add(t.id);
        changed = true;
      }
    }
  }
  return excluded;
}

export function AdminTeamsPanel({ actionRef }: AdminTeamsPanelProps) {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const createDialogRef = useRef<HTMLDialogElement>(null);

  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [parentId, setParentId] = useState("");
  const [leadUserId, setLeadUserId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const teamsQuery = useQuery({
    queryKey: coworkQueryKeys.teams,
    queryFn: () => coworkApi.teams.list(),
  });

  const usersQuery = useQuery({
    queryKey: coworkQueryKeys.users,
    queryFn: () => coworkApi.auth.listUsers(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      coworkApi.teams.create({
        slug,
        name,
        description,
        parentId: parentId || null,
        leadUserId: leadUserId || null,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.teams });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.me });
      setSlug("");
      setName("");
      setDescription("");
      setParentId("");
      setLeadUserId("");
      setFormError(null);
      createDialogRef.current?.close();
      toast.show({ title: `'${created.name}' 팀을 만들었습니다.`, color: "success" });
      if (isMobile) {
        void navigate({ to: "/admin/teams/$teamId", params: { teamId: created.id } });
      } else {
        setSelectedTeamId(created.id);
      }
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "팀 생성에 실패했습니다.");
    },
  });

  const openCreate = () => {
    if (isMobile) {
      void navigate({ to: "/admin/teams/$teamId", params: { teamId: "new" } });
      return;
    }
    setSlug("");
    setName("");
    setDescription("");
    setParentId("");
    setLeadUserId("");
    setFormError(null);
    createDialogRef.current?.showModal();
  };

  useImperativeHandle(actionRef, () => ({ openCreate }));

  const teams = useMemo(() => teamsQuery.data?.items ?? [], [teamsQuery.data]);
  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);
  const activeTeam = useMemo(() => {
    if (isMobile) return null;
    if (selectedTeamId) {
      return teams.find((t) => t.id === selectedTeamId) ?? teams[0] ?? null;
    }
    return teams[0] ?? null;
  }, [isMobile, teams, selectedTeamId]);

  if (teamsQuery.isLoading) {
    return (
      <div className="cowork-detail-loading">
        <Spinner label="팀 목록 불러오는 중" />
      </div>
    );
  }

  return (
    <>
      {teams.length === 0 ? (
        <CoworkEmptyState
          stage
          kind="empty"
          title="아직 만든 팀이 없습니다"
          description="팀 구조는 선택 기능입니다. 2~3인 소규모 팀은 만들지 않아도 됩니다. 조직도나 결재선 리더가 필요할 때 팀을 추가하세요."
          actions={
            <Button color="brand" variant="accent" size="s" onClick={openCreate}>
              첫 팀 만들기
            </Button>
          }
        />
      ) : (
        <div className="cowork-split-directory" data-has-detail={activeTeam ? "" : undefined}>
          <div className="cowork-flat-list" role="list" aria-label="팀 계층 목록">
            {teams.map((team) => {
              const isSelected = activeTeam?.id === team.id;
              return (
                <button
                  key={team.id}
                  type="button"
                  role="listitem"
                  className="cowork-flat-row"
                  data-selected={isSelected ? "" : undefined}
                  style={{ paddingInlineStart: `${12 + team.depth * 18}px` }}
                  onClick={() => {
                    if (isMobile) {
                      void navigate({ to: "/admin/teams/$teamId", params: { teamId: team.id } });
                    } else {
                      setSelectedTeamId(team.id);
                    }
                  }}
                >
                  <div className="cowork-flat-row-main">
                    <div className="cowork-flat-row-title">
                      {team.depth > 0 ? <span className="cowork-muted">└</span> : null}
                      <span>{team.name}</span>
                      {team.leadUser && !team.leadUser.isActive ? (
                        <Badge color="warning" variant="outlined" size="xs">
                          리더 비활성
                        </Badge>
                      ) : null}
                    </div>
                    <div className="cowork-flat-row-sub">
                      <span>멤버 {team.memberCount}명</span>
                      {team.leadUser ? <span> · 리더 {team.leadUser.displayName}</span> : null}
                    </div>
                  </div>
                  <Icon name="chevron-right" size={15} />
                </button>
              );
            })}
          </div>

          {activeTeam ? (
            <div className="cowork-split-detail">
              <TeamEditorView
                team={activeTeam}
                allTeams={teams}
                users={users}
                onDeleted={() => setSelectedTeamId(null)}
              />
            </div>
          ) : null}
        </div>
      )}

      <ModalDialog id="cowork-create-team-dialog" ref={createDialogRef} size="s" label="새 팀 만들기">
        <form
          className="cowork-dialog-content"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setFormError(null);
            createMutation.mutate();
          }}
        >
          <div className="cowork-row-between">
            <h2 className="cowork-dialog-title">새 팀 만들기</h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => createDialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          {formError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{formError}</p>
            </Callout>
          ) : null}
          <FieldGroup>
            <div className="cowork-form-grid-2">
              <Field label="팀 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 개발팀"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </Field>
              <Field label="슬러그" required>
                <TextField
                  variant="filled"
                  placeholder="예: engineering"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  required
                />
              </Field>
            </div>
            <Field label="상위 팀 (선택)">
              <Select
                variant="filled"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
              >
                <option value="">없음 (최상위 팀)</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {"\u00A0".repeat(t.depth * 3)}
                    {t.depth > 0 ? "└ " : ""}
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="팀 리더 (선택)">
              <Select
                variant="filled"
                value={leadUserId}
                onChange={(e) => setLeadUserId(e.target.value)}
              >
                <option value="">지정 안 함</option>
                {users
                  .filter((u) => u.isActive)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName} ({u.email})
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="설명">
              <TextField
                variant="filled"
                placeholder="팀 역할이나 결재 범위를 간단히 적으세요"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
          </FieldGroup>
          <div className="cowork-linear-footer">
            <span />
            <div className="cowork-row">
              <Button
                type="button"
                variant="plain"
                size="s"
                onClick={() => createDialogRef.current?.close()}
              >
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={createMutation.isPending}
              >
                팀 만들기
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </>
  );
}

interface TeamEditorViewProps {
  team: TeamView;
  allTeams: readonly TeamView[];
  users: ReadonlyArray<{ id: string; displayName: string; email: string; isActive: boolean }>;
  onDeleted?: () => void;
}

export function TeamEditorView({ team, allTeams, users, onDeleted }: TeamEditorViewProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { crew } = useCoworkTheme();

  const [name, setName] = useState(team.name);
  const [description, setDescription] = useState(team.description);
  const [parentId, setParentId] = useState(team.parentId ?? "");
  const [leadUserId, setLeadUserId] = useState(team.leadUserId ?? "");
  const [memberMap, setMemberMap] = useState<Map<string, boolean>>(
    () => new Map(team.members.map((m) => [m.userId, m.isPrimary])),
  );
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [syncId, setSyncId] = useState(team.id);

  if (syncId !== team.id) {
    setSyncId(team.id);
    setName(team.name);
    setDescription(team.description);
    setParentId(team.parentId ?? "");
    setLeadUserId(team.leadUserId ?? "");
    setMemberMap(new Map(team.members.map((m) => [m.userId, m.isPrimary])));
  }

  const excludedParents = useMemo(() => collectDescendantIds(allTeams, team.id), [allTeams, team.id]);
  const parentOptions = allTeams.filter((t) => !excludedParents.has(t.id));

  const saveMutation = useMutation({
    mutationFn: async () => {
      await coworkApi.teams.update(team.id, {
        name,
        description,
        parentId: parentId || null,
        leadUserId: leadUserId || null,
      });
      await coworkApi.teams.replaceMembers(
        team.id,
        Array.from(memberMap.entries()).map(([userId, isPrimary]) => ({ userId, isPrimary })),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.teams });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.me });
      toast.show({ title: `'${name}' 팀 정보를 저장했습니다.`, color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "팀 저장에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => coworkApi.teams.remove(team.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.teams });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.me });
      setConfirmDeleteOpen(false);
      toast.show({ title: `'${team.name}' 팀을 삭제했습니다.`, color: "success" });
      onDeleted?.();
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "팀 삭제에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const toggleMember = (userId: string, checked: boolean) => {
    setMemberMap((prev) => {
      const next = new Map(prev);
      if (checked) next.set(userId, false);
      else next.delete(userId);
      return next;
    });
  };

  const togglePrimary = (userId: string) => {
    setMemberMap((prev) => {
      const next = new Map(prev);
      next.set(userId, !next.get(userId));
      return next;
    });
  };

  return (
    <div className="cowork-settings-stack">
      <div className="cowork-detail-header">
        <div className="cowork-detail-identity-text">
          <div className="cowork-detail-title-row">
            <h2 className="cowork-detail-title">{team.name}</h2>
          </div>
          <div className="cowork-detail-subtitle">
            <span className="cowork-mono">@{team.slug}</span>
            {" · "}
            <span>멤버 {memberMap.size}명</span>
          </div>
        </div>
        <div className="cowork-row" style={{ gap: "8px" }}>
          <Button
            type="button"
            variant="plain"
            color="danger"
            size="s"
            onClick={() => setConfirmDeleteOpen(true)}
          >
            삭제
          </Button>
          <Button
            type="button"
            color="brand"
            variant="accent"
            size="s"
            loading={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            저장
          </Button>
        </div>
      </div>

      <SettingsSection title="팀 구조 · 리더" padded>
        <FieldGroup>
          <div className="cowork-form-grid-2">
            <Field label="팀 이름" required>
              <TextField
                variant="filled"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Field>
            <Field label="설명">
              <TextField
                variant="filled"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
          </div>
          <div className="cowork-form-grid-2">
            <Field label="상위 팀 (Parent team)" description="자기 자신과 하위 팀은 제외됩니다.">
              <Select
                variant="filled"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
              >
                <option value="">없음 (최상위 팀)</option>
                {parentOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {"\u00A0".repeat(t.depth * 3)}
                    {t.depth > 0 ? "└ " : ""}
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="팀 리더" description="결재선과 인앱 HR에 공유됩니다.">
              <Select
                variant="filled"
                value={leadUserId}
                onChange={(e) => setLeadUserId(e.target.value)}
              >
                <option value="">지정 안 함</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.displayName} ({u.email}){u.isActive ? "" : " · 비활성"}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </FieldGroup>
      </SettingsSection>

      <SettingsSection
        title={`팀 소속 멤버 (${memberMap.size}명)`}
        description="겸직이 허용되며, 멤버당 대표 소속 팀 1개를 지정할 수 있습니다."
      >
        {users.map((u) => {
          const checked = memberMap.has(u.id);
          const isPrimary = Boolean(memberMap.get(u.id));
          return (
            <SettingsRow
              key={u.id}
              label={
                <span className="cowork-row" style={{ gap: "8px" }}>
                  <Avatar
                    src={avatarPresetDataUri({ crew, seed: u.id })}
                    name={u.displayName}
                    size="xs"
                  />
                  <span>{u.displayName}</span>
                </span>
              }
              description={u.email}
              control={
                <div className="cowork-row" style={{ gap: "8px" }}>
                  {checked ? (
                    <Button
                      type="button"
                      variant={isPrimary ? "filled" : "plain"}
                      color={isPrimary ? "brand" : "neutral"}
                      size="xs"
                      onClick={() => togglePrimary(u.id)}
                    >
                      {isPrimary ? "대표 소속" : "대표 지정"}
                    </Button>
                  ) : null}
                  <Checkbox
                    checked={checked}
                    onChange={(e) => toggleMember(u.id, e.target.checked)}
                    aria-label={`${u.displayName} 소속`}
                  />
                </div>
              }
            />
          );
        })}
      </SettingsSection>

      <ConfirmAlertDialog
        id={`delete-team-${team.id}`}
        open={confirmDeleteOpen}
        title={`'${team.name}' 팀을 삭제할까요?`}
        description="하위 팀이 있다면 현재 팀의 상위 팀으로 자동 승격됩니다. 모든 팀이 사라지면 팀 UI가 자동으로 숨겨집니다."
        confirmLabel="팀 삭제"
        confirmColor="danger"
        loading={deleteMutation.isPending}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}

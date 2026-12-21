import { useImperativeHandle, useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Field,
  FieldGroup,
  ModalDialog,
  Spinner,
  Switch,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { PermissionKey, RoleView } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { SettingsRow, SettingsSection } from "@/shared/ui/layout/settings-page";

export interface AdminRolesPanelHandle {
  openCreate: () => void;
}

interface AdminRolesPanelProps {
  actionRef?: RefObject<AdminRolesPanelHandle | null>;
}

export function AdminRolesPanel({ actionRef }: AdminRolesPanelProps) {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const createDialogRef = useRef<HTMLDialogElement>(null);

  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const rolesQuery = useQuery({
    queryKey: denQueryKeys.roles,
    queryFn: () => denApi.roles.list(),
  });

  const createMutation = useMutation({
    mutationFn: () => denApi.roles.create({ slug, name, description, permissions: [] }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.roles });
      setSlug("");
      setName("");
      setDescription("");
      setFormError(null);
      createDialogRef.current?.close();
      toast.show({ title: `'${created.name}' 역할을 만들었습니다.`, color: "success" });
      if (isMobile) {
        void navigate({ to: "/admin/roles/$roleId", params: { roleId: created.id } });
      } else {
        setSelectedRoleId(created.id);
      }
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "역할 생성에 실패했습니다.");
    },
  });

  const openCreate = () => {
    if (isMobile) {
      void navigate({ to: "/admin/roles/$roleId", params: { roleId: "new" } });
      return;
    }
    setSlug("");
    setName("");
    setDescription("");
    setFormError(null);
    createDialogRef.current?.showModal();
  };

  useImperativeHandle(actionRef, () => ({ openCreate }));

  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data]);
  const activeRole = useMemo(() => {
    if (isMobile) return null;
    if (selectedRoleId) {
      return roles.find((r) => r.id === selectedRoleId) ?? roles[0] ?? null;
    }
    return roles[0] ?? null;
  }, [isMobile, roles, selectedRoleId]);

  if (rolesQuery.isLoading) {
    return (
      <div className="coop-detail-loading">
        <Spinner label="역할 목록 불러오는 중" />
      </div>
    );
  }

  return (
    <>
      {roles.length === 0 ? (
        <DenEmptyState
          stage
          kind="empty"
          title="등록된 역할이 없습니다"
          actions={
            <Button color="brand" variant="accent" size="s" onClick={openCreate}>
              새 역할 만들기
            </Button>
          }
        />
      ) : (
        <div className="coop-split-directory" data-has-detail={activeRole ? "" : undefined}>
          <div className="coop-flat-list" role="list" aria-label="역할 목록">
            {roles.map((role) => {
              const isSelected = activeRole?.id === role.id;
              return (
                <button
                  key={role.id}
                  type="button"
                  role="listitem"
                  className="coop-flat-row"
                  data-selected={isSelected ? "" : undefined}
                  onClick={() => {
                    if (isMobile) {
                      void navigate({ to: "/admin/roles/$roleId", params: { roleId: role.id } });
                    } else {
                      setSelectedRoleId(role.id);
                    }
                  }}
                >
                  <div className="coop-flat-row-main">
                    <div className="coop-flat-row-title">
                      <span>{role.name}</span>
                      {role.isSystem ? (
                        <Badge variant="outlined" size="xs">
                          기본
                        </Badge>
                      ) : null}
                    </div>
                    <div className="coop-flat-row-sub">
                      <span className="den-mono">@{role.slug}</span>
                      {" · "}
                      <span>권한 {role.permissions.length}종</span>
                      {" · "}
                      <span>멤버 {role.memberCount}명</span>
                    </div>
                  </div>
                  <Icon name="chevron-right" size={15} />
                </button>
              );
            })}
          </div>

          {activeRole ? (
            <div className="coop-split-detail">
              <RoleEditorView role={activeRole} onDeleted={() => setSelectedRoleId(null)} />
            </div>
          ) : null}
        </div>
      )}

      <ModalDialog id="coop-create-role-dialog" ref={createDialogRef} size="s" label="새 역할 만들기">
        <form
          className="den-dialog-content"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setFormError(null);
            createMutation.mutate();
          }}
        >
          <div className="den-row-between">
            <h2 className="den-dialog-title">새 역할 만들기</h2>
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
            <Field label="역할 슬러그" description="영문 소문자·숫자·하이픈" required>
              <TextField
                variant="filled"
                placeholder="예: app-reviewer"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                required
              />
            </Field>
            <Field label="역할 이름" required>
              <TextField
                variant="filled"
                placeholder="예: 앱 검토자"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Field>
            <Field label="설명">
              <TextField
                variant="filled"
                placeholder="이 역할의 권한 범위를 간단히 적으세요"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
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
                역할 만들기
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </>
  );
}

interface RoleEditorViewProps {
  role: RoleView;
  onDeleted?: () => void;
}

export function RoleEditorView({ role, onDeleted }: RoleEditorViewProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const isOwnerLocked = role.isSystem && role.slug === "owner";

  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description);
  const [permissions, setPermissions] = useState<Set<PermissionKey>>(
    () => new Set(role.permissions),
  );
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [syncId, setSyncId] = useState(role.id);

  if (syncId !== role.id) {
    setSyncId(role.id);
    setName(role.name);
    setDescription(role.description);
    setPermissions(new Set(role.permissions));
  }

  const catalogQuery = useQuery({
    queryKey: denQueryKeys.permissionCatalog,
    queryFn: () => denApi.roles.permissions(),
    staleTime: 60 * 60 * 1000,
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      denApi.roles.update(role.id, {
        name,
        description,
        permissions: Array.from(permissions),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.users });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.me });
      toast.show({ title: `'${name}' 역할 권한을 저장했습니다.`, color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "역할 저장에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => denApi.roles.remove(role.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.users });
      setConfirmDeleteOpen(false);
      toast.show({ title: `'${role.name}' 역할을 삭제했습니다.`, color: "success" });
      onDeleted?.();
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "역할 삭제에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const togglePermission = (key: PermissionKey, checked: boolean) => {
    if (isOwnerLocked) return;
    setPermissions((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const catalog = catalogQuery.data;

  return (
    <div className="den-settings-stack">
      <div className="coop-detail-header">
        <div className="coop-detail-identity-text">
          <div className="coop-detail-title-row">
            <h2 className="coop-detail-title">{role.name}</h2>
            {role.isSystem ? (
              <Badge variant="outlined" size="xs">
                시스템 역할
              </Badge>
            ) : null}
          </div>
          <div className="coop-detail-subtitle">
            <span className="den-mono">@{role.slug}</span>
            {" · "}
            <span>멤버 {role.memberCount}명</span>
            {" · "}
            <span>권한 {permissions.size} / 16종</span>
          </div>
        </div>
        <div className="den-row" style={{ gap: "8px" }}>
          {!role.isSystem ? (
            <Button
              type="button"
              variant="plain"
              color="danger"
              size="s"
              onClick={() => setConfirmDeleteOpen(true)}
            >
              삭제
            </Button>
          ) : null}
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

      {isOwnerLocked ? (
        <Callout color="neutral" size="s">
          <p>
            시스템 오너 역할은 워크스페이스 잠금 방지를 위해 삭제하거나 권한을 줄일 수 없습니다.
          </p>
        </Callout>
      ) : null}

      <SettingsSection title="기본 정보" padded>
        <div className="den-form-grid-2">
          <Field label="역할 이름" required>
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
      </SettingsSection>

      {catalogQuery.isLoading || !catalog ? (
        <Spinner size="s" label="권한 스위치 목록 불러오는 중" />
      ) : (
        catalog.groups.map((group) => {
          const defs = catalog.permissions.filter((p) => p.group === group.id);
          return (
            <SettingsSection key={group.id} title={group.label} description={group.description}>
              {defs.map((perm) => {
                const checked = isOwnerLocked || permissions.has(perm.key);
                return (
                  <SettingsRow
                    key={perm.key}
                    label={perm.title}
                    description={perm.description}
                    control={
                      <Switch
                        checked={checked}
                        disabled={isOwnerLocked}
                        onChange={(e) => togglePermission(perm.key, e.target.checked)}
                        aria-label={perm.title}
                      />
                    }
                  />
                );
              })}
            </SettingsSection>
          );
        })
      )}

      <ConfirmAlertDialog
        id={`delete-role-${role.id}`}
        open={confirmDeleteOpen}
        title={`'${role.name}' 역할을 삭제할까요?`}
        description="이 역할을 보유한 멤버에서 해당 권한이 해제됩니다."
        confirmLabel="역할 삭제"
        confirmColor="danger"
        loading={deleteMutation.isPending}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}

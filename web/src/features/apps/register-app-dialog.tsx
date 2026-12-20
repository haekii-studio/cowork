import { useState, type FormEvent, type RefObject } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  Field,
  FieldGroup,
  ModalDialog,
  SegmentedControl,
  Switch,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { AppAuthMode, OAuthScope, RegisteredAppView } from "@/shared/api/types";
import { OAUTH_SCOPE_LIST } from "@/shared/lib/oauth-scopes";
import { Icon } from "@/shared/ui/icon";

interface RegisterAppDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
}

export function RegisterAppDialog({ dialogRef }: RegisterAppDialogProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [launchUrl, setLaunchUrl] = useState("");
  const [adminUrl, setAdminUrl] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [authMode, setAuthMode] = useState<AppAuthMode>("oauth");
  const [scopes, setScopes] = useState<Set<OAuthScope>>(
    () => new Set<OAuthScope>(["identity:read", "notifications:write"]),
  );
  const [allowedGroupIds, setAllowedGroupIds] = useState<Set<string>>(() => new Set());
  const [installForOrg, setInstallForOrg] = useState(true);
  const [pinned, setPinned] = useState(true);
  const [tags, setTags] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [registered, setRegistered] = useState<RegisteredAppView | null>(null);

  const groupsQuery = useQuery({
    queryKey: denQueryKeys.groups,
    queryFn: () => denApi.groups.list(),
  });

  const registerMutation = useMutation({
    mutationFn: denApi.apps.register,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.apps });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.adminNavApps });
      setRegistered(res);
      toast.show({
        title: `인앱 '${res.app.title}'을 마켓스토어에 등록했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "인앱 등록에 실패했습니다.");
    },
  });

  const resetForm = () => {
    setTitle("");
    setSlug("");
    setDescription("");
    setLaunchUrl("");
    setAdminUrl("");
    setMcpUrl("");
    setAuthMode("oauth");
    setScopes(new Set<OAuthScope>(["identity:read", "notifications:write"]));
    setAllowedGroupIds(new Set());
    setInstallForOrg(true);
    setPinned(true);
    setTags("");
    setFormError(null);
    setRegistered(null);
  };

  const handleClose = () => {
    resetForm();
    dialogRef.current?.close();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    registerMutation.mutate({
      slug: slug.trim().toLowerCase(),
      title: title.trim(),
      description: description.trim(),
      launchUrl: launchUrl.trim(),
      adminUrl: adminUrl.trim() ? adminUrl.trim() : null,
      mcpUrl: mcpUrl.trim() ? mcpUrl.trim() : null,
      authMode,
      requestedScopes: authMode === "oauth" ? Array.from(scopes) : [],
      allowedGroupIds: Array.from(allowedGroupIds),
      installForOrg,
      pinned,
      tags: tags
        .split(",")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    });
  };

  const toggleScope = (scope: OAuthScope, checked: boolean) => {
    setScopes((prev) => {
      const next = new Set(prev);
      if (checked) next.add(scope);
      else next.delete(scope);
      return next;
    });
  };

  const toggleGroup = (groupId: string, checked: boolean) => {
    setAllowedGroupIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(groupId);
      else next.delete(groupId);
      return next;
    });
  };

  const copyText = (label: string, value: string) => {
    void navigator.clipboard.writeText(value);
    toast.show({ title: `${label} 복사됨`, color: "success" });
  };

  const groups = groupsQuery.data ?? [];

  return (
    <ModalDialog
      id="register-in-app-dialog"
      ref={dialogRef}
      size="l"
      label="새 인앱 등록"
      onClose={resetForm}
    >
      {registered ? (
        <div className="den-dialog-content">
          <div className="den-row-between">
            <h2 className="den-dialog-title">인앱 등록 완료</h2>
            <Button type="button" variant="plain" size="xs" aria-label="닫기" onClick={handleClose}>
              <Icon name="close" size={16} />
            </Button>
          </div>

          <Callout color="success" size="s">
            <p>
              <strong>{registered.app.title}</strong> 인앱이 등록되었습니다.
              {registered.app.adminUrl
                ? " 관리 화면(adminUrl)이 설정되어 운영·관리 사이드바에 자동 추가됩니다."
                : ""}
            </p>
          </Callout>

          {registered.oauthCredentials ? (
            <div className="den-oauth-creds-box">
              <div className="den-row-between">
                <strong>OAuth 2.0 클라이언트 자격 증명 (1회 표시)</strong>
                <Badge color="warning" variant="filled" size="xs">
                  지금 복사하세요
                </Badge>
              </div>
              <p className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)", margin: 0 }}>
                clientSecret은 이 창을 닫으면 다시 확인할 수 없습니다. 외부 인앱 서버 환경 변수에 저장하세요.
              </p>

              <Field label="Client ID">
                <div className="den-row" style={{ gap: "8px" }}>
                  <TextField
                    variant="filled"
                    size="s"
                    className="den-mono"
                    value={registered.oauthCredentials.clientId}
                    readOnly
                    style={{ flex: 1 }}
                  />
                  <Button
                    type="button"
                    variant="outlined"
                    size="s"
                    start={<Icon name="copy" size={14} />}
                    onClick={() => copyText("Client ID", registered.oauthCredentials!.clientId)}
                  >
                    복사
                  </Button>
                </div>
              </Field>

              <Field label="Client Secret">
                <div className="den-row" style={{ gap: "8px" }}>
                  <TextField
                    variant="filled"
                    size="s"
                    className="den-mono"
                    value={registered.oauthCredentials.clientSecret}
                    readOnly
                    style={{ flex: 1 }}
                  />
                  <Button
                    type="button"
                    variant="accent"
                    color="brand"
                    size="s"
                    start={<Icon name="copy" size={14} />}
                    onClick={() => copyText("Client Secret", registered.oauthCredentials!.clientSecret)}
                  >
                    복사
                  </Button>
                </div>
              </Field>
            </div>
          ) : null}

          <div className="den-linear-footer">
            <Button type="button" variant="plain" size="s" onClick={handleClose}>
              닫기
            </Button>
            <Button
              color="brand"
              variant="accent"
              size="s"
              start={<Icon name="grid" size={15} />}
              render={
                <Link
                  to="/apps/$slug"
                  params={{ slug: registered.app.slug }}
                  onClick={() => dialogRef.current?.close()}
                />
              }
            >
              지금 인앱 열기
            </Button>
          </div>
        </div>
      ) : (
        <form className="den-dialog-content" onSubmit={handleSubmit}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">새 인앱 등록</h2>
            <Button type="button" variant="plain" size="xs" aria-label="닫기" onClick={handleClose}>
              <Icon name="close" size={16} />
            </Button>
          </div>

          {formError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{formError}</p>
            </Callout>
          ) : null}

          <FieldGroup>
            <div className="den-form-grid-2">
              <Field label="인앱 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 근태 · 연차"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </Field>
              <Field label="슬러그 (영문 소문자·하이픈)" required>
                <TextField
                  variant="filled"
                  placeholder="예: leave-mini"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  required
                />
              </Field>
            </div>

            <Field label="한 줄 소개" required>
              <TextField
                variant="filled"
                placeholder="이 인앱이 팀에게 제공하는 기능을 간결하게 적어 주세요"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </Field>

            <div className="den-form-grid-2">
              <Field label="실행 URL (launchUrl)" description="일반 사용자용 인앱 진입 주소" required>
                <TextField
                  variant="filled"
                  type="url"
                  placeholder="https://leave.example.com"
                  value={launchUrl}
                  onChange={(e) => setLaunchUrl(e.target.value)}
                  required
                />
              </Field>
              <Field
                label="관리 화면 URL (adminUrl, 선택)"
                description="입력 시 Den 운영·관리 사이드바에 자동 노출"
              >
                <TextField
                  variant="filled"
                  type="url"
                  placeholder="https://leave.example.com/admin"
                  value={adminUrl}
                  onChange={(e) => setAdminUrl(e.target.value)}
                />
              </Field>
            </div>

            <div className="den-form-grid-2">
              <Field label="MCP 서버 URL (선택)" description="추후 AI 비서 도구 연동용 엔드포인트">
                <TextField
                  variant="filled"
                  type="url"
                  placeholder="https://leave.example.com/mcp"
                  value={mcpUrl}
                  onChange={(e) => setMcpUrl(e.target.value)}
                />
              </Field>
              <Field label="태그 (쉼표 구분)">
                <TextField
                  variant="filled"
                  placeholder="예: hr, attendance, ops"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                />
              </Field>
            </div>

            <Field label="인증 방식">
              <SegmentedControl
                size="s"
                fit="equal"
                label="인앱 인증 방식"
                value={authMode}
                onValueChange={(next) => setAuthMode(next as AppAuthMode)}
                options={[
                  { value: "none", label: "Tier 1 · 무인증 (단순 도구)" },
                  { value: "oauth", label: "Tier 2 · OAuth 2.0 SSO" },
                ]}
              />
            </Field>

            {authMode === "oauth" ? (
              <Field
                label="요청할 파운데이션 권한 (Scopes)"
                description="최초 실행 시 사용자에게 1클릭 동의 시트로 표시됩니다."
              >
                <div className="den-scope-checklist">
                  {OAUTH_SCOPE_LIST.map((item) => (
                    <label key={item.scope} className="den-scope-check-row">
                      <Checkbox
                        checked={scopes.has(item.scope)}
                        onChange={(e) => toggleScope(item.scope, e.target.checked)}
                      />
                      <div className="den-table-entity-text">
                        <div className="den-table-title">
                          {item.label}{" "}
                          <span className="den-mono den-muted" style={{ fontSize: "11px" }}>
                            ({item.scope})
                          </span>
                        </div>
                        <div className="den-table-sub">{item.description}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </Field>
            ) : null}

            {groups.length > 0 ? (
              <Field
                label="접근 허용 평면 그룹 (선택)"
                description="아무 그룹도 선택하지 않으면 모든 워크스페이스 구성원에게 공개됩니다."
              >
                <div className="den-row" style={{ gap: "10px", flexWrap: "wrap" }}>
                  {groups.map((g) => (
                    <label key={g.id} className="den-row" style={{ gap: "6px", fontSize: "var(--hkui-sys-font-size-xs)" }}>
                      <Checkbox
                        checked={allowedGroupIds.has(g.id)}
                        onChange={(e) => toggleGroup(g.id, e.target.checked)}
                      />
                      <span>{g.name}</span>
                    </label>
                  ))}
                </div>
              </Field>
            ) : null}

            <div className="den-row" style={{ gap: "var(--hkui-sys-space-l)", flexWrap: "wrap" }}>
              <label className="den-row" style={{ gap: "8px", fontSize: "var(--hkui-sys-font-size-xs)" }}>
                <Switch
                  checked={installForOrg}
                  onChange={(e) => setInstallForOrg(e.target.checked)}
                />
                <span>등록 즉시 조직 전체에 설치</span>
              </label>
              {installForOrg ? (
                <label className="den-row" style={{ gap: "8px", fontSize: "var(--hkui-sys-font-size-xs)" }}>
                  <Switch checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
                  <span>사이드바에 기본 고정</span>
                </label>
              ) : null}
            </div>
          </FieldGroup>

          <div className="den-linear-footer">
            <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
              {authMode === "oauth"
                ? "등록 시 OAuth 2.0 Client ID · Secret이 자동 발급됩니다."
                : "외부 URL을 Den iframe 안에서 바로 실행할 수 있습니다."}
            </span>
            <div className="den-row">
              <Button type="button" variant="plain" size="s" onClick={handleClose}>
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={registerMutation.isPending}
              >
                인앱 등록
              </Button>
            </div>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}

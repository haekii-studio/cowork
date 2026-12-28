import { useState, type FormEvent, type RefObject } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  Combobox,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Switch,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { AppAuthMode, OAuthScope, RegisteredAppView } from "@/shared/api/types";
import { OAUTH_SCOPE_LIST } from "@/shared/lib/oauth-scopes";
import { FormStepFooter, FormStepper } from "@/shared/ui/form-stepper";
import { Icon } from "@/shared/ui/icon";

const APP_WIZARD_STEPS = [
  { id: "basic", label: "기본 정보" },
  { id: "auth", label: "인증 · 연동" },
  { id: "publish", label: "공개 · 설치" },
] as const;

const APP_TAG_PRESETS = ["hr", "attendance", "ops", "design", "docs", "analytics"] as const;

interface RegisterAppDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
}

export function RegisterAppDialog({ dialogRef }: RegisterAppDialogProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [step, setStep] = useState(0);
  const [groupPickerValue, setGroupPickerValue] = useState<string | null>(null);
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
    queryKey: coworkQueryKeys.groups,
    queryFn: () => coworkApi.groups.list(),
  });

  const registerMutation = useMutation({
    mutationFn: coworkApi.apps.register,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.adminNavApps });
      setRegistered(res);
      toast.show({
        title: `인앱 '${res.app.title}'을 플러그인에 등록했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "인앱 등록에 실패했습니다.");
    },
  });

  const resetForm = () => {
    setStep(0);
    setGroupPickerValue(null);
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

  const canProceedStep0 = Boolean(
    title.trim() && slug.trim() && description.trim() && launchUrl.trim(),
  );

  const handleNextStep = () => {
    setFormError(null);
    if (step === 0 && !canProceedStep0) {
      setFormError("인앱 이름, 슬러그, 한 줄 소개, 실행 URL을 모두 입력해 주세요.");
      return;
    }
    setStep((prev) => Math.min(prev + 1, APP_WIZARD_STEPS.length - 1));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (step < APP_WIZARD_STEPS.length - 1) {
      handleNextStep();
      return;
    }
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
      allowedRoleIds: Array.from(allowedGroupIds),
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
        <div className="cowork-dialog-content">
          <div className="cowork-row-between">
            <h2 className="cowork-dialog-title">인앱 등록 완료</h2>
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
            <div className="cowork-oauth-creds-box">
              <div className="cowork-row-between">
                <strong>OAuth 2.0 클라이언트 자격 증명 (1회 표시)</strong>
                <Badge color="warning" variant="filled" size="xs">
                  지금 복사하세요
                </Badge>
              </div>
              <p className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)", margin: 0 }}>
                clientSecret은 이 창을 닫으면 다시 확인할 수 없습니다. 외부 인앱 서버 환경 변수에 저장하세요.
              </p>

              <Field label="Client ID">
                <div className="cowork-row" style={{ gap: "8px" }}>
                  <TextField
                    variant="filled"
                    size="s"
                    className="cowork-mono"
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
                <div className="cowork-row" style={{ gap: "8px" }}>
                  <TextField
                    variant="filled"
                    size="s"
                    className="cowork-mono"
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

          <div className="cowork-linear-footer">
            <Button type="button" variant="plain" size="s" onClick={handleClose}>
              닫기
            </Button>
            <Button
              color="brand"
              variant="accent"
              size="s"
              start={<Icon name="compass" size={15} />}
              render={
                <Link
                  to="/plugins/$slug"
                  params={{ slug: registered.app.slug }}
                  search={{ itemType: "app" }}
                  onClick={() => dialogRef.current?.close()}
                />
              }
            >
              플러그인 상세 보기
            </Button>
          </div>
        </div>
      ) : (
        <form className="cowork-dialog-content" onSubmit={handleSubmit}>
          <div className="cowork-row-between">
            <div className="cowork-row" style={{ gap: "8px" }}>
              <h2 className="cowork-dialog-title">새 인앱 등록</h2>
              <Badge color="neutral" variant="filled" size="xs">
                {step + 1} / {APP_WIZARD_STEPS.length}
              </Badge>
            </div>
            <Button type="button" variant="plain" size="xs" aria-label="닫기" onClick={handleClose}>
              <Icon name="close" size={16} />
            </Button>
          </div>

          <FormStepper steps={APP_WIZARD_STEPS} current={step} onStepChange={setStep} />

          {formError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{formError}</p>
            </Callout>
          ) : null}

          {step === 0 ? (
            <FieldGroup>
              <div className="cowork-form-grid-2">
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

              <Field label="실행 URL (launchUrl)" description="일반 사용자가 탐색 탭에서 여는 인앱 주소" required>
                <TextField
                  variant="filled"
                  type="url"
                  placeholder="https://leave.example.com"
                  value={launchUrl}
                  onChange={(e) => setLaunchUrl(e.target.value)}
                  required
                />
              </Field>
            </FieldGroup>
          ) : null}

          {step === 1 ? (
            <FieldGroup>
              <Field label="인증 방식">
                <Select
                  variant="filled"
                  aria-label="인앱 인증 방식"
                  value={authMode}
                  onChange={(e) => setAuthMode(e.target.value as AppAuthMode)}
                >
                  <option value="none">Tier 1 · 무인증 (단순 문서 · 도구)</option>
                  <option value="oauth">Tier 2 · OAuth 2.0 SSO (계정 연동)</option>
                </Select>
              </Field>

              {authMode === "oauth" ? (
                <Field
                  label="요청할 파운데이션 권한 (Scopes)"
                  description="최초 실행 시 사용자에게 1클릭 동의 시트로 표시됩니다."
                >
                  <div className="cowork-scope-checklist">
                    {OAUTH_SCOPE_LIST.map((item) => (
                      <label key={item.scope} className="cowork-scope-check-row">
                        <Checkbox
                          checked={scopes.has(item.scope)}
                          onChange={(e) => toggleScope(item.scope, e.target.checked)}
                        />
                        <div className="cowork-table-entity-text">
                          <div className="cowork-table-title">
                            {item.label}{" "}
                            <span className="cowork-mono cowork-muted" style={{ fontSize: "11px" }}>
                              ({item.scope})
                            </span>
                          </div>
                          <div className="cowork-table-sub">{item.description}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </Field>
              ) : null}

              <div className="cowork-form-grid-2">
                <Field
                  label="관리 화면 URL (선택)"
                  description="입력 시 운영·관리 메뉴에 자동 노출"
                >
                  <TextField
                    variant="filled"
                    type="url"
                    placeholder="https://leave.example.com/admin"
                    value={adminUrl}
                    onChange={(e) => setAdminUrl(e.target.value)}
                  />
                </Field>
                <Field label="MCP 서버 URL (선택)" description="AI 비서 도구 연동용 엔드포인트">
                  <TextField
                    variant="filled"
                    type="url"
                    placeholder="https://leave.example.com/mcp"
                    value={mcpUrl}
                    onChange={(e) => setMcpUrl(e.target.value)}
                  />
                </Field>
              </div>
            </FieldGroup>
          ) : null}

          {step === 2 ? (
            <FieldGroup>
              {groups.length > 0 ? (
                <Field
                  label="접근 허용 역할 (선택)"
                  description="비워 두면 모든 워크스페이스 멤버가 사용할 수 있습니다."
                >
                  {allowedGroupIds.size > 0 ? (
                    <div className="cowork-combo-chips">
                      {groups
                        .filter((g) => allowedGroupIds.has(g.id))
                        .map((g) => (
                          <span key={g.id} className="cowork-combo-chip">
                            <span>{g.name}</span>
                            <button
                              type="button"
                              className="cowork-combo-chip-remove"
                              aria-label={`${g.name} 제거`}
                              onClick={() => toggleGroup(g.id, false)}
                            >
                              <Icon name="close" size={11} />
                            </button>
                          </span>
                        ))}
                    </div>
                  ) : null}
                  <Combobox
                    variant="filled"
                    size="s"
                    label="접근 허용 역할 검색 및 추가"
                    placeholder="역할 이름으로 검색해 추가..."
                    value={groupPickerValue}
                    options={groups
                      .filter((g) => !allowedGroupIds.has(g.id))
                      .map((g) => ({ value: g.id, label: `${g.name} (@${g.slug})` }))}
                    onValueChange={(picked) => {
                      if (picked) {
                        toggleGroup(picked, true);
                        setGroupPickerValue(null);
                      }
                    }}
                  />
                </Field>
              ) : null}

              <Field label="태그 (프리셋 탭 또는 직접 입력)">
                <div className="cowork-stack-xs">
                  <div className="cowork-preset-chips">
                    {APP_TAG_PRESETS.map((preset) => {
                      const currentList = tags
                        .split(",")
                        .map((t) => t.trim().toLowerCase())
                        .filter(Boolean);
                      const active = currentList.includes(preset);
                      return (
                        <button
                          key={preset}
                          type="button"
                          className="cowork-preset-chip"
                          data-active={active ? "" : undefined}
                          onClick={() => {
                            const next = active
                              ? currentList.filter((t) => t !== preset)
                              : [...currentList, preset];
                            setTags(next.join(", "));
                          }}
                        >
                          #{preset}
                        </button>
                      );
                    })}
                  </div>
                  <TextField
                    variant="filled"
                    size="s"
                    placeholder="예: hr, attendance, ops"
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                  />
                </div>
              </Field>

              <div className="cowork-row" style={{ gap: "var(--hkui-sys-space-l)", flexWrap: "wrap" }}>
                <label className="cowork-row" style={{ gap: "8px", fontSize: "var(--hkui-sys-font-size-xs)" }}>
                  <Switch
                    checked={installForOrg}
                    onChange={(e) => setInstallForOrg(e.target.checked)}
                  />
                  <span>등록 즉시 워크스페이스 전체에 설치</span>
                </label>
                {installForOrg ? (
                  <label className="cowork-row" style={{ gap: "8px", fontSize: "var(--hkui-sys-font-size-xs)" }}>
                    <Switch checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
                    <span>탐색 상단에 기본 고정</span>
                  </label>
                ) : null}
              </div>

              <div className="cowork-wizard-summary">
                <div className="cowork-wizard-summary-row">
                  <span>인앱</span>
                  <strong>
                    {title || "-"} ({slug || "-"})
                  </strong>
                </div>
                <div className="cowork-wizard-summary-row">
                  <span>실행 주소</span>
                  <strong className="cowork-mono">{launchUrl || "-"}</strong>
                </div>
                <div className="cowork-wizard-summary-row">
                  <span>인증 방식</span>
                  <strong>
                    {authMode === "oauth"
                      ? `Tier 2 · OAuth 2.0 (권한 ${scopes.size}종)`
                      : "Tier 1 · 무인증"}
                  </strong>
                </div>
              </div>
            </FieldGroup>
          ) : null}

          <FormStepFooter
            step={step}
            totalSteps={APP_WIZARD_STEPS.length}
            canProceed={step === 0 ? canProceedStep0 : true}
            submitting={registerMutation.isPending}
            submitLabel="인앱 등록"
            hint={
              step === 2
                ? authMode === "oauth"
                  ? "등록 시 OAuth 2.0 Client ID · Secret이 자동 발급됩니다."
                  : "외부 URL을 Cowork 탐색 탭에서 바로 실행할 수 있습니다."
                : undefined
            }
            onCancel={handleClose}
            onBack={() => setStep((prev) => Math.max(prev - 1, 0))}
            onNext={handleNextStep}
          />
        </form>
      )}
    </ModalDialog>
  );
}

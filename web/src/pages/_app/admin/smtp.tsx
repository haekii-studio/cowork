import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Select,
  Spinner,
  Switch,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type { WorkspaceSmtpView } from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { SettingsPage, SettingsRow, SettingsSection } from "@/shared/ui/layout/settings-page";

const SMTP_PROVIDER_PRESETS = [
  { id: "custom", label: "직접 입력", host: "", port: "", secure: false },
  { id: "resend", label: "Resend (권장)", host: "smtp.resend.com", port: "465", secure: true },
  { id: "gmail", label: "Google Workspace · Gmail", host: "smtp.gmail.com", port: "587", secure: false },
  { id: "ses", label: "AWS SES (서울 ap-northeast-2)", host: "email-smtp.ap-northeast-2.amazonaws.com", port: "587", secure: false },
  { id: "naverworks", label: "Naver Works", host: "smtp.worksmobile.com", port: "465", secure: true },
  { id: "mailgun", label: "Mailgun", host: "smtp.mailgun.org", port: "587", secure: false },
] as const;

export const Route = createFileRoute("/_app/admin/smtp")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.smtpSettings,
      queryFn: () => denApi.smtp.get(),
    }),
  component: AdminSmtpPage,
});

function AdminSmtpPage() {
  const smtpQuery = useQuery({
    queryKey: denQueryKeys.smtpSettings,
    queryFn: () => denApi.smtp.get(),
  });

  return (
    <SettingsPage
      crumbs={[
        { label: "운영 · 관리", to: "/admin/governance" },
        { label: "SMTP 메일" },
      ]}
      description="팀원 초대 메일과 로그인 이메일 2단계 인증(2FA) 코드 발송에 사용하는 워크스페이스 SMTP 서버를 설정합니다. 비활성 상태에서도 초대 링크 복사 방식으로 운영할 수 있습니다."
    >
      {smtpQuery.isLoading || !smtpQuery.data ? (
        <div style={{ padding: "32px 0" }}>
          <Spinner label="SMTP 설정 불러오는 중" />
        </div>
      ) : (
        <SmtpSettingsEditor
          key={smtpQuery.data.updatedAt || "smtp-default"}
          initial={smtpQuery.data}
        />
      )}
    </SettingsPage>
  );
}

function SmtpSettingsEditor({ initial }: { initial: WorkspaceSmtpView }) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [enabled, setEnabled] = useState(initial.enabled);
  const [requireEmailMfa, setRequireEmailMfa] = useState(initial.requireEmailMfa);
  const [presetId, setPresetId] = useState<string>(() => {
    const matched = SMTP_PROVIDER_PRESETS.find((p) => p.host && p.host === (initial.host ?? ""));
    return matched?.id ?? "custom";
  });
  const [host, setHost] = useState(initial.host ?? "");
  const [port, setPort] = useState(initial.port ? String(initial.port) : "587");
  const [secure, setSecure] = useState(initial.secure);
  const [username, setUsername] = useState(initial.username ?? "");
  const [password, setPassword] = useState("");
  const [clearPassword, setClearPassword] = useState(false);
  const [fromAddress, setFromAddress] = useState(initial.fromAddress ?? "");
  const [testRecipient, setTestRecipient] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: () =>
      denApi.smtp.update({
        enabled,
        requireEmailMfa: enabled ? requireEmailMfa : false,
        host: host.trim() || null,
        port: Number.parseInt(port, 10) || null,
        secure,
        username: username.trim() || null,
        password: clearPassword ? null : password.length > 0 ? password : undefined,
        fromAddress: fromAddress.trim() || null,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(denQueryKeys.smtpSettings, updated);
      setPassword("");
      setClearPassword(false);
      setFormError(null);
      toast.show({ title: "SMTP 메일 설정을 저장했습니다.", color: "success" });
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "SMTP 설정 저장에 실패했습니다.");
    },
  });

  const testMutation = useMutation({
    mutationFn: (to: string) => denApi.smtp.sendTest(to),
    onSuccess: (res) => {
      if (res.delivered) {
        toast.show({ title: "테스트 메일을 발송했습니다.", color: "success" });
      } else {
        toast.show({
          title: "테스트 메일이 발송되지 않았습니다.",
          description: res.reason ?? "SMTP가 비활성 상태이거나 연결 정보를 확인해 주세요.",
          color: "warning",
        });
      }
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "테스트 발송에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    saveMutation.mutate();
  };

  const handleTest = (e: FormEvent) => {
    e.preventDefault();
    if (!testRecipient.trim()) return;
    testMutation.mutate(testRecipient.trim());
  };

  return (
    <>
      <form onSubmit={handleSave} className="den-stack-l">
        {formError ? (
          <Callout color="danger" size="s" role="alert">
            <p>{formError}</p>
          </Callout>
        ) : null}

        <SettingsSection
          title="메일 서버 연결"
          description="비밀번호는 AES-256-GCM으로 암호화되어 보관되며 저장 후 원문을 다시 노출하지 않습니다."
        >
          <SettingsRow
            label="SMTP 메일 발송 사용"
            description="활성화하면 초대 메일과 2단계 인증 코드를 자동으로 발송합니다."
            control={
              <Switch
                checked={enabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setEnabled(next);
                  if (!next) setRequireEmailMfa(false);
                }}
                aria-label="SMTP 메일 발송 사용"
              />
            }
          />
          <SettingsRow
            label="로그인 시 이메일 2단계 인증(2FA) 필수"
            description="비밀번호 로그인 통과 후 이메일로 보낸 6자리 코드를 한 번 더 검증합니다. SMTP가 켜져 있을 때만 활성화됩니다."
            control={
              <Switch
                checked={enabled && requireEmailMfa}
                disabled={!enabled}
                onChange={(e) => setRequireEmailMfa(e.target.checked)}
                aria-label="로그인 시 이메일 2단계 인증 필수"
              />
            }
          />
          <SettingsRow
            label="메일 공급자 빠른 선택"
            description="주요 메일 서비스를 고르면 호스트 · 포트 · TLS 설정이 자동으로 채워집니다."
            control={
              <Select
                variant="filled"
                size="s"
                aria-label="메일 공급자 프리셋"
                value={presetId}
                onChange={(e) => {
                  const next = e.target.value;
                  setPresetId(next);
                  const found = SMTP_PROVIDER_PRESETS.find((p) => p.id === next);
                  if (found && found.host) {
                    setHost(found.host);
                    setPort(found.port);
                    setSecure(found.secure);
                  }
                }}
                style={{ width: "min(280px, 100%)" }}
              >
                {SMTP_PROVIDER_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            }
          />
          <SettingsRow
            label="SMTP 호스트"
            description="예: smtp.resend.com, smtp.gmail.com"
            control={
              <TextField
                variant="filled"
                size="s"
                placeholder="smtp.example.com"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                style={{ width: "min(280px, 100%)" }}
              />
            }
          />
          <SettingsRow
            label="포트 · TLS"
            description="SMTPS(465)는 직접 TLS를 켜고, STARTTLS(587)는 끄면 자동 업그레이드합니다."
            control={
              <div className="den-row" style={{ gap: "var(--hkui-sys-space-s)" }}>
                <TextField
                  variant="filled"
                  size="s"
                  type="number"
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  style={{ width: "96px" }}
                />
                <label className="den-row" style={{ gap: "6px", fontSize: "var(--hkui-sys-font-size-xs)" }}>
                  <Switch
                    checked={secure}
                    onChange={(e) => setSecure(e.target.checked)}
                    aria-label="직접 TLS 사용"
                  />
                  <span>직접 TLS (465)</span>
                </label>
              </div>
            }
          />
          <SettingsRow
            label="인증 사용자명"
            control={
              <TextField
                variant="filled"
                size="s"
                placeholder="noreply@example.com"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                style={{ width: "min(280px, 100%)" }}
              />
            }
          />
          <SettingsRow
            label="인증 비밀번호"
            description={
              initial.hasPassword
                ? `저장됨 (${initial.passwordHint ?? "••••••••"}) — 비워 두면 기존 비밀번호를 유지합니다.`
                : "SMTP 비밀번호 또는 앱 패스워드를 입력하세요."
            }
            control={
              <div className="den-row" style={{ gap: "8px", width: "min(280px, 100%)", flexWrap: "nowrap" }}>
                <TextField
                  variant="filled"
                  size="s"
                  type="password"
                  placeholder={initial.hasPassword ? "변경 시에만 입력" : "비밀번호 입력"}
                  value={password}
                  disabled={clearPassword}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{ flex: 1, minWidth: 0 }}
                />
                {initial.hasPassword ? (
                  <Button
                    type="button"
                    variant={clearPassword ? "filled" : "outlined"}
                    color={clearPassword ? "danger" : "neutral"}
                    size="s"
                    onClick={() => {
                      setClearPassword((v) => !v);
                      setPassword("");
                    }}
                  >
                    {clearPassword ? "삭제 예정" : "제거"}
                  </Button>
                ) : null}
              </div>
            }
          />
          <SettingsRow
            label="발신 이메일 주소"
            description="수신자에게 표시될 발신자 주소입니다."
            control={
              <TextField
                variant="filled"
                size="s"
                type="email"
                placeholder="den@example.com"
                value={fromAddress}
                onChange={(e) => setFromAddress(e.target.value)}
                style={{ width: "min(280px, 100%)" }}
              />
            }
          />
        </SettingsSection>

        <div className="den-row-between">
          <div className="den-row" style={{ gap: "8px" }}>
            <Badge color={initial.enabled ? "success" : "neutral"} variant="filled" size="s">
              {initial.enabled ? "SMTP 활성" : "SMTP 비활성"}
            </Badge>
          </div>
          <Button
            type="submit"
            color="brand"
            variant="accent"
            size="s"
            loading={saveMutation.isPending}
            start={<Icon name="check" size={14} />}
          >
            설정 저장
          </Button>
        </div>
      </form>

      <SettingsSection
        title="연결 테스트"
        description="현재 저장된 SMTP 설정으로 테스트 메일을 보내 정상 수신을 확인합니다."
      >
        <SettingsRow
          label="테스트 수신 이메일"
          description="설정을 저장한 뒤 테스트 메일을 발송하세요."
          control={
            <form className="den-row" style={{ gap: "8px", width: "min(320px, 100%)", flexWrap: "nowrap" }} onSubmit={handleTest}>
              <TextField
                variant="filled"
                size="s"
                type="email"
                placeholder="you@example.com"
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                required
                style={{ flex: 1, minWidth: 0 }}
              />
              <Button
                type="submit"
                variant="outlined"
                size="s"
                loading={testMutation.isPending}
                start={<Icon name="inbox" size={14} />}
              >
                발송
              </Button>
            </form>
          }
        />
      </SettingsSection>
    </>
  );
}

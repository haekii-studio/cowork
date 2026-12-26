import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Select, Spinner, useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { WorkspaceSmtpView } from "@/shared/api/types";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";

const SMTP_PROVIDER_PRESETS = [
  { id: "resend", label: "Resend (권장)", host: "smtp.resend.com", port: "465", secure: true },
  { id: "gmail", label: "Google Workspace · Gmail", host: "smtp.gmail.com", port: "587", secure: false },
  {
    id: "ses",
    label: "AWS SES (서울)",
    host: "email-smtp.ap-northeast-2.amazonaws.com",
    port: "587",
    secure: false,
  },
  { id: "naverworks", label: "Naver Works", host: "smtp.worksmobile.com", port: "465", secure: true },
  { id: "mailgun", label: "Mailgun", host: "smtp.mailgun.org", port: "587", secure: false },
  { id: "custom", label: "직접 입력", host: "", port: "", secure: false },
] as const;

export function AdminSmtpPanel() {
  const smtpQuery = useQuery({
    queryKey: coworkQueryKeys.smtpSettings,
    queryFn: () => coworkApi.smtp.get(),
  });

  if (smtpQuery.isLoading || !smtpQuery.data) {
    return (
      <SettingsPageFrame
        title="메일"
        description="멤버 초대 메일과 로그인 이메일 인증에 사용할 메일 서버를 설정해요."
      >
        <div className="py-10 flex justify-center">
          <Spinner label="메일 설정 불러오는 중" />
        </div>
      </SettingsPageFrame>
    );
  }

  return (
    <SmtpSettingsEditor
      key={smtpQuery.data.updatedAt || "smtp-default"}
      initial={smtpQuery.data}
    />
  );
}

function SmtpSettingsEditor({ initial }: { initial: WorkspaceSmtpView }) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const initialPreset =
    SMTP_PROVIDER_PRESETS.find((p) => p.host && p.host === (initial.host ?? ""))?.id ?? "custom";

  const [enabled, setEnabled] = useState(initial.enabled);
  const [requireEmailMfa, setRequireEmailMfa] = useState(initial.requireEmailMfa);
  const [presetId, setPresetId] = useState<string>(initialPreset);
  const [host, setHost] = useState(initial.host ?? "");
  const [port, setPort] = useState(initial.port ? String(initial.port) : "587");
  const [secure, setSecure] = useState(initial.secure);
  const [username, setUsername] = useState(initial.username ?? "");
  const [password, setPassword] = useState("");
  const [clearPassword, setClearPassword] = useState(false);
  const [fromAddress, setFromAddress] = useState(initial.fromAddress ?? "");
  const [testRecipient, setTestRecipient] = useState("");
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const isDirty =
    enabled !== initial.enabled ||
    (enabled ? requireEmailMfa : false) !== (initial.enabled ? initial.requireEmailMfa : false) ||
    host !== (initial.host ?? "") ||
    port !== (initial.port ? String(initial.port) : "587") ||
    secure !== initial.secure ||
    username !== (initial.username ?? "") ||
    password.length > 0 ||
    clearPassword ||
    fromAddress !== (initial.fromAddress ?? "");

  const saveMutation = useMutation({
    mutationFn: () =>
      coworkApi.smtp.update({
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
      queryClient.setQueryData(coworkQueryKeys.smtpSettings, updated);
      setPassword("");
      setClearPassword(false);
      setFormError(null);
      toast.show({ title: "메일 설정을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      setFormError(
        err instanceof ProblemDetailsError ? err.message : "메일 설정 저장에 실패했어요.",
      );
    },
  });

  const testMutation = useMutation({
    mutationFn: (to: string) => coworkApi.smtp.sendTest(to),
    onSuccess: (res) => {
      if (res.delivered) {
        setTestFeedback({ ok: true, text: "테스트 메일을 발송했어요." });
      } else {
        setTestFeedback({
          ok: false,
          text: res.reason ?? "메일 연결 정보를 다시 확인해 주세요.",
        });
      }
    },
    onError: (err) => {
      setTestFeedback({
        ok: false,
        text: err instanceof ProblemDetailsError ? err.message : "테스트 발송에 실패했어요.",
      });
    },
  });

  const handleReset = () => {
    setEnabled(initial.enabled);
    setRequireEmailMfa(initial.requireEmailMfa);
    setPresetId(initialPreset);
    setHost(initial.host ?? "");
    setPort(initial.port ? String(initial.port) : "587");
    setSecure(initial.secure);
    setUsername(initial.username ?? "");
    setPassword("");
    setClearPassword(false);
    setFromAddress(initial.fromAddress ?? "");
    setFormError(null);
  };

  return (
    <SettingsPageFrame
      title="메일"
      description="멤버 초대 메일과 로그인 이메일 인증에 사용할 메일 서버를 설정해요."
      footer={
        <DirtyActionBar
          dirty={isDirty}
          saving={saveMutation.isPending}
          onReset={handleReset}
          onSave={() => {
            setFormError(null);
            saveMutation.mutate();
          }}
        />
      }
    >
      {formError ? (
        <div
          role="alert"
          className="rounded-[10px] bg-danger-quiet border border-danger-quiet px-4 py-2.5 text-[13px] text-danger-on-quiet"
        >
          {formError}
        </div>
      ) : null}

      {/* 1. 발송 · 보안 정책 */}
      <section aria-label="발송 및 보안 정책" className="flex flex-col divide-y divide-surface -mt-2">
        <div className="py-3 flex items-center justify-between gap-6">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[14px] font-medium text-normal">메일 발송</span>
            <span className="text-[12.5px] leading-4 text-quiet break-keep">
              초대 메일과 로그인 인증 메일을 발송해요. 끄면 초대 링크를 직접 복사해 전달해요.
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span
              className={
                enabled
                  ? "inline-flex items-center gap-1.5 h-6 px-2.5 rounded-selector bg-success-quiet text-[11.5px] font-medium text-success-on-quiet shrink-0"
                  : "inline-flex items-center gap-1.5 h-6 px-2.5 rounded-selector bg-surface-lowered text-[11.5px] font-medium text-quiet shrink-0"
              }
            >
              <span
                className={
                  enabled
                    ? "w-1.5 h-1.5 rounded-full bg-success"
                    : "w-1.5 h-1.5 rounded-full bg-current opacity-55"
                }
              />
              {enabled ? "사용 중" : "꺼짐"}
            </span>
            <CoworkToggle
              checked={enabled}
              ariaLabel="메일 발송 사용"
              onChange={(next) => {
                setEnabled(next);
                if (!next) {
                  setRequireEmailMfa(false);
                  setTestFeedback(null);
                }
              }}
            />
          </div>
        </div>

        <div
          className={`py-3 flex items-center justify-between gap-6 transition-opacity ${
            enabled ? "" : "opacity-50"
          }`}
        >
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[14px] font-medium text-normal">로그인 이메일 2단계 인증</span>
            <span className="text-[12.5px] leading-4 text-quiet break-keep">
              {enabled
                ? "비밀번호 입력 뒤 이메일 6자리 코드로 한 번 더 확인해요. 메일 발송이 켜져 있을 때만 사용할 수 있어요."
                : "메일 발송을 켜면 설정할 수 있어요."}
            </span>
          </div>
          <CoworkToggle
            checked={enabled && requireEmailMfa}
            disabled={!enabled}
            ariaLabel="로그인 이메일 2단계 인증"
            onChange={setRequireEmailMfa}
          />
        </div>
      </section>

      {/* 꺼짐 상태 안내 배너 */}
      {!enabled ? (
        <div
          role="status"
          className="-mt-2 rounded-[10px] bg-surface-lowered border border-surface px-4 py-2.5 flex items-start gap-2.5"
        >
          <Icon name="bell" size={16} className="text-quiet mt-0.5 shrink-0" />
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">메일 발송이 꺼져 있어요</span>
            <p className="text-[12.5px] leading-[18px] text-quiet break-keep">
              멤버를 초대하면 이메일 대신 초대 링크를 복사해 전달해요. 2단계 인증 메일과 테스트 발송은 메일 발송을 켠 뒤 사용할 수 있어요.
            </p>
          </div>
        </div>
      ) : null}

      {/* 2. 메일 서버 연결 */}
      <section aria-label="메일 서버 연결" className="border-t border-surface pt-5 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
              메일 서버 연결
            </h2>
            <p className="text-[12.5px] leading-4 text-quiet">
              자주 쓰는 메일 공급자를 고르면 호스트와 포트를 자동으로 채워요.
            </p>
          </div>
          {!enabled ? (
            <span className="text-[11.5px] font-medium text-quiet shrink-0">
              미리 입력해 두고 발송을 켤 수 있어요
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3.5">
          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">메일 공급자</span>
            <Select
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
            >
              {SMTP_PROVIDER_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </label>

          <div className="flex flex-col gap-1.5 min-w-0">
            <label htmlFor="smtp-from" className="text-[13px] font-medium text-normal">
              발신 이메일 주소
            </label>
            <input
              id="smtp-from"
              type="email"
              placeholder="cowork@haekii.example"
              value={fromAddress}
              onChange={(e) => setFromAddress(e.target.value)}
              className="cowork-input font-mono text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)]"
            />
            <span className="text-[12px] leading-4 text-quiet">
              초대 메일과 인증 코드의 보내는 주소로 표시돼요.
            </span>
          </div>

          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">SMTP 호스트</span>
            <input
              type="text"
              placeholder="smtp.resend.com"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              className="cowork-input font-mono text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)]"
            />
          </label>

          <div className="grid grid-cols-[96px_1fr] gap-2.5 min-w-0">
            <label className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[13px] font-medium text-normal">포트</span>
              <input
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="cowork-input font-mono text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)] tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[13px] font-medium text-normal">보안 연결</span>
              <Select
                value={secure ? "tls" : "starttls"}
                onChange={(e) => {
                  const isTls = e.target.value === "tls";
                  setSecure(isTls);
                  setPort(isTls ? "465" : "587");
                }}
              >
                <option value="tls">직접 TLS (465)</option>
                <option value="starttls">STARTTLS (587)</option>
              </Select>
            </label>
          </div>

          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">인증 사용자명</span>
            <input
              type="text"
              placeholder="resend"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="cowork-input font-mono text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)]"
            />
          </label>

          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="smtp-pass" className="text-[13px] font-medium text-normal">
                인증 비밀번호
              </label>
              {initial.hasPassword && !clearPassword ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-medium text-success-on-quiet">저장됨</span>
                  <span className="text-quiet/40 text-[11px]" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setClearPassword(true);
                      setPassword("");
                    }}
                    className="text-[11px] font-medium text-danger hover:underline rounded-sm"
                  >
                    제거
                  </button>
                </div>
              ) : null}
            </div>
            <input
              id="smtp-pass"
              type="password"
              autoComplete="new-password"
              placeholder={initial.hasPassword ? "변경 시에만 입력" : "비밀번호 입력"}
              value={password}
              disabled={clearPassword}
              onChange={(e) => setPassword(e.target.value)}
              className="cowork-input"
            />
            <span className="text-[12px] leading-4 text-quiet">
              {clearPassword
                ? "저장 시 보관된 비밀번호를 제거해요."
                : "AES-256-GCM으로 암호화해 보관해요."}
            </span>
          </div>
        </div>
      </section>

      {/* 3. 연결 테스트 */}
      <section aria-label="연결 테스트" className="border-t border-surface pt-5 flex flex-col gap-2.5">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
              연결 테스트
            </h2>
            {!enabled ? (
              <span className="inline-flex items-center h-5 px-2 rounded-selector bg-surface-lowered text-[11px] font-medium text-quiet">
                발송 꺼짐
              </span>
            ) : null}
          </div>
          <p className="text-[12.5px] leading-4 text-quiet">
            저장된 설정으로 테스트 메일을 보내 정상 발송되는지 확인해요.
          </p>
        </div>

        <form
          className="flex flex-col sm:flex-row sm:items-center gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!enabled || !testRecipient.trim()) return;
            setTestFeedback(null);
            testMutation.mutate(testRecipient.trim());
          }}
        >
          <input
            type="email"
            disabled={!enabled}
            placeholder="you@haekii.example"
            value={testRecipient}
            onChange={(e) => setTestRecipient(e.target.value)}
            className="cowork-input sm:flex-1 min-w-0 font-mono text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)]"
          />
          <button
            type="submit"
            disabled={!enabled || !testRecipient.trim() || testMutation.isPending}
            className="cowork-btn-secondary h-10 px-4 shrink-0"
          >
            {testMutation.isPending ? "발송 중..." : "테스트 발송"}
          </button>
        </form>

        {!enabled ? (
          <p className="text-[12px] leading-4 text-quiet">
            메일 발송을 켜고 저장한 뒤 테스트 메일을 보낼 수 있어요.
          </p>
        ) : null}

        {testFeedback ? (
          <p
            className={
              testFeedback.ok
                ? "text-[12px] font-medium text-success-on-quiet inline-flex items-center gap-1.5"
                : "text-[12px] font-medium text-danger inline-flex items-center gap-1.5"
            }
          >
            <Icon name={testFeedback.ok ? "check-circle" : "danger"} size={15} />
            <span>{testFeedback.text}</span>
          </p>
        ) : null}
      </section>
    </SettingsPageFrame>
  );
}

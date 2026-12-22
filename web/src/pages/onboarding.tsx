import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button, Select, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { denApi } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { BrandMark } from "@/shared/ui/brand-mark";
import { Icon } from "@/shared/ui/icon";

interface InviteDraftRow {
  id: string;
  email: string;
  role: "member" | "admin";
}

export const Route = createFileRoute("/onboarding")({
  validateSearch: (search: Record<string, unknown>): { org?: string } => ({
    org: typeof search.org === "string" && search.org.trim() ? search.org.trim() : undefined,
  }),
  component: WorkspaceOnboardingPage,
});

/**
 * Day-0 전용 온보딩 화면 (2/2).
 * 일회성 온보딩을 위해 사이드바에 가짜 '홈' 메뉴를 두지 않고, 중앙 집중 1컬럼으로 팀원 초대와 선택 연결을 처리합니다.
 */
function WorkspaceOnboardingPage() {
  const { org } = Route.useSearch();
  const navigate = useNavigate();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const workspaceName = org ?? branding.name;

  const [rows, setRows] = useState<InviteDraftRow[]>([
    { id: "r1", email: "", role: "member" },
    { id: "r2", email: "", role: "member" },
  ]);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);

  const inviteLink =
    createdInviteUrl ??
    (typeof window !== "undefined"
      ? `${window.location.origin}/invite/preview`
      : "https://coop.local/invite/preview");

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      { id: `r-${Date.now().toString(36)}`, email: "", role: "member" },
    ]);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      toast.show({ title: "초대 링크를 복사했어요", color: "success" });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.show({ title: "링크 복사에 실패했어요", color: "danger" });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const validRows = rows
      .map((r) => ({ email: r.email.trim(), role: r.role }))
      .filter((r) => r.email.length > 0);

    if (validRows.length === 0) {
      await navigate({ to: "/admin/bots" });
      return;
    }

    setSubmitting(true);
    try {
      let lastUrl: string | null = null;
      for (const item of validRows) {
        const created = await denApi.invitations.create({
          email: item.email,
          role: item.role,
        });
        if (created.inviteUrl) {
          lastUrl = created.inviteUrl;
        }
      }
      if (lastUrl) {
        setCreatedInviteUrl(lastUrl);
      }
      toast.show({
        title: `${validRows.length}명에게 초대장을 생성했어요`,
        color: "success",
      });
      await navigate({ to: "/admin/bots" });
    } catch (err) {
      toast.show({
        title: "초대장 생성에 실패했어요",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="coop-onboarding-shell">
      <header className="coop-onboarding-header">
        <div className="coop-onboarding-brand">
          <BrandMark branding={branding} size="s" />
          <span className="coop-onboarding-brand-name">{workspaceName}</span>
        </div>

        <div className="coop-onboarding-header-actions">
          <span className="coop-onboarding-step">2 / 2</span>
          <Button
            variant="plain"
            size="s"
            render={<Link to="/admin/bots" />}
          >
            건너뛰기
          </Button>
        </div>
      </header>

      <main className="coop-onboarding-main">
        <div className="coop-onboarding-column">
          <div className="coop-onboarding-intro">
            <h1>함께 일할 팀원을 초대해 보세요</h1>
            <p>초대장은 나중에 멤버 설정에서도 보낼 수 있어요.</p>
          </div>

          <form className="coop-onboarding-form" onSubmit={(e) => void handleSubmit(e)}>
            <section className="coop-onboarding-section" aria-label="이메일 초대">
              <div className="coop-onboarding-invite-list">
                {rows.map((row, idx) => (
                  <div key={row.id} className="coop-onboarding-invite-row">
                    <TextField
                      type="email"
                      variant="filled"
                      size="m"
                      aria-label={`팀원 이메일 ${idx + 1}`}
                      placeholder="name@company.com"
                      value={row.email}
                      onChange={(e) => {
                        const value = e.target.value;
                        setRows((prev) =>
                          prev.map((item) =>
                            item.id === row.id ? { ...item, email: value } : item,
                          ),
                        );
                      }}
                    />
                    <Select
                      variant="filled"
                      size="m"
                      aria-label={`역할 선택 ${idx + 1}`}
                      value={row.role}
                      onChange={(e) => {
                        const role = e.target.value === "admin" ? "admin" : "member";
                        setRows((prev) =>
                          prev.map((item) =>
                            item.id === row.id ? { ...item, role } : item,
                          ),
                        );
                      }}
                    >
                      <option value="member">멤버</option>
                      <option value="admin">관리자</option>
                    </Select>
                  </div>
                ))}
              </div>

              <div className="coop-onboarding-add-wrap">
                <Button
                  type="button"
                  variant="plain"
                  color="brand"
                  size="s"
                  start={<Icon name="plus" size={14} />}
                  onClick={handleAddRow}
                >
                  이메일 추가
                </Button>
              </div>
            </section>

            <section className="coop-onboarding-link-row" aria-label="초대 링크">
              <div className="coop-onboarding-link-meta">
                <span className="coop-onboarding-link-label">초대 링크</span>
                <code className="coop-onboarding-link-code">{inviteLink}</code>
              </div>
              <Button
                type="button"
                variant="filled"
                size="s"
                start={<Icon name={copied ? "check" : "copy"} size={14} />}
                onClick={() => void handleCopyLink()}
              >
                {copied ? "복사됨" : "링크 복사"}
              </Button>
            </section>

            <section className="coop-onboarding-optional" aria-label="선택 연결">
              <p className="coop-onboarding-section-kicker">
                지금 함께 연결할 수 있어요 (선택)
              </p>

              <div className="coop-onboarding-opt-list">
                <div className="coop-onboarding-opt-row">
                  <span className="coop-onboarding-opt-icon" aria-hidden="true">
                    <Icon name="grid" variant="duotone" size={18} />
                  </span>
                  <div className="coop-onboarding-opt-text">
                    <strong>사내 웹 앱 연결</strong>
                    <span>자주 쓰는 사내 사이트나 도구를 추가해요.</span>
                  </div>
                  <Button
                    type="button"
                    variant="plain"
                    size="s"
                    render={<Link to="/admin/bots" />}
                  >
                    연결
                  </Button>
                </div>

                <div className="coop-onboarding-opt-row">
                  <span className="coop-onboarding-opt-icon" aria-hidden="true">
                    <Icon name="sparkles" variant="duotone" size={18} />
                  </span>
                  <div className="coop-onboarding-opt-text">
                    <strong>AI 연결</strong>
                    <span>팀에서 함께 쓸 AI 키를 등록해요.</span>
                  </div>
                  <Button
                    type="button"
                    variant="plain"
                    size="s"
                    render={<Link to="/admin/llm" />}
                  >
                    설정
                  </Button>
                </div>
              </div>
            </section>

            <div className="coop-onboarding-footer">
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="m"
                loading={submitting}
              >
                초대 보내고 시작하기
              </Button>
              <Button
                type="button"
                variant="plain"
                size="m"
                render={<Link to="/admin/bots" />}
              >
                나중에 하기
              </Button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}

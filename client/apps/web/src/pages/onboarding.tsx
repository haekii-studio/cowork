import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button, Select, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { coworkApi } from "@/shared/api/cowork-api";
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
      : "https://cowork.local/invite/preview");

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
      await navigate({ to: "/admin/agents" });
      return;
    }

    setSubmitting(true);
    try {
      let lastUrl: string | null = null;
      for (const item of validRows) {
        const created = await coworkApi.invitations.create({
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
      await navigate({ to: "/admin/agents" });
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
    <div className="cowork-onboarding-shell">
      <header className="cowork-onboarding-header">
        <div className="cowork-onboarding-brand">
          <BrandMark branding={branding} size="s" />
          <span className="cowork-onboarding-brand-name">{workspaceName}</span>
        </div>

        <div className="cowork-onboarding-header-actions">
          <span className="cowork-onboarding-step">2 / 2</span>
          <Button
            variant="plain"
            size="s"
            render={<Link to="/admin/agents" />}
          >
            건너뛰기
          </Button>
        </div>
      </header>

      <main className="cowork-onboarding-main">
        <div className="cowork-onboarding-column">
          <div className="cowork-onboarding-intro">
            <h1>함께 일할 팀원을 초대해 보세요</h1>
            <p>초대장은 나중에 멤버 설정에서도 보낼 수 있어요.</p>
          </div>

          <form noValidate className="cowork-onboarding-form" onSubmit={(e) => void handleSubmit(e)}>
            <section className="cowork-onboarding-section" aria-label="이메일 초대">
              <div className="cowork-onboarding-invite-list">
                {rows.map((row, idx) => (
                  <div key={row.id} className="cowork-onboarding-invite-row">
                    <TextField
                      type="email"
                      variant="outlined"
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
                      variant="outlined"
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

              <div className="cowork-onboarding-add-wrap">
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

            <section className="cowork-onboarding-link-row" aria-label="초대 링크">
              <span className="cowork-onboarding-link-label">초대 링크</span>
              <div className="cowork-onboarding-link-field">
                <TextField
                  variant="outlined"
                  size="s"
                  readOnly
                  aria-label="초대 링크 주소"
                  className="cowork-onboarding-link-input"
                  value={inviteLink}
                />
              </div>
              <Button
                type="button"
                variant="filled"
                size="s"
                color={copied ? "success" : "neutral"}
                start={<Icon name={copied ? "check" : "copy"} size={14} />}
                onClick={() => void handleCopyLink()}
              >
                {copied ? "복사됨" : "링크 복사"}
              </Button>
            </section>

            <section className="cowork-onboarding-optional" aria-label="선택 연결">
              <p className="cowork-onboarding-section-kicker">
                지금 함께 연결할 수 있어요 (선택)
              </p>

              <div className="cowork-onboarding-opt-list">
                <div className="cowork-onboarding-opt-row">
                  <div className="cowork-onboarding-opt-text">
                    <strong>사내 웹 앱 연결</strong>
                    <span>자주 쓰는 사내 사이트나 도구를 추가해요.</span>
                  </div>
                  <Button
                    type="button"
                    variant="plain"
                    color="brand"
                    size="s"
                    render={<Link to="/admin/agents" />}
                  >
                    연결
                  </Button>
                </div>

                <div className="cowork-onboarding-opt-row">
                  <div className="cowork-onboarding-opt-text">
                    <strong>AI 연결</strong>
                    <span>팀에서 함께 쓸 AI 키를 등록해요.</span>
                  </div>
                  <Button
                    type="button"
                    variant="plain"
                    color="brand"
                    size="s"
                    render={<Link to="/admin/agents" search={{ tab: "settings" }} />}
                  >
                    설정
                  </Button>
                </div>
              </div>
            </section>

            <div className="cowork-onboarding-footer">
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
                render={<Link to="/admin/agents" />}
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

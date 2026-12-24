import { createFileRoute, redirect } from "@tanstack/react-router";
import { AdminMemberDetail } from "@/features/admin/admin-member-detail";
import { Page } from "@/shared/ui/layout/page";

export const Route = createFileRoute("/_app/admin/users_/$userId")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/admin/members/$userId", params: { userId: params.userId } });
  },
  component: AdminMemberDetailPage,
});

function AdminMemberDetailPage() {
  const { userId } = Route.useParams();
  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/git" },
        { label: "멤버 · 역할 · 팀", to: "/admin/users" },
        { label: "멤버 상세" },
      ]}
      maxWidth={760}
    >
      <AdminMemberDetail userId={userId} />
    </Page>
  );
}

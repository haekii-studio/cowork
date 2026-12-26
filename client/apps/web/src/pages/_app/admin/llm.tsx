import { useRef } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Button } from "@haekii-studio/ui-react";
import { AdminLlmPanel, type AdminLlmPanelHandle } from "@/features/admin/admin-llm-panel";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";

export const Route = createFileRoute("/_app/admin/llm")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/agents", search: { tab: "settings" } });
  },
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.llmProviders,
      queryFn: () => coworkApi.llmProviders.list(),
    }),
  component: AdminLlmKeysPage,
});

/**
 * 관리자 · AI 키 · 모델 설정 전용 페이지.
 * 좌측 관리자 사이드바에서 '사내 봇'과 독립 메뉴로 분리되어 표시됩니다.
 */
function AdminLlmKeysPage() {
  const llmPanelRef = useRef<AdminLlmPanelHandle | null>(null);

  return (
    <Page
      crumbs={[
        { label: "봇 · AI", to: "/admin/bots" },
        { label: "AI 키 · 모델" },
      ]}
      maxWidth={920}
      description="회사 공용 AI API 키와 기본 모델을 관리해요. 한 번 연결하면 모든 사원의 내 봇과 사내 봇이 바로 동작해요."
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          className="cowork-header-mobile-circle"
          aria-label="API 키 연결"
          title="API 키 연결"
          start={<Icon name="plus" size={18} />}
          onClick={() => llmPanelRef.current?.openCreate()}
        >
          <span className="cowork-desktop-only">API 키 연결</span>
        </Button>
      }
    >
      <AdminLlmPanel actionRef={llmPanelRef} />
    </Page>
  );
}

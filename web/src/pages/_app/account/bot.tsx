import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Spinner } from "@haekii-studio/ui-react";
import { BotEditorWorkbench } from "@/features/assistant/bot-editor-workbench";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Page } from "@/shared/ui/layout/page";

export const Route = createFileRoute("/_app/account/bot")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.assistantProfile,
      queryFn: () => denApi.assistant.getProfile(),
    }),
  component: AccountBotSettingsPage,
});

function AccountBotSettingsPage() {
  const profileQuery = useQuery({
    queryKey: denQueryKeys.assistantProfile,
    queryFn: () => denApi.assistant.getProfile(),
  });

  const bot = profileQuery.data;

  return (
    <Page
      crumbs={[
        { label: "내 계정", to: "/account" },
        { label: "내 봇 설정" },
      ]}
      maxWidth={1120}
      description="나만의 1:1 개인 AI 비서의 캐릭터 외형, 응답 지침, 장착 도구, 장기 기억과 API 사용 통계를 관리합니다."
    >
      {profileQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "64px 0" }}>
          <Spinner label="내 봇 정보를 불러오는 중" />
        </div>
      ) : !bot ? (
        <DenEmptyState
          kind="error"
          title="내 봇 정보를 불러오지 못했습니다"
          description="잠시 후 페이지를 새로고침해 다시 시도해 주세요."
        />
      ) : (
        <BotEditorWorkbench bot={bot} />
      )}
    </Page>
  );
}

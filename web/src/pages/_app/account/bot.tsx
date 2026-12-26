import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/account/bot")({
  component: AccountBotRedirectPage,
});

/**
 * UI v2에서 워크스페이스 에이전트로 통합되었으므로
 * 기존 /account/bot 진입은 /account/chat으로 안내합니다.
 */
function AccountBotRedirectPage() {
  const navigate = useNavigate();

  useEffect(() => {
    void navigate({ to: "/account/chat", replace: true });
  }, [navigate]);

  return null;
}

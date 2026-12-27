import { createFileRoute } from "@tanstack/react-router";
import { AccountProfileStatusView } from "./index";

export const Route = createFileRoute("/_app/account/profile")({
  component: AccountProfileStatusView,
});

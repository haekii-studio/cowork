import { createFileRoute, redirect } from "@tanstack/react-router";

/** 구 온톨로지 목록 경로를 통합 지식베이스(/knowledge)로 리다이렉트합니다. */
export const Route = createFileRoute("/_app/ontology/")({
  beforeLoad: () => {
    throw redirect({ to: "/knowledge", replace: true });
  },
  component: () => null,
});

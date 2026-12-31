import { createFileRoute, redirect } from "@tanstack/react-router";

/** 구 온톨로지 상세 경로를 통합 지식베이스 상세 다이얼로그(/knowledge?key=...)로 리다이렉트합니다. */
export const Route = createFileRoute("/_app/ontology/$entityKey")({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/knowledge",
      search: { key: params.entityKey },
      replace: true,
    });
  },
  component: () => null,
});

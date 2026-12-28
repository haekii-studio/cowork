import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, Callout, Select, Textarea, useToast } from "@haekii-studio/ui-react";
import { BuilderMobileHeader } from "@/features/builder";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { BuilderToolTestResultView, CatalogItemType } from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

const VALID_ITEM_TYPES = new Set<CatalogItemType>(["app", "skill", "mcp", "guide", "bundle"]);

function parseItemType(value: unknown): CatalogItemType | undefined {
  return typeof value === "string" && VALID_ITEM_TYPES.has(value as CatalogItemType)
    ? (value as CatalogItemType)
    : undefined;
}

export const Route = createFileRoute("/_app/builder/tester")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { slug?: string; itemType?: CatalogItemType } => ({
    slug: typeof search.slug === "string" && search.slug.trim() ? search.slug.trim() : undefined,
    itemType: parseItemType(search.itemType),
  }),
  component: BuilderTesterPage,
});

function BuilderTesterPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const toast = useToast();
  const { setTopbarMeta } = useWorkspaceShell();

  const selectedSlug = search.slug ?? "_cowork";
  const selectedItemType = selectedSlug === "_cowork" ? undefined : search.itemType;

  const [selectedToolName, setSelectedToolName] = useState("");
  const [argsText, setArgsText] = useState("{}");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [result, setResult] = useState<BuilderToolTestResultView | null>(null);
  const [syncedToolKey, setSyncedToolKey] = useState("");

  useEffect(() => {
    setTopbarMeta({
      crumbs: [{ label: "에이전틱 빌더", to: "/builder" }, { label: "연결 테스트" }],
    });
    return () => setTopbarMeta(null);
  }, [setTopbarMeta]);

  const pluginsQuery = useQuery({
    queryKey: coworkQueryKeys.plugins({ tab: "browse", source: "all", capability: "all" }),
    queryFn: () => coworkApi.plugins.list({ tab: "browse", source: "all", capability: "all" }),
  });

  const orderedPlugins = useMemo(() => {
    const items = pluginsQuery.data?.items ?? [];
    return [...items].sort((a, b) => {
      const aMcp = a.capabilities.includes("mcp") || Boolean(a.mcpUrl) || a.itemType === "mcp" ? 0 : 1;
      const bMcp = b.capabilities.includes("mcp") || Boolean(b.mcpUrl) || b.itemType === "mcp" ? 0 : 1;
      if (aMcp !== bMcp) return aMcp - bMcp;
      return a.title.localeCompare(b.title, "ko");
    });
  }, [pluginsQuery.data?.items]);

  const toolsQuery = useQuery({
    queryKey: coworkQueryKeys.builderTools(selectedSlug, selectedItemType),
    queryFn: () => coworkApi.builder.listTools(selectedSlug, selectedItemType),
  });

  const tools = useMemo(() => toolsQuery.data?.tools ?? [], [toolsQuery.data?.tools]);

  const resolvedTool = useMemo(() => {
    if (!tools.length) return null;
    return tools.find((tool) => tool.name === selectedToolName) ?? tools[0] ?? null;
  }, [tools, selectedToolName]);

  // 도구 또는 플러그인이 바뀌면 sampleArgs로 JSON 입력란을 동기화합니다.
  const currentToolKey = resolvedTool
    ? `${selectedSlug}:${selectedItemType ?? "auto"}:${resolvedTool.name}`
    : "";
  if (currentToolKey && currentToolKey !== syncedToolKey) {
    setSyncedToolKey(currentToolKey);
    setSelectedToolName(resolvedTool!.name);
    setArgsText(JSON.stringify(resolvedTool!.sampleArgs ?? {}, null, 2));
    setJsonError(null);
    setResult(null);
  } else if (!resolvedTool && syncedToolKey) {
    setSyncedToolKey("");
    setSelectedToolName("");
    setArgsText("{}");
    setResult(null);
  }

  const runMutation = useMutation({
    mutationFn: async () => {
      if (!resolvedTool) {
        throw new Error("실행할 도구를 먼저 선택해 주세요.");
      }
      let parsedArgs: Record<string, unknown> = {};
      const trimmed = argsText.trim();
      if (trimmed) {
        const parsed: unknown = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("입력 파라미터는 JSON 객체({}) 형태여야 해요.");
        }
        parsedArgs = parsed as Record<string, unknown>;
      }
      return coworkApi.builder.testTool(selectedSlug, {
        itemType: selectedItemType,
        toolName: resolvedTool.name,
        args: parsedArgs,
      });
    },
    onSuccess: (res) => {
      setJsonError(null);
      setResult(res);
    },
    onError: (err) => {
      if (err instanceof SyntaxError) {
        setJsonError("JSON 형식이 올바르지 않아요. 쉼표와 따옴표를 확인해 주세요.");
        return;
      }
      if (err instanceof ProblemDetailsError) {
        toast.show({ title: err.message, color: "danger" });
        return;
      }
      setJsonError(err instanceof Error ? err.message : "요청을 실행하지 못했어요.");
    },
  });

  const handlePluginChange = (rawValue: string) => {
    setResult(null);
    setJsonError(null);
    if (rawValue === "_cowork") {
      void navigate({ to: "/builder/tester", search: {}, replace: true });
      return;
    }
    const [typePart, slugPart] = rawValue.split(":");
    const nextItemType = parseItemType(typePart);
    void navigate({
      to: "/builder/tester",
      search: { slug: slugPart, itemType: nextItemType },
      replace: true,
    });
  };

  const handleFormatJson = () => {
    try {
      const parsed = JSON.parse(argsText.trim() || "{}");
      setArgsText(JSON.stringify(parsed, null, 2));
      setJsonError(null);
    } catch {
      setJsonError("JSON 형식이 올바르지 않아 정렬할 수 없어요.");
    }
  };

  const copyResponse = async () => {
    if (!result) return;
    const text =
      result.error && result.output === null
        ? result.error
        : JSON.stringify(result.output ?? null, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: "응답 내용을 복사했어요.", color: "success" });
    } catch {
      toast.show({ title: "클립보드 복사에 실패했어요.", color: "warning" });
    }
  };

  const currentSelectValue =
    selectedSlug === "_cowork"
      ? "_cowork"
      : (() => {
          const matched = orderedPlugins.find(
            (p) =>
              p.slug === selectedSlug &&
              (!selectedItemType || p.itemType === selectedItemType),
          );
          return matched
            ? `${matched.itemType}:${matched.slug}`
            : `${selectedItemType ?? "mcp"}:${selectedSlug}`;
        })();

  const writeBlocked = Boolean(resolvedTool?.isWrite && !toolsQuery.data?.canExecuteWrite);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface">
      <BuilderMobileHeader />

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[700px] mx-auto px-4 md:px-6 py-6 md:py-8 pb-24 md:pb-12 flex flex-col gap-6">
          <div>
            <h1 className="text-[20px] leading-[26px] font-semibold tracking-[-0.025em] text-normal m-0">
              연결 테스트
            </h1>
            <p className="text-[13px] text-quiet m-0 mt-1">
              등록된 플러그인 도구를 호출해 응답과 권한 동작을 확인합니다.
            </p>
          </div>

          {/* 1행 요청 바 */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="sm:w-[210px] shrink-0">
              <Select
                variant="filled"
                size="m"
                aria-label="플러그인 선택"
                value={currentSelectValue}
                onChange={(e) => handlePluginChange(e.target.value)}
              >
                <option value="_cowork">Cowork 기본 도구</option>
                {orderedPlugins.map((plugin) => (
                  <option
                    key={plugin.canonicalKey}
                    value={`${plugin.itemType}:${plugin.slug}`}
                  >
                    {plugin.title}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex-1 min-w-0">
              <Select
                variant="filled"
                size="m"
                aria-label="도구 선택"
                value={resolvedTool?.name ?? ""}
                disabled={toolsQuery.isLoading || tools.length === 0}
                onChange={(e) => setSelectedToolName(e.target.value)}
                className="font-mono text-[12.5px]"
              >
                {toolsQuery.isLoading ? (
                  <option value="">도구 목록 불러오는 중...</option>
                ) : tools.length === 0 ? (
                  <option value="">호출 가능한 도구 없음</option>
                ) : (
                  tools.map((tool) => (
                    <option key={tool.name} value={tool.name}>
                      {tool.name}
                      {tool.isWrite ? " [쓰기]" : ""}
                    </option>
                  ))
                )}
              </Select>
            </div>

            <Button
              color="brand"
              size="m"
              loading={runMutation.isPending}
              disabled={!resolvedTool || writeBlocked}
              onClick={() => runMutation.mutate()}
              className="shrink-0"
            >
              실행
            </Button>
          </div>

          {/* 도구 설명 및 상태 안내 */}
          {toolsQuery.data && toolsQuery.data.warnings.length > 0 ? (
            <Callout color="warning" size="s">
              <ul className="m-0 pl-4 text-[12.5px] flex flex-col gap-0.5">
                {toolsQuery.data.warnings.map((warning, idx) => (
                  <li key={`${idx}-${warning}`}>{warning}</li>
                ))}
              </ul>
            </Callout>
          ) : null}

          {writeBlocked ? (
            <Callout color="warning" size="s">
              <p className="m-0 text-[12.5px]">
                선택한 도구는 쓰기 작업입니다. 테스트 실행에는 관리자 또는 에이전트 관리 권한이 필요해요.
              </p>
            </Callout>
          ) : null}

          {toolsQuery.isError ? (
            <Callout color="danger" size="s">
              <p className="m-0 text-[12.5px]">
                {toolsQuery.error instanceof ProblemDetailsError
                  ? toolsQuery.error.message
                  : "플러그인 도구 목록을 불러오지 못했어요."}
              </p>
            </Callout>
          ) : null}

          {resolvedTool?.description ? (
            <p className="text-[12.5px] text-quiet m-0 -mt-3">
              {resolvedTool.description}
            </p>
          ) : null}

          {/* 입력 파라미터 */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[12.5px] font-semibold text-normal m-0">입력 파라미터</h2>
              <div className="flex items-center gap-3">
                <Button variant="plain" size="xs" onClick={handleFormatJson}>
                  정렬
                </Button>
                <span className="text-[11.5px] font-mono text-quiet">JSON</span>
              </div>
            </div>
            <Textarea
              variant="filled"
              size="m"
              resize="vertical"
              invalid={Boolean(jsonError)}
              aria-label="입력 파라미터 JSON"
              value={argsText}
              onChange={(e) => {
                setArgsText(e.target.value);
                if (jsonError) setJsonError(null);
              }}
              spellCheck={false}
              rows={7}
              className="font-mono text-[12.5px] leading-[1.6]"
            />
            {jsonError ? (
              <p className="text-[12px] text-danger m-0" role="alert">
                {jsonError}
              </p>
            ) : null}
          </section>

          {/* 응답 */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <h2 className="text-[12.5px] font-semibold text-normal m-0">응답</h2>
                {result ? (
                  <>
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11.5px] font-medium ${
                        result.ok ? "text-success-on-quiet" : "text-danger-on-quiet"
                      }`}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: result.ok
                            ? "var(--hkui-sys-color-success-fill-loud)"
                            : "var(--hkui-sys-color-danger-fill-loud)",
                        }}
                      />
                      {result.statusCode} {result.statusText}
                    </span>
                    <span className="text-[11.5px] font-mono text-quiet tabular-nums">
                      {result.latencyMs}ms
                    </span>
                  </>
                ) : null}
              </div>

              {result ? (
                <Button
                  variant="plain"
                  size="xs"
                  start={<Icon name="copy" size={13} />}
                  onClick={() => void copyResponse()}
                >
                  복사
                </Button>
              ) : null}
            </div>

            {result ? (
              <pre className="rounded-box bg-surface-raised border border-surface px-4 py-3.5 font-mono text-[12.5px] leading-[1.6] text-normal overflow-x-auto m-0">
                {result.error && result.output === null
                  ? result.error
                  : JSON.stringify(result.output ?? null, null, 2)}
              </pre>
            ) : (
              <div className="rounded-box bg-surface-raised border border-surface px-4 py-8 text-center text-[12.5px] text-quiet">
                플러그인과 도구를 고른 뒤 실행 버튼을 누르면 실제 응답이 여기에 표시돼요.
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

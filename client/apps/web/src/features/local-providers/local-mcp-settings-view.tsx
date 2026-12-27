import { useCallback, useEffect, useState } from "react";
import { Callout, SegmentedControl, Spinner, TextField, useToast } from "@haekii-studio/ui-react";
import type {
  DiscoveredLocalMcpServer,
  LocalMcpKeyValue,
  SavedLocalMcpServer,
} from "@cowork/desktop-contract";
import { getDesktopBridge, isDesktopRuntime } from "@/shared/platform/runtime";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { Icon } from "@/shared/ui/icon";
import { SettingsPageFrame } from "@/shared/ui/layout/settings-page-frame";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";

/**
 * 설정 → 도구 / MCP (/account/mcp) — 읽기 전용 로컬 MCP 자동 탐색 및 이 기기 저장 목록.
 */
export function LocalMcpSettingsView() {
  const toast = useToast();
  const isMobile = useIsMobile();
  const segmentSize = isMobile ? "m" : "s";
  const [discovered, setDiscovered] = useState<DiscoveredLocalMcpServer[]>([]);
  const [saved, setSaved] = useState<SavedLocalMcpServer[]>([]);
  const [loading, setLoading] = useState(() => isDesktopRuntime());
  const [scanning, setScanning] = useState(false);

  const [secretDraftServer, setSecretDraftServer] = useState<DiscoveredLocalMcpServer | null>(null);
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});

  const [addOpen, setAddOpen] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualType, setManualType] = useState<"stdio" | "http">("stdio");
  const [manualCommand, setManualCommand] = useState("");
  const [manualArgs, setManualArgs] = useState("");
  const [manualUrl, setManualUrl] = useState("");

  const [pendingDelete, setPendingDelete] = useState<SavedLocalMcpServer | null>(null);

  const loadAll = useCallback(async (isRefresh = false) => {
    const bridge = getDesktopBridge();
    if (!bridge?.mcp) {
      setLoading(false);
      return;
    }
    if (isRefresh) setScanning(true);
    else setLoading(true);
    try {
      const [foundList, savedList] = await Promise.all([
        bridge.mcp.discoverLocal(),
        bridge.mcp.listSaved(),
      ]);
      setDiscovered(foundList);
      setSaved(savedList);
    } catch (err) {
      toast.show({
        title: "로컬 MCP 탐색 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    } finally {
      setLoading(false);
      setScanning(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    const bridge = getDesktopBridge();
    if (!bridge?.mcp) return;
    let cancelled = false;
    void Promise.all([bridge.mcp.discoverLocal(), bridge.mcp.listSaved()])
      .then(([foundList, savedList]) => {
        if (cancelled) return;
        setDiscovered(foundList);
        setSaved(savedList);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        toast.show({
          title: "로컬 MCP 탐색 실패",
          description: err instanceof Error ? err.message : undefined,
          color: "danger",
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [toast]);

  if (!isDesktopRuntime()) {
    return (
      <SettingsPageFrame
        title="도구 / MCP"
        mobileTitle="도구 / MCP"
        backTo="/account"
        description="Cowork 데스크톱 앱에서만 PC의 로컬 MCP 설정을 탐색하고 가져올 수 있어요."
      >
        <Callout color="info">
          <p>
            브라우저에서는 로컬 에이전트 설정 파일을 읽을 수 없어요. Cowork 데스크톱 앱을 사용해
            주세요.
          </p>
        </Callout>
      </SettingsPageFrame>
    );
  }

  const commitImport = async (
    server: DiscoveredLocalMcpServer,
    overrides?: Record<string, string>,
  ) => {
    const bridge = getDesktopBridge();
    if (!bridge?.mcp || !server.transport) return;

    const applyOverrides = (items: LocalMcpKeyValue[]): LocalMcpKeyValue[] =>
      items.map((item) => {
        if (!item.requiresInput) return item;
        const entered = overrides?.[item.name]?.trim() ?? "";
        return {
          ...item,
          value: entered,
          requiresInput: entered.length === 0,
        };
      });

    const transport =
      server.transport.type === "stdio"
        ? { ...server.transport, env: applyOverrides(server.transport.env) }
        : { ...server.transport, headers: applyOverrides(server.transport.headers) };

    await bridge.mcp.saveServer({
      name: server.name,
      enabled: true,
      transport,
      sourceAgent: server.sources[0]?.agent ?? null,
    });
    toast.show({ title: `'${server.name}' MCP 서버를 가져왔어요.`, color: "success" });
    setSecretDraftServer(null);
    setSecretValues({});
    await loadAll(true);
  };

  const handleImportClick = (server: DiscoveredLocalMcpServer) => {
    if (!server.transport || server.unsupported) return;
    if (server.valuesToEnter.length > 0) {
      const initial: Record<string, string> = {};
      const entries =
        server.transport.type === "stdio" ? server.transport.env : server.transport.headers;
      for (const item of entries) {
        if (item.requiresInput) initial[item.name] = "";
      }
      setSecretValues(initial);
      setSecretDraftServer(server);
      return;
    }
    void commitImport(server);
  };

  const handleToggleSaved = async (server: SavedLocalMcpServer, enabled: boolean) => {
    const bridge = getDesktopBridge();
    if (!bridge?.mcp) return;
    const updated = await bridge.mcp.saveServer({
      id: server.id,
      name: server.name,
      enabled,
      transport: server.transport,
      sourceAgent: server.sourceAgent,
    });
    setSaved((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
  };

  const handleRemoveSaved = async () => {
    const bridge = getDesktopBridge();
    if (!bridge?.mcp || !pendingDelete) return;
    await bridge.mcp.removeServer(pendingDelete.id);
    setPendingDelete(null);
    await loadAll(true);
    toast.show({ title: "저장된 MCP 서버를 삭제했어요.", color: "neutral" });
  };

  const handleManualAdd = async () => {
    const bridge = getDesktopBridge();
    if (!bridge?.mcp || !manualName.trim()) return;
    try {
      const transport =
        manualType === "stdio"
          ? {
              type: "stdio" as const,
              command: manualCommand.trim(),
              args: manualArgs
                .split(/\s+/)
                .map((s) => s.trim())
                .filter(Boolean),
              env: [],
            }
          : {
              type: "http" as const,
              url: manualUrl.trim(),
              headers: [],
            };
      await bridge.mcp.saveServer({
        name: manualName.trim(),
        enabled: true,
        transport,
        sourceAgent: null,
      });
      setAddOpen(false);
      setManualName("");
      setManualCommand("");
      setManualArgs("");
      setManualUrl("");
      toast.show({ title: "MCP 서버를 추가했어요.", color: "success" });
      await loadAll(true);
    } catch (err) {
      toast.show({
        title: "추가 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    }
  };

  return (
    <SettingsPageFrame
      title="도구 / MCP"
      mobileTitle="도구 / MCP"
      backTo="/account"
      description="Claude · Codex · Antigravity 설정 파일에서 MCP 서버를 읽기 전용으로 스캔해 가져와요."
      headerAction={
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            className="cowork-btn-secondary h-9 px-3 inline-flex items-center gap-1.5"
            disabled={scanning}
            onClick={() => void loadAll(true)}
          >
            <Icon name="refresh" size={14} className={scanning ? "animate-spin" : undefined} />
            <span>다시 스캔</span>
          </button>
          <button
            type="button"
            className="h-9 px-3.5 rounded-[8px] bg-brand hover:opacity-90 text-brand-on-loud text-[13px] font-medium inline-flex items-center gap-1.5"
            onClick={() => setAddOpen(true)}
          >
            <Icon name="plus" size={14} />
            <span>직접 추가</span>
          </button>
        </div>
      }
    >
      <Callout color="info" size="s">
        <p>
          원본 에이전트 설정 파일은 절대 수정하지 않아요. <code className="font-mono">${"{NAME}"}</code>
          같은 환경 변수 참조만 복사되며, 평문 API 키·토큰은 비워 둔 채 재입력을 요청해요.
        </p>
      </Callout>

      {/* 1. 이 기기에 저장된 MCP 서버 */}
      <section className="flex flex-col gap-3">
        <h2 className="text-[12px] font-semibold tracking-[0.02em] text-quiet m-0">
          이 기기에 저장된 MCP 서버 ({saved.length})
        </h2>
        {loading ? (
          <div className="py-4 flex items-center gap-2 text-[13px] text-quiet">
            <Spinner size="s" label="불러오는 중" />
            <span>불러오는 중...</span>
          </div>
        ) : saved.length === 0 ? (
          <p className="text-[13px] text-quiet py-2 m-0">
            아직 추가된 로컬 MCP 서버가 없어요. 아래에서 찾은 서버를 가져오거나 직접 추가해 보세요.
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-surface rounded-[12px] border border-surface bg-surface">
            {saved.map((srv) => (
              <div key={srv.id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13.5px] font-medium text-normal truncate">
                      {srv.name}
                    </span>
                    <span className="inline-flex items-center h-5 px-1.5 rounded-[5px] bg-surface-lowered text-[11px] font-mono text-quiet">
                      {srv.transport.type}
                    </span>
                    {srv.sourceAgent ? (
                      <span className="inline-flex items-center h-5 px-1.5 rounded-[5px] bg-surface-lowered text-[11px] text-quiet">
                        {srv.sourceAgent}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[12px] font-mono text-quiet truncate">
                    {srv.transport.type === "stdio"
                      ? `${srv.transport.command} ${srv.transport.args.join(" ")}`.trim()
                      : srv.transport.url}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <CoworkToggle
                    checked={srv.enabled}
                    ariaLabel={`${srv.name} 활성화`}
                    onChange={(next) => void handleToggleSaved(srv, next)}
                  />
                  <button
                    type="button"
                    className="text-[12px] text-quiet hover:text-danger"
                    onClick={() => setPendingDelete(srv)}
                  >
                    삭제
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. 에이전트에서 찾은 서버 */}
      <section className="border-t border-surface pt-6 flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[12px] font-semibold tracking-[0.02em] text-quiet m-0">
            에이전트에서 찾은 서버 ({discovered.length})
          </h2>
          <p className="text-[12px] text-quiet m-0">
            `.claude.json`, Codex `config.toml`, Antigravity `mcp_config.json`에서 탐지한 항목이에요.
          </p>
        </div>

        {loading ? null : discovered.length === 0 ? (
          <p className="text-[13px] text-quiet py-2 m-0">
            PC의 에이전트 설정에서 MCP 서버를 찾지 못했어요.
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-surface rounded-[12px] border border-surface bg-surface">
            {discovered.map((srv) => (
              <div key={srv.discoveryKey} className="px-4 py-3 flex items-start justify-between gap-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[13.5px] font-medium text-normal truncate">
                      {srv.name}
                    </span>
                    {srv.sources.map((src, idx) => (
                      <span
                        key={`${src.agent}-${idx}`}
                        className="inline-flex items-center h-5 px-1.5 rounded-[5px] bg-surface-lowered text-[11px] font-medium text-quiet"
                        title={src.projectPath ? `${src.filePath} (${src.projectPath})` : src.filePath}
                      >
                        {src.agent}
                      </span>
                    ))}
                    {srv.unsupported ? (
                      <span className="inline-flex items-center h-5 px-1.5 rounded-[5px] bg-warning-quiet text-[11px] font-medium text-warning-on-quiet">
                        SSE 미지원
                      </span>
                    ) : null}
                    {srv.valuesToEnter.length > 0 ? (
                      <span className="inline-flex items-center gap-1 h-5 px-1.5 rounded-[5px] bg-danger-quiet text-[11px] font-medium text-danger">
                        <Icon name="lock" size={10} />
                        <span>재입력 필요</span>
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[12px] font-mono text-quiet truncate">
                    {srv.transport
                      ? srv.transport.type === "stdio"
                        ? `${srv.transport.command} ${srv.transport.args.join(" ")}`.trim()
                        : srv.transport.url
                      : "지원하지 않는 전송 형식(SSE)"}
                  </span>
                  {srv.valuesToEnter.length > 0 ? (
                    <span className="text-[11.5px] text-danger">
                      평문 시크릿 제거됨: {srv.valuesToEnter.join(", ")}
                    </span>
                  ) : null}
                </div>

                <div className="shrink-0 pt-0.5">
                  {srv.alreadySaved ? (
                    <span className="inline-flex items-center gap-1 h-8 px-3 rounded-[7px] bg-success-quiet text-[12px] font-medium text-success-on-quiet">
                      <Icon name="check" size={13} />
                      <span>추가됨</span>
                    </span>
                  ) : srv.unsupported ? (
                    <span className="text-[12px] text-quiet">가져오기 불가</span>
                  ) : (
                    <button
                      type="button"
                      className="cowork-btn-secondary h-8 px-3"
                      onClick={() => handleImportClick(srv)}
                    >
                      추가
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 시크릿 재입력 모달 */}
      <ResponsiveFormDialog
        id="cowork-mcp-secret-dialog"
        open={secretDraftServer !== null}
        label="MCP 시크릿 값 재입력"
        size="s"
        onClose={() => setSecretDraftServer(null)}
      >
        {secretDraftServer ? (
          <div className="flex flex-col gap-3.5 p-5 md:p-0">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-normal m-0">
                  {secretDraftServer.name} 시크릿 재입력
                </h2>
                <p className="text-[12px] text-quiet mt-1 mb-0">
                  평문 값은 복사하지 않았어요. <code className="font-mono">${"{ENV_NAME}"}</code> 참조
                  또는 새 값을 입력해 주세요.
                </p>
              </div>
              <button
                type="button"
                className="w-7 h-7 rounded-[6px] bg-surface-lowered hover:bg-surface-hover active:bg-surface-active hover:text-normal text-quiet inline-flex items-center justify-center transition-colors cursor-pointer"
                aria-label="닫기"
                onClick={() => setSecretDraftServer(null)}
              >
                <Icon name="close" size={14} />
              </button>
            </div>

            {Object.keys(secretValues).map((keyName) => (
              <label key={keyName} className="flex flex-col gap-1.5">
                <span className="text-[12.5px] font-mono font-medium text-normal">{keyName}</span>
                <TextField
                  type="password"
                  value={secretValues[keyName] ?? ""}
                  onChange={(e) =>
                    setSecretValues((prev) => ({ ...prev, [keyName]: e.target.value }))
                  }
                  placeholder="${ENV_NAME} 또는 값 입력"
                  className="font-mono"
                />
              </label>
            ))}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-surface">
              <button
                type="button"
                className="cowork-btn-secondary h-9 px-3.5"
                onClick={() => setSecretDraftServer(null)}
              >
                취소
              </button>
              <button
                type="button"
                className="h-9 px-4 rounded-[8px] bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[13px] font-medium transition-opacity cursor-pointer"
                onClick={() => void commitImport(secretDraftServer, secretValues)}
              >
                저장 및 추가
              </button>
            </div>
          </div>
        ) : null}
      </ResponsiveFormDialog>

      {/* 직접 추가 모달 */}
      <ResponsiveFormDialog
        id="cowork-mcp-add-dialog"
        open={addOpen}
        label="MCP 서버 직접 추가"
        size="s"
        onClose={() => setAddOpen(false)}
      >
        <div className="flex flex-col gap-3.5 p-5 md:p-0">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-normal m-0">MCP 서버 추가</h2>
            <button
              type="button"
              className="w-7 h-7 rounded-[6px] bg-surface-lowered hover:bg-surface-hover active:bg-surface-active hover:text-normal text-quiet inline-flex items-center justify-center transition-colors cursor-pointer"
              aria-label="닫기"
              onClick={() => setAddOpen(false)}
            >
              <Icon name="close" size={14} />
            </button>
          </div>

          <SegmentedControl
            label="MCP 연결 방식"
            size={segmentSize}
            fit="content"
            value={manualType}
            onValueChange={(next) => setManualType(next as "stdio" | "http")}
            options={[
              { value: "stdio", label: "명령 (stdio)" },
              { value: "http", label: "URL (HTTP)" },
            ]}
          />

          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-normal">이름</span>
            <TextField
              type="text"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="예: github"
            />
          </label>

          {manualType === "stdio" ? (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-normal">명령</span>
                <TextField
                  type="text"
                  value={manualCommand}
                  onChange={(e) => setManualCommand(e.target.value)}
                  placeholder="예: npx"
                  className="font-mono"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-normal">인수</span>
                <TextField
                  type="text"
                  value={manualArgs}
                  onChange={(e) => setManualArgs(e.target.value)}
                  placeholder="예: -y @modelcontextprotocol/server-github"
                  className="font-mono"
                />
              </label>
            </>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">서버 URL</span>
              <TextField
                type="url"
                value={manualUrl}
                onChange={(e) => setManualUrl(e.target.value)}
                placeholder="https://example.com/mcp"
                className="font-mono"
              />
            </label>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-surface">
            <button
              type="button"
              className="cowork-btn-secondary h-9 px-3.5"
              onClick={() => setAddOpen(false)}
            >
              취소
            </button>
            <button
              type="button"
              className="h-9 px-4 rounded-[8px] bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[13px] font-medium transition-opacity cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              disabled={
                !manualName.trim() ||
                (manualType === "stdio" ? !manualCommand.trim() : !manualUrl.trim())
              }
              onClick={() => void handleManualAdd()}
            >
              추가
            </button>
          </div>
        </div>
      </ResponsiveFormDialog>

      <ConfirmAlertDialog
        id="remove-local-mcp-dialog"
        open={pendingDelete !== null}
        title="저장된 MCP 서버를 삭제할까요?"
        description={
          pendingDelete ? `'${pendingDelete.name}' 항목이 이 기기 설정에서 제거돼요.` : null
        }
        confirmLabel="삭제"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void handleRemoveSaved()}
      />
    </SettingsPageFrame>
  );
}

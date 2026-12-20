import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Field,
  ModalDialog,
  Spinner,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { BotEditorWorkbench } from "@/features/assistant/bot-editor-workbench";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import {
  BOT_AVATAR_COLORS,
  BOT_AVATAR_SHAPES,
  BotAvatar,
} from "@/shared/ui/bot-avatar";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";

export const Route = createFileRoute("/_app/admin/bots")({
  validateSearch: (search: Record<string, unknown>): { botId?: string } =>
    typeof search.botId === "string" ? { botId: search.botId } : {},
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.assistantBots,
      queryFn: () => denApi.assistant.listBots(),
    }),
  component: AdminOrgBotsPage,
});

function AdminOrgBotsPage() {
  const { botId: searchBotId } = Route.useSearch();
  const queryClient = useQueryClient();
  const toast = useToast();
  const createDialogRef = useRef<HTMLDialogElement>(null);

  const [selectedBotId, setSelectedBotId] = useState<string | null>(searchBotId ?? null);
  const [createName, setCreateName] = useState("");
  const [createDesc, setCreateDesc] = useState("");
  const [createShape, setCreateShape] = useState("shield");
  const [createColor, setCreateColor] = useState("cobalt");
  const [createInstructions, setCreateInstructions] = useState("");

  const botsQuery = useQuery({
    queryKey: denQueryKeys.assistantBots,
    queryFn: () => denApi.assistant.listBots(),
  });

  const orgBots = useMemo(
    () => (botsQuery.data ?? []).filter((b) => b.scope === "org"),
    [botsQuery.data],
  );

  const activeBot = useMemo(() => {
    if (orgBots.length === 0) return null;
    if (selectedBotId) {
      const found = orgBots.find((b) => b.id === selectedBotId);
      if (found) return found;
    }
    return orgBots[0] ?? null;
  }, [orgBots, selectedBotId]);

  const createOrgBotMutation = useMutation({
    mutationFn: () =>
      denApi.assistant.createBot({
        scope: "org",
        name: createName.trim(),
        description: createDesc.trim(),
        avatarShape: createShape,
        avatarColor: createColor,
        systemInstructions: createInstructions.trim(),
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBots });
      setSelectedBotId(created.id);
      setCreateName("");
      setCreateDesc("");
      setCreateInstructions("");
      createDialogRef.current?.close();
      toast.show({
        title: `조직 봇 '${created.name}'를 생성했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "조직 봇 생성 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/governance" },
        { label: "조직 봇 관리" },
      ]}
      maxWidth={1320}
      description="전 직원이 함께 사용하는 조직 공용 봇(온보딩·보안 검토·릴리스 브리핑 등)과 피드 보고 루틴을 관리합니다."
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          className="den-header-mobile-circle"
          aria-label="조직 봇 만들기"
          title="조직 봇 만들기"
          start={<Icon name="plus" size={18} />}
          onClick={() => createDialogRef.current?.showModal()}
        >
          <span className="den-desktop-only">조직 봇 만들기</span>
        </Button>
      }
    >
      {botsQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "64px 0" }}>
          <Spinner label="조직 봇 목록 불러오는 중" />
        </div>
      ) : !activeBot ? (
        <DenEmptyState
          kind="empty"
          title="등록된 조직 공용 봇이 없습니다"
          description="온보딩 도우미, 보안 정책 검토 봇, 주간 브리핑 봇 같은 전사 공용 봇을 만들어 팀원들에게 제공해 보세요."
          actions={
            <Button
              color="brand"
              variant="accent"
              size="s"
              start={<Icon name="plus" size={14} />}
              onClick={() => createDialogRef.current?.showModal()}
            >
              첫 조직 봇 만들기
            </Button>
          }
        />
      ) : (
        <div className="den-studio-layout">
          <aside className="den-studio-roster" aria-label="조직 봇 목록">
            <div className="den-studio-roster-group">
              <div className="den-studio-roster-head">
                <span>조직 봇 ({orgBots.length})</span>
                <button
                  type="button"
                  className="den-studio-roster-add"
                  aria-label="새 조직 봇 만들기"
                  onClick={() => createDialogRef.current?.showModal()}
                >
                  <Icon name="plus" size={14} />
                </button>
              </div>
              {orgBots.map((bot) => (
                <button
                  key={bot.id}
                  type="button"
                  className="den-studio-bot-item"
                  data-active={bot.id === activeBot.id ? "" : undefined}
                  onClick={() => setSelectedBotId(bot.id)}
                >
                  <BotAvatar
                    shape={bot.avatarShape}
                    color={bot.avatarColor}
                    avatarUrl={bot.avatarUrl}
                    size="s"
                  />
                  <div className="den-studio-bot-meta">
                    <span className="den-studio-bot-name">{bot.name}</span>
                    <span className="den-studio-bot-sub">
                      {bot.description || `도구 ${bot.equipments.length} · 루틴 ${bot.routines.length}`}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </aside>

          <BotEditorWorkbench bot={activeBot} onDeleted={() => setSelectedBotId(null)} />
        </div>
      )}

      <ModalDialog
        id="create-org-bot-dialog"
        ref={createDialogRef}
        size="l"
        label="새 조직 공용 봇 만들기"
      >
        <form
          className="den-dialog-content"
          onSubmit={(e) => {
            e.preventDefault();
            createOrgBotMutation.mutate();
          }}
        >
          <div className="den-row-between">
            <h2 className="den-dialog-title">새 조직 공용 봇 만들기</h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => createDialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

          <div className="den-studio-create-preview">
            <BotAvatar shape={createShape} color={createColor} size="l" mood="happy" />
            <div className="den-stack-xs" style={{ flex: 1, minWidth: 0 }}>
              <div className="den-studio-color-grid">
                {BOT_AVATAR_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="den-studio-color-swatch"
                    data-active={createColor === c.id ? "" : undefined}
                    aria-label={c.label}
                    onClick={() => setCreateColor(c.id)}
                  >
                    <span style={{ backgroundColor: c.fill }} />
                  </button>
                ))}
              </div>
              <div className="den-studio-shape-mini-row">
                {BOT_AVATAR_SHAPES.slice(0, 10).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="den-studio-shape-mini"
                    data-active={createShape === s.id ? "" : undefined}
                    title={s.label}
                    onClick={() => setCreateShape(s.id)}
                  >
                    <BotAvatar shape={s.id} color={createColor} size="xs" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <TextField
            variant="plain"
            size="l"
            className="den-linear-title-field"
            aria-label="조직 봇 이름"
            placeholder="예: 온보딩 안내 봇, 보안 검토 봇"
            value={createName}
            onChange={(e) => setCreateName(e.target.value)}
            required
          />

          <TextField
            variant="filled"
            size="m"
            aria-label="한 줄 소개"
            placeholder="이 조직 봇이 팀원들을 어떻게 돕는지 한 줄로 소개해 주세요"
            value={createDesc}
            onChange={(e) => setCreateDesc(e.target.value)}
          />

          <Field label="응답 지침 (선택)">
            <Textarea
              variant="filled"
              rows={4}
              placeholder="조직 봇의 역할, 참고할 지식 범위, 답변 형식을 적어 두세요."
              value={createInstructions}
              onChange={(e) => setCreateInstructions(e.target.value)}
            />
          </Field>

          <div className="den-linear-footer">
            <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
              생성 후 모든 팀원이 AI 비서 화면에서 이 조직 봇을 선택해 대화할 수 있습니다.
            </span>
            <div className="den-row">
              <Button
                type="button"
                variant="plain"
                size="s"
                onClick={() => createDialogRef.current?.close()}
              >
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={createOrgBotMutation.isPending}
              >
                조직 봇 생성
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </Page>
  );
}

import { useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Spinner,
  Tabs,
  TabsList,
  TabsTab,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { AdminLlmPanel, type AdminLlmPanelHandle } from "@/features/admin/admin-llm-panel";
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
import { FormStepFooter, FormStepper } from "@/shared/ui/form-stepper";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";

const BOT_WIZARD_STEPS = [
  { id: "identity", label: "캐릭터 · 이름" },
  { id: "role", label: "역할 · 지침" },
] as const;

const BOT_ROLE_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  instructions: string;
}> = [
  { id: "custom", label: "직접 작성", instructions: "" },
  {
    id: "onboarding",
    label: "신규 입사자 온보딩 안내",
    instructions:
      "회사 온톨로지와 사내 가이드를 참고해 신규 팀원의 질문에 친절하고 구조화된 체크리스트로 답합니다. 모르는 내용은 추측하지 말고 담당자를 안내합니다.",
  },
  {
    id: "security",
    label: "보안 · 정책 검토 도우미",
    instructions:
      "사내 보안 정책과 시크릿 관리 규칙을 기준으로 코드·문서·요청의 위반 가능성을 먼저 짚고 안전한 대안을 3줄 이내로 제안합니다.",
  },
  {
    id: "briefing",
    label: "주간 브리핑 · 요약 봇",
    instructions:
      "핵심 변경 사항을 '완료 / 진행 중 / 의사결정 필요' 3단락으로 간결하게 정리하고 관련 회사 지식 ID를 함께 표기합니다.",
  },
];

export const Route = createFileRoute("/_app/admin/bots")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: "bots" | "llm"; botId?: string } => ({
    tab: search.tab === "bots" || search.tab === "llm" ? search.tab : undefined,
    botId: typeof search.botId === "string" ? search.botId : undefined,
  }),
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.assistantBots,
        queryFn: () => denApi.assistant.listBots(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.llmProviders,
        queryFn: () => denApi.llmProviders.list(),
      }),
    ]),
  component: AdminOrgBotsPage,
});

function AdminOrgBotsPage() {
  const { tab: searchTab, botId: searchBotId } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const createDialogRef = useRef<HTMLDialogElement>(null);
  const llmPanelRef = useRef<AdminLlmPanelHandle | null>(null);

  const activeTab: "bots" | "llm" = searchTab ?? "bots";
  const setActiveTab = (next: "bots" | "llm") => {
    void navigate({
      to: "/admin/bots",
      search: next === "bots" ? (searchBotId ? { botId: searchBotId } : {}) : { tab: "llm" },
      replace: true,
    });
  };

  const [selectedBotId, setSelectedBotId] = useState<string | null>(searchBotId ?? null);
  const [createStep, setCreateStep] = useState(0);
  const [rolePreset, setRolePreset] = useState("custom");
  const [createName, setCreateName] = useState("");
  const [createDesc, setCreateDesc] = useState("");
  const [createShape, setCreateShape] = useState("shield");
  const [createColor, setCreateColor] = useState("cobalt");
  const [createInstructions, setCreateInstructions] = useState("");

  const openCreateDialog = () => {
    setCreateStep(0);
    setRolePreset("custom");
    createDialogRef.current?.showModal();
  };

  const botsQuery = useQuery({
    queryKey: denQueryKeys.assistantBots,
    queryFn: () => denApi.assistant.listBots(),
  });

  const providersQuery = useQuery({
    queryKey: denQueryKeys.llmProviders,
    queryFn: () => denApi.llmProviders.list(),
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
        { label: "운영 · 관리", to: "/admin/git" },
        { label: "AI · 봇" },
      ]}
      maxWidth={1320}
      description="전 직원이 함께 사용하는 조직 공용 봇과 AI 모델(LLM 프로바이더) API 키를 한곳에서 관리합니다."
      views={
        <Tabs
          label="AI 및 봇 관리 보기"
          variant="plain"
          size="m"
          value={activeTab}
          onValueChange={(next) => setActiveTab(next as "bots" | "llm")}
        >
          <TabsList>
            <TabsTab value="bots">조직 봇 ({orgBots.length})</TabsTab>
            <TabsTab value="llm">AI 모델 ({providersQuery.data?.length ?? 0})</TabsTab>
          </TabsList>
        </Tabs>
      }
      create={
        activeTab === "llm" ? (
          <Button
            color="brand"
            variant="accent"
            size="s"
            className="den-header-mobile-circle"
            aria-label="AI 서비스 추가"
            title="AI 서비스 추가"
            start={<Icon name="plus" size={18} />}
            onClick={() => llmPanelRef.current?.openCreate()}
          >
            <span className="den-desktop-only">AI 서비스 추가</span>
          </Button>
        ) : (
          <Button
            color="brand"
            variant="accent"
            size="s"
            className="den-header-mobile-circle"
            aria-label="조직 봇 만들기"
            title="조직 봇 만들기"
            start={<Icon name="plus" size={18} />}
            onClick={openCreateDialog}
          >
            <span className="den-desktop-only">조직 봇 만들기</span>
          </Button>
        )
      }
    >
      {activeTab === "llm" ? (
        <AdminLlmPanel actionRef={llmPanelRef} />
      ) : botsQuery.isLoading ? (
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
            if (createStep < BOT_WIZARD_STEPS.length - 1) {
              if (createName.trim()) setCreateStep(1);
              return;
            }
            createOrgBotMutation.mutate();
          }}
        >
          <div className="den-row-between">
            <div className="den-row" style={{ gap: "8px" }}>
              <h2 className="den-dialog-title">새 조직 공용 봇 만들기</h2>
              <Badge color="neutral" variant="filled" size="xs">
                {createStep + 1} / {BOT_WIZARD_STEPS.length}
              </Badge>
            </div>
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

          <FormStepper
            steps={BOT_WIZARD_STEPS}
            current={createStep}
            onStepChange={setCreateStep}
          />

          {createStep === 0 ? (
            <FieldGroup>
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

              <Field label="조직 봇 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 온보딩 안내 봇, 보안 검토 봇"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  required
                />
              </Field>

              <Field label="한 줄 소개">
                <TextField
                  variant="filled"
                  placeholder="이 조직 봇이 팀원들을 어떻게 돕는지 한 줄로 소개해 주세요"
                  value={createDesc}
                  onChange={(e) => setCreateDesc(e.target.value)}
                />
              </Field>
            </FieldGroup>
          ) : null}

          {createStep === 1 ? (
            <FieldGroup>
              <Field
                label="역할 템플릿 (선택)"
                description="자주 쓰는 사내 봇 지침을 바로 불러온 뒤 자유롭게 다듬을 수 있습니다."
              >
                <Select
                  variant="filled"
                  aria-label="봇 역할 템플릿"
                  value={rolePreset}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setRolePreset(nextId);
                    const found = BOT_ROLE_PRESETS.find((p) => p.id === nextId);
                    if (found && found.instructions) {
                      setCreateInstructions(found.instructions);
                    }
                  }}
                >
                  {BOT_ROLE_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="응답 지침 (선택)">
                <Textarea
                  variant="filled"
                  rows={5}
                  placeholder="조직 봇의 역할, 참고할 지식 범위, 답변 형식을 적어 두세요."
                  value={createInstructions}
                  onChange={(e) => setCreateInstructions(e.target.value)}
                />
              </Field>
            </FieldGroup>
          ) : null}

          <FormStepFooter
            step={createStep}
            totalSteps={BOT_WIZARD_STEPS.length}
            canProceed={Boolean(createName.trim())}
            submitting={createOrgBotMutation.isPending}
            submitLabel="조직 봇 생성"
            hint={
              createStep === 1
                ? "생성 후 모든 팀원이 메시지 화면에서 이 조직 봇과 바로 대화할 수 있습니다."
                : undefined
            }
            onCancel={() => createDialogRef.current?.close()}
            onBack={() => setCreateStep(0)}
            onNext={() => setCreateStep(1)}
          />
        </form>
      </ModalDialog>
    </Page>
  );
}

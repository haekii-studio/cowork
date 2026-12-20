import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  ProgressBar,
  Select,
  Switch,
  Table,
  Tabs,
  TabsList,
  TabsTab,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AssistantMemoryCategory,
  AssistantProfileView,
  BotRoutineConfig,
} from "@/shared/api/types";
import {
  BOT_AVATAR_COLORS,
  BOT_AVATAR_SHAPES,
  BotAvatar,
  type BotAvatarMood,
} from "@/shared/ui/bot-avatar";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { Icon } from "@/shared/ui/icon";
import { CATALOG_TYPE_LABELS } from "@/shared/ui/status-badge";

const MEMORY_CATEGORY_LABELS: Record<AssistantMemoryCategory, string> = {
  preference: "선호",
  fact: "사실",
  workflow: "업무 방식",
  project: "프로젝트",
};

const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });
}

function formatUsd(amount: number): string {
  if (amount <= 0) return "$0.00";
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

function formatTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(2)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}K`;
  return String(count);
}

export interface BotEditorWorkbenchProps {
  bot: AssistantProfileView;
  onDeleted?: () => void;
}

/**
 * 개인 봇 설정(/account/bot)과 조직 봇 관리(/admin/bots)가 공유하는 봇 스튜디오 편집기.
 * 외형 꾸미기 · 지침/루틴 · 도구/스킬 · 메모리/용량/API 비용 통계를 제공합니다.
 */
export function BotEditorWorkbench({ bot, onDeleted }: BotEditorWorkbenchProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const avatarFileInputRef = useRef<HTMLInputElement>(null);

  const [studioTab, setStudioTab] = useState("appearance");
  const [previewMood, setPreviewMood] = useState<BotAvatarMood>("idle");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const [draftForBotId, setDraftForBotId] = useState<string>(bot.id);
  const [nameDraft, setNameDraft] = useState(bot.name);
  const [descDraft, setDescDraft] = useState(bot.description);
  const [shapeDraft, setShapeDraft] = useState(bot.avatarShape);
  const [colorDraft, setColorDraft] = useState(bot.avatarColor);
  const [avatarUrlDraft, setAvatarUrlDraft] = useState<string | null>(bot.avatarUrl);
  const [instructionsDraft, setInstructionsDraft] = useState(bot.systemInstructions);
  const [providerDraft, setProviderDraft] = useState(bot.preferredProviderId ?? "");
  const [modelDraft, setModelDraft] = useState(bot.preferredModel ?? "");
  const [routinesDraft, setRoutinesDraft] = useState<BotRoutineConfig[]>(bot.routines);
  const [dirty, setDirty] = useState(false);

  const [addingRoutine, setAddingRoutine] = useState(false);
  const [routineTitle, setRoutineTitle] = useState("");
  const [routineSchedule, setRoutineSchedule] = useState("매일 오전 9시");
  const [routinePrompt, setRoutinePrompt] = useState("");
  const [routinePostToFeed, setRoutinePostToFeed] = useState(true);
  const [lastRoutineOutput, setLastRoutineOutput] = useState<{
    title: string;
    output: string;
    feedPostId: string | null;
  } | null>(null);

  const [selectedCatalogKey, setSelectedCatalogKey] = useState("");
  const [memCategory, setMemCategory] = useState<AssistantMemoryCategory>("preference");
  const [memImportance, setMemImportance] = useState("3");
  const [memContent, setMemContent] = useState("");

  if (draftForBotId !== bot.id) {
    setDraftForBotId(bot.id);
    setNameDraft(bot.name);
    setDescDraft(bot.description);
    setShapeDraft(bot.avatarShape);
    setColorDraft(bot.avatarColor);
    setAvatarUrlDraft(bot.avatarUrl);
    setInstructionsDraft(bot.systemInstructions);
    setProviderDraft(bot.preferredProviderId ?? "");
    setModelDraft(bot.preferredModel ?? "");
    setRoutinesDraft(bot.routines);
    setDirty(false);
    setLastRoutineOutput(null);
  }

  const memoriesQuery = useQuery({
    queryKey: denQueryKeys.assistantBotMemories(bot.id),
    queryFn: () => denApi.assistant.listBotMemories(bot.id),
  });

  const statsQuery = useQuery({
    queryKey: denQueryKeys.assistantBotStats(bot.id),
    queryFn: () => denApi.assistant.getBotStats(bot.id),
  });

  const skillsQuery = useQuery({
    queryKey: denQueryKeys.catalogList({
      itemType: "skill",
      compatibleWith: "assistant",
      size: 50,
    }),
    queryFn: () =>
      denApi.catalog.list({ itemType: "skill", compatibleWith: "assistant", size: 50 }),
  });

  const mcpsQuery = useQuery({
    queryKey: denQueryKeys.catalogList({ itemType: "mcp", status: "verified", size: 50 }),
    queryFn: () => denApi.catalog.list({ itemType: "mcp", status: "verified", size: 50 }),
  });

  const saveBotMutation = useMutation({
    mutationFn: () =>
      denApi.assistant.updateBot(bot.id, {
        name: nameDraft.trim(),
        description: descDraft.trim(),
        avatarShape: shapeDraft,
        avatarColor: colorDraft,
        avatarUrl: avatarUrlDraft,
        routines: routinesDraft,
        systemInstructions: instructionsDraft.trim(),
        preferredProviderId: providerDraft || null,
        preferredModel: modelDraft.trim() || null,
      }),
    onSuccess: (updated) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile }),
      ]);
      setRoutinesDraft(updated.routines);
      setDirty(false);
      toast.show({ title: `'${updated.name}' 설정을 저장했습니다.`, color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "저장 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const deleteBotMutation = useMutation({
    mutationFn: () => denApi.assistant.deleteBot(bot.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBots });
      setDeleteConfirmOpen(false);
      toast.show({ title: "조직 봇을 삭제했습니다.", color: "neutral" });
      onDeleted?.();
    },
    onError: (err) => {
      toast.show({
        title: "삭제 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const uploadAvatarMutation = useMutation({
    mutationFn: (payload: {
      mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
      dataBase64: string;
    }) => denApi.feed.uploadMedia(payload),
    onSuccess: (res) => {
      setAvatarUrlDraft(res.url);
      setDirty(true);
      toast.show({
        title: "커스텀 아바타 이미지를 적용했습니다. 변경 저장을 눌러 반영하세요.",
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "이미지 업로드 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const equipMutation = useMutation({
    mutationFn: (payload: { itemType: "skill" | "mcp"; slug: string }) =>
      denApi.assistant.equipBot(bot.id, payload),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile }),
      ]);
      setSelectedCatalogKey("");
      toast.show({ title: "봇에 도구를 장착했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "장착 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const unequipMutation = useMutation({
    mutationFn: (canonicalKey: string) => denApi.assistant.unequipBot(bot.id, canonicalKey),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile }),
      ]);
      toast.show({ title: "도구 장착을 해제했습니다.", color: "neutral" });
    },
  });

  const addMemoryMutation = useMutation({
    mutationFn: () =>
      denApi.assistant.createBotMemory(bot.id, {
        category: memCategory,
        content: memContent.trim(),
        importance: Number(memImportance) || 3,
      }),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBotMemories(bot.id) }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBotStats(bot.id) }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile }),
      ]);
      setMemContent("");
      toast.show({ title: "기억을 추가했습니다.", color: "success" });
    },
  });

  const deleteMemoryMutation = useMutation({
    mutationFn: (memoryId: string) => denApi.assistant.deleteMemory(memoryId),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBotMemories(bot.id) }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBotStats(bot.id) }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBots }),
      ]);
      toast.show({ title: "기억을 삭제했습니다.", color: "neutral" });
    },
  });

  const runRoutineMutation = useMutation({
    mutationFn: ({ routineId, title }: { routineId: string; title: string }) =>
      denApi.assistant.runBotRoutine(bot.id, routineId).then((res) => ({ ...res, title })),
    onSuccess: (res) => {
      setLastRoutineOutput({
        title: res.title,
        output: res.output,
        feedPostId: res.feedPostId,
      });
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.feedRoot }),
      ]);
      toast.show({
        title: res.feedPostId
          ? "루틴 실행 완료 · 팀 피드에 보고서를 게시했습니다."
          : "루틴을 실행했습니다.",
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "루틴 실행 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const handleAvatarFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!ALLOWED_IMAGE_MIMES.has(file.type) || file.size > MAX_UPLOAD_BYTES) {
      toast.show({
        title: "이미지를 확인해 주세요",
        description: "4MB 이하의 PNG, JPEG, WebP, GIF 파일만 업로드할 수 있습니다.",
        color: "warning",
      });
      return;
    }
    const dataBase64 = await readFileAsDataUrl(file);
    uploadAvatarMutation.mutate({
      mimeType: file.type as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
      dataBase64,
    });
  };

  const handleAddRoutine = (e: FormEvent) => {
    e.preventDefault();
    if (!routineTitle.trim() || !routinePrompt.trim()) return;
    const next: BotRoutineConfig = {
      id: `rt-${Date.now().toString(36)}`,
      title: routineTitle.trim(),
      prompt: routinePrompt.trim(),
      schedule: routineSchedule.trim() || "수동 실행",
      postToFeed: bot.scope === "org" ? routinePostToFeed : false,
      enabled: true,
      lastRunAt: null,
    };
    setRoutinesDraft((prev) => [...prev, next]);
    setDirty(true);
    setRoutineTitle("");
    setRoutinePrompt("");
    setAddingRoutine(false);
  };

  const equippedKeys = new Set(bot.equipments.map((e) => e.canonicalKey));
  const availableTools = [
    ...(skillsQuery.data?.items ?? []),
    ...(mcpsQuery.data?.items ?? []),
  ].filter((item) => !equippedKeys.has(item.canonicalKey));

  const memories = memoriesQuery.data ?? [];
  const stats = statsQuery.data;
  const maxDailyTokens = useMemo(() => {
    if (!stats || stats.last30Days.length === 0) return 1;
    return Math.max(
      1,
      ...stats.last30Days.map((d) => d.inputTokens + d.outputTokens),
    );
  }, [stats]);

  const canEdit = bot.canEdit;

  return (
    <div className="den-studio-main">
      {/* 상단 라이브 프리뷰 무대 */}
      <section className="den-studio-hero">
        <div className="den-studio-stage">
          <div className="den-studio-stage-canvas">
            <BotAvatar
              shape={shapeDraft}
              color={colorDraft}
              avatarUrl={avatarUrlDraft}
              name={nameDraft}
              size="xl"
              mood={previewMood}
            />
          </div>
          <div className="den-studio-moods" role="group" aria-label="표정 미리보기">
            {(
              [
                { id: "idle", label: "대기" },
                { id: "thinking", label: "생각 중" },
                { id: "happy", label: "기쁨" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                className="den-studio-mood-pill"
                data-active={previewMood === m.id ? "" : undefined}
                onClick={() => setPreviewMood(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="den-studio-identity">
          <div className="den-row-between">
            <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
              <Badge
                color={bot.scope === "org" ? "brand" : "neutral"}
                variant="filled-outlined"
                size="xs"
              >
                {bot.scope === "org" ? "조직 공용 봇" : "내 개인 비서"}
              </Badge>
              {bot.activeLlm.model ? (
                <span className="den-mono den-muted">{bot.activeLlm.model}</span>
              ) : null}
            </div>
            <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
              <Button
                color="brand"
                variant="accent"
                size="s"
                start={<Icon name="sparkles" size={14} />}
                onClick={() =>
                  void navigate({ to: "/assistant", search: { botId: bot.id } })
                }
              >
                이 봇과 대화하기
              </Button>
              {dirty && canEdit ? (
                <Button
                  color="success"
                  variant="accent"
                  size="s"
                  loading={saveBotMutation.isPending}
                  start={<Icon name="check" size={14} />}
                  onClick={() => saveBotMutation.mutate()}
                >
                  변경 저장
                </Button>
              ) : null}
              {bot.canDelete ? (
                <Button
                  variant="plain"
                  color="danger"
                  size="s"
                  aria-label="봇 삭제"
                  onClick={() => setDeleteConfirmOpen(true)}
                >
                  <Icon name="trash" size={15} />
                </Button>
              ) : null}
            </div>
          </div>

          <div className="den-studio-id-fields">
            <TextField
              variant="plain"
              size="l"
              className="den-linear-title-field"
              aria-label="봇 이름"
              placeholder="봇 이름"
              readOnly={!canEdit}
              value={nameDraft}
              onChange={(e) => {
                setNameDraft(e.target.value);
                setDirty(true);
              }}
            />
            <TextField
              variant="filled"
              size="m"
              aria-label="봇 역할 한 줄 소개"
              placeholder="이 봇의 역할이나 성격을 한 줄로 적어 두세요"
              readOnly={!canEdit}
              value={descDraft}
              onChange={(e) => {
                setDescDraft(e.target.value);
                setDirty(true);
              }}
            />
          </div>

          <div className="den-studio-quick-kpis">
            <div className="den-studio-mini-kpi">
              <span className="den-muted">장착 도구</span>
              <strong className="den-tabular">{bot.equipments.length}개</strong>
            </div>
            <div className="den-studio-mini-kpi">
              <span className="den-muted">저장 기억</span>
              <strong className="den-tabular">
                {stats?.memoryCount ?? bot.memoryCount} / {stats?.memoryCapacityMax ?? 50}
              </strong>
            </div>
            <div className="den-studio-mini-kpi">
              <span className="den-muted">누적 토큰</span>
              <strong className="den-tabular">
                {formatTokens((stats?.totalInputTokens ?? 0) + (stats?.totalOutputTokens ?? 0))}
              </strong>
            </div>
            <div className="den-studio-mini-kpi">
              <span className="den-muted">추정 API 비용</span>
              <strong className="den-tabular">
                {formatUsd(stats?.totalEstimatedCostUsd ?? 0)}
              </strong>
            </div>
          </div>
        </div>
      </section>

      {/* 스튜디오 4탭 */}
      <Tabs
        label="봇 설정 탭"
        variant="plain"
        size="m"
        value={studioTab}
        onValueChange={setStudioTab}
      >
        <TabsList>
          <TabsTab value="appearance">외형 꾸미기</TabsTab>
          <TabsTab value="instructions">지침 · 루틴</TabsTab>
          <TabsTab value="tools">도구 · 스킬 ({bot.equipments.length})</TabsTab>
          <TabsTab value="telemetry">메모리 · 용량 · 비용 통계</TabsTab>
        </TabsList>
      </Tabs>

      {/* 탭 1: 외형 꾸미기 */}
      {studioTab === "appearance" ? (
        <div className="den-studio-panel-grid">
          <Card
            variant="outlined"
            size="m"
            header={
              <div className="den-row-between">
                <strong>캐릭터 모양</strong>
                {canEdit ? (
                  <button
                    type="button"
                    className="den-ghost-link"
                    onClick={() => {
                      setShapeDraft(bot.scope === "org" ? "shield" : "cat");
                      setColorDraft(bot.scope === "org" ? "cobalt" : "emerald");
                      setAvatarUrlDraft(null);
                      setDirty(true);
                    }}
                  >
                    기본값으로 초기화
                  </button>
                ) : null}
              </div>
            }
          >
            <div className="den-studio-shape-grid">
              {BOT_AVATAR_SHAPES.map((shape) => {
                const active = !avatarUrlDraft && shapeDraft === shape.id;
                return (
                  <button
                    key={shape.id}
                    type="button"
                    className="den-studio-shape-btn"
                    data-active={active ? "" : undefined}
                    disabled={!canEdit}
                    title={shape.label}
                    onClick={() => {
                      setShapeDraft(shape.id);
                      setAvatarUrlDraft(null);
                      setDirty(true);
                    }}
                  >
                    <BotAvatar shape={shape.id} color={colorDraft} size="m" mood={previewMood} />
                    <span>{shape.label}</span>
                  </button>
                );
              })}
            </div>
          </Card>

          <div className="den-stack-m">
            <Card variant="outlined" size="m" header={<strong>캐릭터 색상</strong>}>
              <div className="den-studio-color-grid">
                {BOT_AVATAR_COLORS.map((c) => {
                  const active = !avatarUrlDraft && colorDraft === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className="den-studio-color-swatch"
                      data-active={active ? "" : undefined}
                      disabled={!canEdit}
                      aria-label={c.label}
                      title={c.label}
                      onClick={() => {
                        setColorDraft(c.id);
                        setAvatarUrlDraft(null);
                        setDirty(true);
                      }}
                    >
                      <span style={{ backgroundColor: c.fill }} />
                    </button>
                  );
                })}
              </div>
            </Card>

            <Card variant="outlined" size="m" header={<strong>커스텀 사진 아바타 (선택)</strong>}>
              <div className="den-stack-s">
                <p className="den-muted" style={{ margin: 0 }}>
                  직접 그린 마스코트나 이미지를 올려 봇 아바타로 사용할 수 있습니다.
                </p>
                <input
                  ref={avatarFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  style={{ display: "none" }}
                  onChange={(e) => void handleAvatarFileChange(e)}
                />
                <div className="den-row">
                  <Button
                    type="button"
                    variant="filled"
                    size="s"
                    disabled={!canEdit || uploadAvatarMutation.isPending}
                    start={<Icon name="upload" size={14} />}
                    onClick={() => avatarFileInputRef.current?.click()}
                  >
                    이미지 업로드
                  </Button>
                  {avatarUrlDraft && canEdit ? (
                    <Button
                      type="button"
                      variant="plain"
                      size="s"
                      onClick={() => {
                        setAvatarUrlDraft(null);
                        setDirty(true);
                      }}
                    >
                      벡터 캐릭터로 돌아가기
                    </Button>
                  ) : null}
                </div>
              </div>
            </Card>

            {dirty && canEdit ? (
              <div className="den-row-end">
                <Button
                  color="brand"
                  variant="accent"
                  size="s"
                  loading={saveBotMutation.isPending}
                  start={<Icon name="check" size={14} />}
                  onClick={() => saveBotMutation.mutate()}
                >
                  외형 변경 저장
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 탭 2: 지침 · 모델 · 루틴 */}
      {studioTab === "instructions" ? (
        <div className="den-stack-m">
          <Card variant="outlined" size="m" header={<strong>시스템 지침 · AI 모델</strong>}>
            <div className="den-stack-m">
              <Field
                label="응답 지침 (Instructions)"
                description="이 봇의 말투, 출력 형식, 주로 맡길 업무 기준을 적어 두세요."
              >
                <Textarea
                  variant="filled"
                  rows={6}
                  readOnly={!canEdit}
                  placeholder="예: 답변은 핵심 요약 3줄과 실행 체크리스트 위주로 간결하게 정리해 주세요."
                  value={instructionsDraft}
                  onChange={(e) => {
                    setInstructionsDraft(e.target.value);
                    setDirty(true);
                  }}
                />
              </Field>

              <div className="den-form-grid-2">
                <Field label="선호 AI 서비스">
                  <Select
                    variant="filled"
                    disabled={!canEdit}
                    value={providerDraft}
                    onChange={(e) => {
                      setProviderDraft(e.target.value);
                      setDirty(true);
                    }}
                  >
                    <option value="">팀 기본 AI 서비스 사용</option>
                    {bot.availableProviders.map((prov) => (
                      <option key={prov.id} value={prov.id}>
                        {prov.name} ({prov.defaultModel})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="특정 모델 ID (선택)">
                  <TextField
                    variant="filled"
                    readOnly={!canEdit}
                    placeholder="비워 두면 서비스 기본 모델 사용"
                    value={modelDraft}
                    onChange={(e) => {
                      setModelDraft(e.target.value);
                      setDirty(true);
                    }}
                  />
                </Field>
              </div>

              {dirty && canEdit ? (
                <div className="den-row-end">
                  <Button
                    color="brand"
                    variant="accent"
                    size="s"
                    loading={saveBotMutation.isPending}
                    onClick={() => saveBotMutation.mutate()}
                  >
                    지침 · 모델 저장
                  </Button>
                </div>
              ) : null}
            </div>
          </Card>

          <Card
            variant="outlined"
            size="m"
            header={
              <div className="den-row-between">
                <strong>루틴 ({routinesDraft.length})</strong>
                {canEdit && !addingRoutine ? (
                  <Button
                    variant="filled"
                    size="xs"
                    start={<Icon name="plus" size={13} />}
                    onClick={() => setAddingRoutine(true)}
                  >
                    루틴 추가
                  </Button>
                ) : null}
              </div>
            }
          >
            <div className="den-stack-m">
              {addingRoutine ? (
                <form className="den-studio-routine-form" onSubmit={handleAddRoutine}>
                  <div className="den-form-grid-2">
                    <Field label="루틴 이름" required>
                      <TextField
                        variant="filled"
                        size="s"
                        placeholder="예: 주간 정책 변경 요약"
                        value={routineTitle}
                        onChange={(e) => setRoutineTitle(e.target.value)}
                        required
                      />
                    </Field>
                    <Field label="실행 주기 메모">
                      <TextField
                        variant="filled"
                        size="s"
                        placeholder="예: 매주 월요일 오전 9시"
                        value={routineSchedule}
                        onChange={(e) => setRoutineSchedule(e.target.value)}
                      />
                    </Field>
                  </div>
                  <Field label="실행 프롬프트" required>
                    <Textarea
                      variant="filled"
                      rows={3}
                      size="s"
                      placeholder="회사 지식과 마켓스토어 변경 사항을 조사해 핵심 5줄로 요약해 줘."
                      value={routinePrompt}
                      onChange={(e) => setRoutinePrompt(e.target.value)}
                      required
                    />
                  </Field>
                  <div className="den-row-between">
                    {bot.scope === "org" ? (
                      <label className="den-switch-label">
                        <Switch
                          size="s"
                          checked={routinePostToFeed}
                          onChange={(e) => setRoutinePostToFeed(e.target.checked)}
                        />
                        <span>실행 결과를 팀 피드에 에이전트 보고서로 자동 게시</span>
                      </label>
                    ) : (
                      <span />
                    )}
                    <div className="den-row">
                      <Button
                        type="button"
                        variant="plain"
                        size="xs"
                        onClick={() => setAddingRoutine(false)}
                      >
                        취소
                      </Button>
                      <Button type="submit" color="brand" variant="accent" size="xs">
                        목록에 추가
                      </Button>
                    </div>
                  </div>
                </form>
              ) : null}

              {routinesDraft.length === 0 ? (
                <p className="den-muted" style={{ margin: 0 }}>
                  아직 등록된 루틴이 없습니다. 자주 반복하는 요약·점검 프롬프트를 등록해 두면 버튼
                  한 번으로 실행할 수 있습니다.
                </p>
              ) : (
                <div className="den-stack-xs">
                  {routinesDraft.map((rt) => (
                    <div key={rt.id} className="den-studio-routine-row">
                      <div className="den-stack-2xs" style={{ minWidth: 0, flex: 1 }}>
                        <div className="den-row" style={{ gap: "6px" }}>
                          <strong>{rt.title}</strong>
                          <Badge color="neutral" variant="outlined" size="xs">
                            {rt.schedule}
                          </Badge>
                          {rt.postToFeed ? (
                            <Badge color="brand" variant="filled-outlined" size="xs">
                              피드 보고
                            </Badge>
                          ) : null}
                        </div>
                        <p className="den-muted" style={{ margin: 0, fontSize: "var(--hkui-sys-font-size-xs)" }}>
                          {rt.prompt}
                        </p>
                        {rt.lastRunAt ? (
                          <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-2xs)" }}>
                            최근 실행: {new Date(rt.lastRunAt).toLocaleString("ko-KR")}
                          </span>
                        ) : null}
                      </div>
                      {canEdit ? (
                        <div className="den-row" style={{ gap: "6px" }}>
                          <Button
                            variant="filled"
                            size="xs"
                            disabled={dirty || runRoutineMutation.isPending}
                            title={dirty ? "먼저 변경 사항을 저장하세요" : "지금 실행"}
                            loading={
                              runRoutineMutation.isPending &&
                              runRoutineMutation.variables?.routineId === rt.id
                            }
                            onClick={() =>
                              runRoutineMutation.mutate({ routineId: rt.id, title: rt.title })
                            }
                          >
                            지금 실행
                          </Button>
                          <Button
                            variant="plain"
                            size="xs"
                            aria-label={`${rt.title} 삭제`}
                            onClick={() => {
                              setRoutinesDraft((prev) => prev.filter((item) => item.id !== rt.id));
                              setDirty(true);
                            }}
                          >
                            <Icon name="trash" size={14} />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {dirty && canEdit ? (
                <Callout color="brand" size="xs">
                  <div className="den-row-between">
                    <span>루틴 변경 사항이 있습니다. 저장하면 바로 실행할 수 있습니다.</span>
                    <Button
                      color="brand"
                      variant="accent"
                      size="xs"
                      loading={saveBotMutation.isPending}
                      onClick={() => saveBotMutation.mutate()}
                    >
                      변경 저장
                    </Button>
                  </div>
                </Callout>
              ) : null}

              {lastRoutineOutput ? (
                <Callout color="success" variant="filled-outlined" size="s">
                  <div className="den-stack-xs">
                    <div className="den-row-between">
                      <strong>최근 실행 결과: {lastRoutineOutput.title}</strong>
                      {lastRoutineOutput.feedPostId ? (
                        <Link to="/" style={{ textDecoration: "underline", fontWeight: 600 }}>
                          팀 피드에서 보기 →
                        </Link>
                      ) : null}
                    </div>
                    <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                      {lastRoutineOutput.output}
                    </p>
                  </div>
                </Callout>
              ) : null}
            </div>
          </Card>
        </div>
      ) : null}

      {/* 탭 3: 도구 · 스킬 */}
      {studioTab === "tools" ? (
        <Card
          variant="outlined"
          size="m"
          header={
            <div className="den-row-between">
              <strong>장착된 스킬 · 원격 MCP 도구</strong>
              <Button
                render={<Link to="/catalog" />}
                variant="plain"
                size="xs"
                end={<Icon name="arrow-right" size={13} />}
              >
                마켓스토어 둘러보기
              </Button>
            </div>
          }
        >
          <div className="den-stack-m">
            {canEdit ? (
              <div className="den-row">
                <div style={{ flex: "1 1 260px" }}>
                  <Select
                    variant="filled"
                    size="s"
                    aria-label="장착할 스킬 또는 MCP 선택"
                    value={selectedCatalogKey}
                    onChange={(e) => setSelectedCatalogKey(e.target.value)}
                  >
                    <option value="">마켓스토어에서 추가할 스킬 · MCP 선택...</option>
                    {availableTools.map((item) => (
                      <option key={item.canonicalKey} value={`${item.itemType}:${item.slug}`}>
                        [{CATALOG_TYPE_LABELS[item.itemType]}] {item.title}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button
                  color="brand"
                  variant="accent"
                  size="s"
                  disabled={!selectedCatalogKey || equipMutation.isPending}
                  start={<Icon name="plus" size={14} />}
                  onClick={() => {
                    const sep = selectedCatalogKey.indexOf(":");
                    if (sep <= 0) return;
                    equipMutation.mutate({
                      itemType: selectedCatalogKey.slice(0, sep) as "skill" | "mcp",
                      slug: selectedCatalogKey.slice(sep + 1),
                    });
                  }}
                >
                  도구 장착
                </Button>
              </div>
            ) : null}

            {bot.equipments.length === 0 ? (
              <p className="den-muted" style={{ margin: 0 }}>
                추가로 장착된 스킬이나 외부 MCP가 없습니다. 회사 지식 검색·마켓스토어·장기 기억은
                기본으로 활성화됩니다.
              </p>
            ) : (
              <div className="den-stack-xs">
                {bot.equipments.map((eq) => (
                  <div key={eq.id} className="den-studio-routine-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="den-row" style={{ gap: "8px" }}>
                        <Badge color={eq.itemType === "skill" ? "brand" : "success"} size="xs">
                          {CATALOG_TYPE_LABELS[eq.itemType]}
                        </Badge>
                        <strong>{eq.title}</strong>
                      </div>
                      {eq.description ? (
                        <p className="den-muted" style={{ margin: "2px 0 0", fontSize: "var(--hkui-sys-font-size-xs)" }}>
                          {eq.description}
                        </p>
                      ) : null}
                    </div>
                    {canEdit ? (
                      <Button
                        variant="plain"
                        color="danger"
                        size="xs"
                        disabled={unequipMutation.isPending}
                        onClick={() => unequipMutation.mutate(eq.canonicalKey)}
                      >
                        해제
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      ) : null}

      {/* 탭 4: 메모리 · 용량 · API 비용 통계 */}
      {studioTab === "telemetry" ? (
        <div className="den-stack-m">
          <div className="den-grid-stats">
            <Card variant="outlined" size="m">
              <div className="den-muted">누적 대화 · 메시지</div>
              <div className="den-stat-value">
                {stats?.threadCount ?? 0}
                <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-s)", fontWeight: 500, marginLeft: "6px" }}>
                  ({stats?.messageCount ?? 0}건)
                </span>
              </div>
            </Card>
            <Card variant="outlined" size="m">
              <div className="den-muted">누적 입력 토큰</div>
              <div className="den-stat-value">{formatTokens(stats?.totalInputTokens ?? 0)}</div>
            </Card>
            <Card variant="outlined" size="m">
              <div className="den-muted">누적 출력 토큰</div>
              <div className="den-stat-value">{formatTokens(stats?.totalOutputTokens ?? 0)}</div>
            </Card>
            <Card variant="outlined" size="m">
              <div className="den-muted">추정 API 비용 (USD)</div>
              <div className="den-stat-value">{formatUsd(stats?.totalEstimatedCostUsd ?? 0)}</div>
            </Card>
          </div>

          <div className="den-grid-two">
            <Card variant="outlined" size="m" header={<strong>최근 30일 일별 토큰 사용량</strong>}>
              {!stats || stats.last30Days.length === 0 ? (
                <p className="den-muted" style={{ margin: 0 }}>
                  아직 대화가 없습니다. 대화를 시작하면 일별 토큰 및 추정 API 비용이 자동 집계됩니다.
                </p>
              ) : (
                <div className="den-usage-chart" role="img" aria-label="최근 30일 일별 토큰 사용량 막대 차트">
                  {stats.last30Days.map((day) => {
                    const total = day.inputTokens + day.outputTokens;
                    const pct = Math.max(8, Math.round((total / maxDailyTokens) * 100));
                    return (
                      <div
                        key={day.date}
                        className="den-usage-bar-col"
                        title={`${day.date} · ${formatTokens(total)} tokens · ${formatUsd(day.estimatedCostUsd)}`}
                      >
                        <div className="den-usage-bar-track">
                          <div className="den-usage-bar-fill" style={{ height: `${pct}%` }} />
                        </div>
                        <span className="den-usage-bar-date">{day.date.slice(5)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card variant="outlined" size="m" header={<strong>모델별 API 사용 통계</strong>}>
              {!stats || stats.byModel.length === 0 ? (
                <p className="den-muted" style={{ margin: 0 }}>
                  집계된 모델 호출 이력이 없습니다.
                </p>
              ) : (
                <Table size="s">
                  <thead>
                    <tr>
                      <th scope="col">모델</th>
                      <th scope="col" data-align="end">
                        응답
                      </th>
                      <th scope="col" data-align="end">
                        토큰
                      </th>
                      <th scope="col" data-align="end">
                        추정 비용
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.byModel.map((row) => (
                      <tr key={row.model}>
                        <td className="den-mono">{row.model}</td>
                        <td className="den-tabular" data-align="end">
                          {row.messageCount}
                        </td>
                        <td className="den-tabular" data-align="end">
                          {formatTokens(row.inputTokens + row.outputTokens)}
                        </td>
                        <td className="den-tabular" data-align="end">
                          {formatUsd(row.estimatedCostUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>

          <Card
            variant="outlined"
            size="m"
            header={
              <div className="den-row-between">
                <strong>
                  {bot.scope === "org" ? "조직 봇 공용 기억" : "내 봇 장기 기억"} 및 용량
                </strong>
                <span className="den-muted den-tabular" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                  {stats?.memoryCount ?? memories.length} / {stats?.memoryCapacityMax ?? 50}개 ·{" "}
                  {(stats?.memoryCharsUsed ?? 0).toLocaleString()} /{" "}
                  {(stats?.memoryCharsMax ?? 24000).toLocaleString()}자
                </span>
              </div>
            }
          >
            <div className="den-stack-m">
              <ProgressBar
                label="메모리 문자 용량 사용률"
                value={Math.min(
                  100,
                  Math.round(
                    ((stats?.memoryCharsUsed ?? 0) / Math.max(1, stats?.memoryCharsMax ?? 24000)) *
                      100,
                  ),
                )}
                color="brand"
              />

              {canEdit ? (
                <form
                  className="den-stack-xs"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!memContent.trim()) return;
                    addMemoryMutation.mutate();
                  }}
                >
                  <div className="den-row">
                    <Select
                      variant="filled"
                      size="s"
                      aria-label="기억 분류"
                      value={memCategory}
                      onChange={(e) => setMemCategory(e.target.value as AssistantMemoryCategory)}
                    >
                      <option value="preference">선호</option>
                      <option value="fact">사실</option>
                      <option value="workflow">업무 방식</option>
                      <option value="project">프로젝트</option>
                    </Select>
                    <Select
                      variant="filled"
                      size="s"
                      aria-label="중요도"
                      value={memImportance}
                      onChange={(e) => setMemImportance(e.target.value)}
                    >
                      <option value="5">중요도 5</option>
                      <option value="4">중요도 4</option>
                      <option value="3">중요도 3</option>
                      <option value="2">중요도 2</option>
                      <option value="1">중요도 1</option>
                    </Select>
                    <div style={{ flex: "1 1 240px" }}>
                      <TextField
                        variant="filled"
                        size="s"
                        aria-label="기억 내용"
                        placeholder="이 봇이 항상 기억해야 할 맥락을 추가하세요"
                        value={memContent}
                        onChange={(e) => setMemContent(e.target.value)}
                      />
                    </div>
                    <Button
                      type="submit"
                      color="brand"
                      variant="filled"
                      size="s"
                      disabled={!memContent.trim() || addMemoryMutation.isPending}
                    >
                      추가
                    </Button>
                  </div>
                </form>
              ) : null}

              {memories.length === 0 ? (
                <p className="den-muted" style={{ margin: 0 }}>
                  저장된 장기 기억이 없습니다.
                </p>
              ) : (
                <div className="den-stack-xs">
                  {memories.map((mem) => (
                    <div key={mem.id} className="den-tool-pill">
                      <div className="den-row-between">
                        <div className="den-row" style={{ gap: "6px" }}>
                          <Badge color="neutral" variant="outlined" size="xs">
                            {MEMORY_CATEGORY_LABELS[mem.category]}
                          </Badge>
                          <span className="den-muted">★{mem.importance}</span>
                        </div>
                        {canEdit ? (
                          <Button
                            variant="plain"
                            size="xs"
                            aria-label="기억 삭제"
                            disabled={deleteMemoryMutation.isPending}
                            onClick={() => deleteMemoryMutation.mutate(mem.id)}
                          >
                            <Icon name="trash" size={13} />
                          </Button>
                        ) : null}
                      </div>
                      <p className="den-feed-body" style={{ marginTop: "4px" }}>
                        {mem.content}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>
      ) : null}

      <ConfirmAlertDialog
        id="delete-bot-dialog"
        open={deleteConfirmOpen}
        title="이 조직 봇을 삭제할까요?"
        description={
          <>
            <strong>{bot.name}</strong> 조직 봇이 목록에서 제거됩니다.
          </>
        }
        confirmLabel="봇 삭제"
        loading={deleteBotMutation.isPending}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => deleteBotMutation.mutate()}
      />
    </div>
  );
}

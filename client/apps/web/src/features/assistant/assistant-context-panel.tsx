import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Divider,
  Field,
  Select,
  Tabs,
  TextField,
  Textarea,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AssistantMemoryCategory,
  AssistantMemoryView,
  AssistantProfileView,
} from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { CATALOG_TYPE_LABELS } from "@/shared/ui/status-badge";

interface AssistantContextPanelProps {
  profile: AssistantProfileView;
  memories: readonly AssistantMemoryView[];
}

const MEMORY_CATEGORY_LABELS: Record<AssistantMemoryCategory, string> = {
  preference: "선호",
  fact: "사실",
  workflow: "업무 방식",
  project: "프로젝트",
};

export function AssistantContextPanel({ profile, memories }: AssistantContextPanelProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState("equipments");
  const [selectedCatalogKey, setSelectedCatalogKey] = useState("");
  const [memCategory, setMemCategory] = useState<AssistantMemoryCategory>("preference");
  const [memImportance, setMemImportance] = useState("3");
  const [memContent, setMemContent] = useState("");

  const [draftBotId, setDraftBotId] = useState(profile.id);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [instructionsDraft, setInstructionsDraft] = useState<string | null>(null);
  const [providerDraft, setProviderDraft] = useState<string | null>(null);
  const [modelDraft, setModelDraft] = useState<string | null>(null);

  if (draftBotId !== profile.id) {
    setDraftBotId(profile.id);
    setNameDraft(null);
    setInstructionsDraft(null);
    setProviderDraft(null);
    setModelDraft(null);
  }

  const assistantName = nameDraft ?? profile.name;
  const systemInstructions = instructionsDraft ?? profile.systemInstructions;
  const preferredProviderId = providerDraft ?? profile.preferredProviderId ?? "";
  const preferredModel = modelDraft ?? profile.preferredModel ?? "";
  const canEdit = profile.canEdit;

  const skillsQuery = useQuery({
    queryKey: coworkQueryKeys.catalogList({
      itemType: "skill",
      compatibleWith: "assistant",
      size: 50,
    }),
    queryFn: () =>
      coworkApi.catalog.list({ itemType: "skill", compatibleWith: "assistant", size: 50 }),
  });

  const mcpsQuery = useQuery({
    queryKey: coworkQueryKeys.catalogList({ itemType: "mcp", status: "verified", size: 50 }),
    queryFn: () => coworkApi.catalog.list({ itemType: "mcp", status: "verified", size: 50 }),
  });

  const equipMutation = useMutation({
    mutationFn: (payload: { itemType: "skill" | "mcp"; slug: string }) =>
      coworkApi.assistant.equipBot(profile.id, payload),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantProfile }),
      ]);
      setSelectedCatalogKey("");
      toast.show({ title: "봇에 도구를 추가했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "도구 추가 실패",
        description:
          err instanceof ProblemDetailsError ? err.message : "추가할 수 없는 항목입니다.",
        color: "danger",
      });
    },
  });

  const unequipMutation = useMutation({
    mutationFn: (canonicalKey: string) => coworkApi.assistant.unequipBot(profile.id, canonicalKey),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantProfile }),
      ]);
      toast.show({ title: "도구를 제거했습니다.", color: "neutral" });
    },
  });

  const addMemoryMutation = useMutation({
    mutationFn: (payload: {
      category: AssistantMemoryCategory;
      content: string;
      importance?: number;
    }) => coworkApi.assistant.createBotMemory(profile.id, payload),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBotMemories(profile.id) }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantMemories }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
      ]);
      setMemContent("");
      toast.show({ title: "기억에 저장했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "기억 저장 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const deleteMemoryMutation = useMutation({
    mutationFn: coworkApi.assistant.deleteMemory,
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBotMemories(profile.id) }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantMemories }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
      ]);
      toast.show({ title: "기억 항목을 삭제했습니다.", color: "neutral" });
    },
  });

  const updateProfileMutation = useMutation({
    mutationFn: (payload: {
      name?: string;
      systemInstructions?: string;
      preferredProviderId?: string | null;
      preferredModel?: string | null;
    }) => coworkApi.assistant.updateBot(profile.id, payload),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantProfile }),
      ]);
      setNameDraft(null);
      setInstructionsDraft(null);
      setProviderDraft(null);
      setModelDraft(null);
      toast.show({ title: "봇 설정을 저장했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "설정 저장 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const equippedKeys = new Set(profile.equipments.map((e) => e.canonicalKey));
  const catalogOptions = [
    ...(skillsQuery.data?.items ?? []),
    ...(mcpsQuery.data?.items ?? []),
  ].filter((item) => !equippedKeys.has(item.canonicalKey));

  const handleEquip = () => {
    if (!selectedCatalogKey || !canEdit) return;
    const sep = selectedCatalogKey.indexOf(":");
    if (sep <= 0) return;
    const itemType = selectedCatalogKey.slice(0, sep) as "skill" | "mcp";
    const slug = selectedCatalogKey.slice(sep + 1);
    equipMutation.mutate({ itemType, slug });
  };

  const handleAddMemory = (e: FormEvent) => {
    e.preventDefault();
    if (!memContent.trim() || !canEdit) return;
    addMemoryMutation.mutate({
      category: memCategory,
      content: memContent.trim(),
      importance: Number(memImportance) || 3,
    });
  };

  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    updateProfileMutation.mutate({
      name: assistantName.trim(),
      systemInstructions: systemInstructions.trim(),
      preferredProviderId: preferredProviderId || null,
      preferredModel: preferredModel.trim() || null,
    });
  };

  return (
    <div className="cowork-chat-inspector-inner">
      {profile.scope !== "org" ? (
        <Button
          render={<Link to="/account/bot" />}
          variant="filled"
          size="s"
          start={<Icon name="wand" size={14} />}
          end={<Icon name="arrow-right" size={13} />}
          style={{ width: "100%", justifyContent: "space-between" }}
        >
          내 봇 설정 (외형 · 루틴 · 비용)
        </Button>
      ) : canEdit ? (
        <Button
          render={<Link to="/admin/bots" search={{ botId: profile.id }} />}
          variant="filled"
          size="s"
          start={<Icon name="wand" size={14} />}
          end={<Icon name="arrow-right" size={13} />}
          style={{ width: "100%", justifyContent: "space-between" }}
        >
          조직 봇 관리에서 편집
        </Button>
      ) : null}

      <Tabs
        label="봇 정보 관리"
        variant="filled"
        size="s"
        value={activeTab}
        onValueChange={setActiveTab}
        items={[
          {
            value: "equipments",
            label: "도구",
            badge: (
              <Badge color="neutral" variant="filled" size="xs" shape="pill">
                {profile.equipments.length}
              </Badge>
            ),
            content: (
              <div className="cowork-stack-s" style={{ paddingTop: "8px" }}>
                {canEdit ? (
                  <div className="cowork-stack-xs">
                    <Select
                      variant="filled"
                      size="s"
                      aria-label="추가할 스킬 또는 외부 도구 선택"
                      value={selectedCatalogKey}
                      onChange={(e) => setSelectedCatalogKey(e.target.value)}
                    >
                      <option value="">추가할 스킬 · 도구 선택...</option>
                      {catalogOptions.map((item) => (
                        <option key={item.canonicalKey} value={`${item.itemType}:${item.slug}`}>
                          [{CATALOG_TYPE_LABELS[item.itemType]}] {item.title}
                        </option>
                      ))}
                    </Select>
                    <Button
                      variant="outlined"
                      size="xs"
                      disabled={!selectedCatalogKey || equipMutation.isPending}
                      start={<Icon name="plus" size={14} />}
                      onClick={handleEquip}
                    >
                      봇에 추가
                    </Button>
                  </div>
                ) : (
                  <Callout color="neutral" variant="filled" size="xs">
                    <p>조직 공용 봇의 도구는 관리자가 봇 스튜디오에서 관리합니다.</p>
                  </Callout>
                )}

                <Divider decorative />

                {profile.equipments.length === 0 ? (
                  <p className="cowork-muted" style={{ margin: 0 }}>
                    연결된 추가 스킬이나 외부 도구가 없습니다. 회사 지식·익스텐션·장기 기억은
                    기본으로 함께 활용됩니다.
                  </p>
                ) : (
                  <div className="cowork-stack-xs">
                    {profile.equipments.map((item) => (
                      <div key={item.id} className="cowork-row-between">
                        <div style={{ minWidth: 0 }}>
                          <div className="cowork-row" style={{ gap: "6px" }}>
                            <Badge
                              color={item.itemType === "skill" ? "brand" : "success"}
                              size="xs"
                            >
                              {CATALOG_TYPE_LABELS[item.itemType]}
                            </Badge>
                            <strong style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                              {item.title}
                            </strong>
                          </div>
                        </div>
                        {canEdit ? (
                          <Button
                            variant="plain"
                            size="xs"
                            aria-label={`${item.title} 제거`}
                            disabled={unequipMutation.isPending}
                            onClick={() => unequipMutation.mutate(item.canonicalKey)}
                          >
                            <Icon name="close" size={14} />
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ),
          },
          {
            value: "memories",
            label: profile.scope === "org" ? "공용 기억" : "내 기억",
            badge: (
              <Badge color="neutral" variant="filled" size="xs" shape="pill">
                {memories.length}
              </Badge>
            ),
            content: (
              <div className="cowork-stack-s" style={{ paddingTop: "8px" }}>
                <Callout color="brand" variant="filled-outlined" size="xs">
                  <strong>{profile.scope === "org" ? "조직 봇 공용 기억" : "나만 보는 기억"}</strong>
                  <p>
                    {profile.scope === "org"
                      ? "이 조직 봇이 전 직원에게 공통으로 참고하는 업무 맥락입니다."
                      : "여기에 저장된 내용은 다른 팀원이나 공용 채널에 공유되지 않습니다."}
                  </p>
                </Callout>

                {canEdit ? (
                  <form className="cowork-stack-xs" onSubmit={handleAddMemory}>
                    <div className="cowork-row">
                      <Select
                        variant="filled"
                        size="xs"
                        aria-label="기억 분류"
                        value={memCategory}
                        onChange={(e) => setMemCategory(e.target.value as AssistantMemoryCategory)}
                        style={{ flex: 1 }}
                      >
                        <option value="preference">선호</option>
                        <option value="fact">사실</option>
                        <option value="workflow">업무 방식</option>
                        <option value="project">프로젝트</option>
                      </Select>
                      <Select
                        variant="filled"
                        size="xs"
                        aria-label="중요도"
                        value={memImportance}
                        onChange={(e) => setMemImportance(e.target.value)}
                        style={{ width: "92px" }}
                      >
                        <option value="5">중요도 5</option>
                        <option value="4">중요도 4</option>
                        <option value="3">중요도 3</option>
                        <option value="2">중요도 2</option>
                        <option value="1">중요도 1</option>
                      </Select>
                    </div>
                    <Field label="기억 내용">
                      <Textarea
                        variant="filled"
                        rows={2}
                        size="s"
                        placeholder="예: 답변은 요약 표와 실행 체크리스트 위주로 정리해 줘"
                        value={memContent}
                        onChange={(e) => setMemContent(e.target.value)}
                      />
                    </Field>
                    <Button
                      type="submit"
                      variant="outlined"
                      size="xs"
                      disabled={!memContent.trim() || addMemoryMutation.isPending}
                      start={<Icon name="plus" size={14} />}
                    >
                      기억 추가
                    </Button>
                  </form>
                ) : null}

                <Divider decorative />

                {memories.length === 0 ? (
                  <p className="cowork-muted" style={{ margin: 0 }}>
                    저장된 기억이 없습니다.
                  </p>
                ) : (
                  <div className="cowork-stack-xs">
                    {memories.map((mem) => (
                      <div key={mem.id} className="cowork-tool-pill">
                        <div className="cowork-row-between">
                          <div className="cowork-row" style={{ gap: "4px" }}>
                            <Badge color="neutral" variant="outlined" size="xs">
                              {MEMORY_CATEGORY_LABELS[mem.category]}
                            </Badge>
                            <span className="cowork-muted">★{mem.importance}</span>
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
                        <p
                          className="cowork-feed-body"
                          style={{ marginTop: "4px", fontSize: "var(--hkui-sys-font-size-xs)" }}
                        >
                          {mem.content}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ),
          },
          {
            value: "settings",
            label: "설정",
            content: (
              <form
                className="cowork-stack-s"
                style={{ paddingTop: "8px" }}
                onSubmit={handleSaveProfile}
              >
                <Field label="봇 이름">
                  <TextField
                    variant="filled"
                    size="s"
                    readOnly={!canEdit}
                    value={assistantName}
                    onChange={(e) => setNameDraft(e.target.value)}
                    required
                  />
                </Field>
                <Field label="응답 지침">
                  <Textarea
                    variant="filled"
                    rows={4}
                    size="s"
                    readOnly={!canEdit}
                    placeholder="봇의 말투, 출력 형식, 주로 맡길 업무 기준을 적어 두세요."
                    value={systemInstructions}
                    onChange={(e) => setInstructionsDraft(e.target.value)}
                  />
                </Field>
                {profile.availableProviders.length > 0 ? (
                  <Field label="기본 AI 서비스">
                    <Select
                      variant="filled"
                      size="s"
                      disabled={!canEdit}
                      value={preferredProviderId}
                      onChange={(e) => setProviderDraft(e.target.value)}
                    >
                      <option value="">팀 기본 설정 사용</option>
                      {profile.availableProviders.map((prov) => (
                        <option key={prov.id} value={prov.id}>
                          {prov.name} ({prov.defaultModel})
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
                <Field label="특정 모델 지정 (선택)">
                  <TextField
                    variant="filled"
                    size="s"
                    readOnly={!canEdit}
                    placeholder="비워 두면 선택한 서비스의 기본 모델을 사용합니다"
                    value={preferredModel}
                    onChange={(e) => setModelDraft(e.target.value)}
                  />
                </Field>
                {canEdit ? (
                  <Button
                    type="submit"
                    color="brand"
                    variant="accent"
                    size="s"
                    disabled={updateProfileMutation.isPending}
                  >
                    {updateProfileMutation.isPending ? "저장 중..." : "설정 저장"}
                  </Button>
                ) : null}
              </form>
            ),
          },
        ]}
      />
    </div>
  );
}

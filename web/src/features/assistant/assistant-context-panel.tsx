import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Divider,
  Field,
  Select,
  Tabs,
  TextField,
  Textarea,
  useToast,
} from "@haekii-studio/ui-react";
import { Icon } from "@haekii-studio/ui-react/icons";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AssistantMemoryCategory,
  AssistantMemoryView,
  AssistantProfileView,
} from "@/shared/api/types";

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

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [instructionsDraft, setInstructionsDraft] = useState<string | null>(null);
  const [providerDraft, setProviderDraft] = useState<string | null>(null);
  const [modelDraft, setModelDraft] = useState<string | null>(null);

  const assistantName = nameDraft ?? profile.name;
  const systemInstructions = instructionsDraft ?? profile.systemInstructions;
  const preferredProviderId = providerDraft ?? profile.preferredProviderId ?? "";
  const preferredModel = modelDraft ?? profile.preferredModel ?? "";

  const skillsQuery = useQuery({
    queryKey: denQueryKeys.catalogList({ itemType: "skill", size: 50 }),
    queryFn: () => denApi.catalog.list({ itemType: "skill", size: 50 }),
  });

  const mcpsQuery = useQuery({
    queryKey: denQueryKeys.catalogList({ itemType: "mcp", status: "verified", size: 50 }),
    queryFn: () => denApi.catalog.list({ itemType: "mcp", status: "verified", size: 50 }),
  });

  const equipMutation = useMutation({
    mutationFn: denApi.assistant.equip,
    onSuccess: (nextProfile) => {
      queryClient.setQueryData(denQueryKeys.assistantProfile, nextProfile);
      setSelectedCatalogKey("");
      toast.show({ title: "개인 비서에 장착했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "장착 실패",
        description:
          err instanceof ProblemDetailsError ? err.message : "장착할 수 없는 항목입니다.",
        color: "danger",
      });
    },
  });

  const unequipMutation = useMutation({
    mutationFn: denApi.assistant.unequip,
    onSuccess: (nextProfile) => {
      queryClient.setQueryData(denQueryKeys.assistantProfile, nextProfile);
      toast.show({ title: "장착을 해제했습니다.", color: "neutral" });
    },
  });

  const addMemoryMutation = useMutation({
    mutationFn: denApi.assistant.createMemory,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantMemories });
      setMemContent("");
      toast.show({ title: "개인 장기 기억에 저장했습니다.", color: "success" });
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
    mutationFn: denApi.assistant.deleteMemory,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantMemories });
      toast.show({ title: "기억 항목을 삭제했습니다.", color: "neutral" });
    },
  });

  const updateProfileMutation = useMutation({
    mutationFn: denApi.assistant.updateProfile,
    onSuccess: (nextProfile) => {
      queryClient.setQueryData(denQueryKeys.assistantProfile, nextProfile);
      setNameDraft(null);
      setInstructionsDraft(null);
      setProviderDraft(null);
      setModelDraft(null);
      toast.show({ title: "개인 비서 설정을 저장했습니다.", color: "success" });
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
    if (!selectedCatalogKey) return;
    const sep = selectedCatalogKey.indexOf(":");
    if (sep <= 0) return;
    const itemType = selectedCatalogKey.slice(0, sep) as "skill" | "mcp";
    const slug = selectedCatalogKey.slice(sep + 1);
    equipMutation.mutate({ itemType, slug });
  };

  const handleAddMemory = (e: FormEvent) => {
    e.preventDefault();
    if (!memContent.trim()) return;
    addMemoryMutation.mutate({
      category: memCategory,
      content: memContent.trim(),
      importance: Number(memImportance) || 3,
    });
  };

  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    updateProfileMutation.mutate({
      name: assistantName.trim(),
      systemInstructions: systemInstructions.trim(),
      preferredProviderId: preferredProviderId || null,
      preferredModel: preferredModel.trim() || null,
    });
  };

  return (
    <Card variant="outlined" size="s">
      <Tabs
        label="개인 비서 맥락 관리"
        variant="filled"
        size="s"
        value={activeTab}
        onValueChange={setActiveTab}
        items={[
          {
            value: "equipments",
            label: "장착",
            badge: profile.equipments.length,
            content: (
              <div className="den-stack-s" style={{ paddingTop: "8px" }}>
                <div className="den-stack-xs">
                  <Select
                    size="s"
                    aria-label="장착할 스킬 또는 원격 MCP 선택"
                    value={selectedCatalogKey}
                    onChange={(e) => setSelectedCatalogKey(e.target.value)}
                  >
                    <option value="">마켓 스킬 · 승인 MCP 선택...</option>
                    {catalogOptions.map((item) => (
                      <option key={item.canonicalKey} value={`${item.itemType}:${item.slug}`}>
                        [{item.itemType.toUpperCase()}] {item.title}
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
                    비서에 장착
                  </Button>
                </div>

                <Divider decorative />

                {profile.equipments.length === 0 ? (
                  <p className="den-muted" style={{ margin: 0 }}>
                    장착된 스킬이나 원격 MCP가 없습니다. 기본 코어 도구(온톨로지 · 카탈로그 · 피드 ·
                    개인 기억)는 항상 활성화되어 있습니다.
                  </p>
                ) : (
                  <div className="den-stack-xs">
                    {profile.equipments.map((item) => (
                      <div key={item.id} className="den-row-between">
                        <div style={{ minWidth: 0 }}>
                          <div className="den-row" style={{ gap: "6px" }}>
                            <Badge
                              color={item.itemType === "skill" ? "brand" : "success"}
                              size="xs"
                            >
                              {item.itemType.toUpperCase()}
                            </Badge>
                            <strong style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                              {item.title}
                            </strong>
                          </div>
                          <div className="den-mono den-muted">{item.canonicalKey}</div>
                        </div>
                        <Button
                          variant="plain"
                          size="xs"
                          aria-label={`${item.title} 해제`}
                          disabled={unequipMutation.isPending}
                          onClick={() => unequipMutation.mutate(item.canonicalKey)}
                        >
                          <Icon name="close" size={14} />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                <Callout color="neutral" variant="filled" size="xs">
                  원격 MCP는 <code className="den-mono">verified</code> 상태의 HTTP/SSE 서버만
                  연결되며 SSRF 차단이 적용됩니다.
                </Callout>
              </div>
            ),
          },
          {
            value: "memories",
            label: "개인 기억",
            badge: memories.length,
            content: (
              <div className="den-stack-s" style={{ paddingTop: "8px" }}>
                <Callout color="brand" variant="filled-outlined" size="xs">
                  <strong>본인 전용 격리 기억</strong>
                  <p>여기에 저장된 기억은 타 사원이나 팀 대화방에 절대 공유되지 않습니다.</p>
                </Callout>

                <form className="den-stack-xs" onSubmit={handleAddMemory}>
                  <div className="den-row">
                    <Select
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
                  <Textarea
                    rows={2}
                    size="s"
                    placeholder="예: 답변은 요약 표와 실행 체크리스트 위주로 정리해 줘"
                    value={memContent}
                    onChange={(e) => setMemContent(e.target.value)}
                  />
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

                <Divider decorative />

                {memories.length === 0 ? (
                  <p className="den-muted" style={{ margin: 0 }}>
                    저장된 개인 기억이 없습니다. 대화 중 비서가 자동으로 기록하거나 위 입력란에서
                    직접 추가할 수 있습니다.
                  </p>
                ) : (
                  <div className="den-stack-xs">
                    {memories.map((mem) => (
                      <div key={mem.id} className="den-tool-pill">
                        <div className="den-row-between">
                          <div className="den-row" style={{ gap: "4px" }}>
                            <Badge color="neutral" variant="outlined" size="xs">
                              {MEMORY_CATEGORY_LABELS[mem.category]}
                            </Badge>
                            <span className="den-muted">★{mem.importance}</span>
                          </div>
                          <Button
                            variant="plain"
                            size="xs"
                            aria-label="기억 삭제"
                            disabled={deleteMemoryMutation.isPending}
                            onClick={() => deleteMemoryMutation.mutate(mem.id)}
                          >
                            <Icon name="trash" size={13} />
                          </Button>
                        </div>
                        <p className="den-feed-body" style={{ marginTop: "4px", fontSize: "var(--hkui-sys-font-size-xs)" }}>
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
                className="den-stack-s"
                style={{ paddingTop: "8px" }}
                onSubmit={handleSaveProfile}
              >
                <Field label="개인 비서 이름">
                  <TextField
                    size="s"
                    value={assistantName}
                    onChange={(e) => setNameDraft(e.target.value)}
                    required
                  />
                </Field>
                <Field label="개인 시스템 지침">
                  <Textarea
                    rows={4}
                    size="s"
                    placeholder="비서의 말투, 출력 형식, 담당 도메인 기준을 적어 두세요."
                    value={systemInstructions}
                    onChange={(e) => setInstructionsDraft(e.target.value)}
                  />
                </Field>
                {profile.availableProviders.length > 0 ? (
                  <Field label="선호 LLM 프로바이더">
                    <Select
                      size="s"
                      value={preferredProviderId}
                      onChange={(e) => setProviderDraft(e.target.value)}
                    >
                      <option value="">조직 기본 프로바이더 사용</option>
                      {profile.availableProviders.map((prov) => (
                        <option key={prov.id} value={prov.id}>
                          {prov.name} ({prov.defaultModel})
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
                <Field label="선호 모델 재정의 (선택)">
                  <TextField
                    size="s"
                    placeholder="비워 두면 프로바이더 기본 모델 사용"
                    value={preferredModel}
                    onChange={(e) => setModelDraft(e.target.value)}
                  />
                </Field>
                <Button
                  type="submit"
                  color="brand"
                  variant="accent"
                  size="s"
                  disabled={updateProfileMutation.isPending}
                >
                  {updateProfileMutation.isPending ? "저장 중..." : "설정 저장"}
                </Button>
              </form>
            ),
          },
        ]}
      />
    </Card>
  );
}

import {
  useImperativeHandle,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Callout,
  Combobox,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Switch,
  Table,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { LlmProviderType, LlmProviderView } from "@/shared/api/types";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { StatusDotBadge } from "@/shared/ui/status-badge";
import { TableRowMenu, type TableRowMenuItem } from "@/shared/ui/table-controls";

const MODEL_PRESETS: Record<LlmProviderType, ReadonlyArray<{ value: string; label: string }>> = {
  openai: [
    { value: "gpt-4.1-mini", label: "gpt-4.1-mini (빠름 · 권장)" },
    { value: "gpt-4.1", label: "gpt-4.1 (고성능 범용)" },
    { value: "o4-mini", label: "o4-mini (추론 특화)" },
    { value: "__custom__", label: "직접 모델 ID 입력..." },
  ],
  anthropic: [
    { value: "claude-sonnet-4-5", label: "claude-sonnet-4-5 (권장)" },
    { value: "claude-haiku-4-5", label: "claude-haiku-4-5 (빠름 · 경량)" },
    { value: "claude-opus-4-1", label: "claude-opus-4-1 (최고 추론)" },
    { value: "__custom__", label: "직접 모델 ID 입력..." },
  ],
  google: [
    { value: "gemini-2.5-flash", label: "gemini-2.5-flash (빠름 · 권장)" },
    { value: "gemini-2.5-pro", label: "gemini-2.5-pro (고성능)" },
    { value: "__custom__", label: "직접 모델 ID 입력..." },
  ],
  openai_compatible: [
    { value: "qwen2.5:14b", label: "qwen2.5:14b (Ollama 로컬)" },
    { value: "llama3.3:70b", label: "llama3.3:70b (Ollama 로컬)" },
    { value: "__custom__", label: "직접 모델 ID 입력..." },
  ],
};

const MODEL_PLACEHOLDERS: Record<LlmProviderType, string> = {
  openai: "gpt-4.1-mini",
  anthropic: "claude-sonnet-4-5",
  google: "gemini-2.5-flash",
  openai_compatible: "qwen2.5:14b 또는 openrouter/model-id",
};

const PROVIDER_LABELS: Record<LlmProviderType, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google Gemini",
  openai_compatible: "OpenAI 호환",
};

export interface AdminLlmPanelHandle {
  openCreate: () => void;
}

interface AdminLlmPanelProps {
  actionRef?: RefObject<AdminLlmPanelHandle | null>;
}

export function AdminLlmPanel({ actionRef }: AdminLlmPanelProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [name, setName] = useState("");
  const [providerType, setProviderType] = useState<LlmProviderType>("openai");
  const [defaultModel, setDefaultModel] = useState("gpt-4.1-mini");
  const [customModelMode, setCustomModelMode] = useState(false);
  const [showCustomBaseUrl, setShowCustomBaseUrl] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [isDefault, setIsDefault] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingDeleteProvider, setPendingDeleteProvider] = useState<LlmProviderView | null>(null);

  useImperativeHandle(actionRef, () => ({
    openCreate: () => dialogRef.current?.showModal(),
  }));

  const providersQuery = useQuery({
    queryKey: coworkQueryKeys.llmProviders,
    queryFn: () => coworkApi.llmProviders.list(),
  });

  const createMutation = useMutation({
    mutationFn: coworkApi.llmProviders.create,
    onSuccess: (created) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.llmProviders }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantProfile }),
      ]);
      toast.show({ title: `AI 서비스 '${created.name}'를 등록했습니다.`, color: "success" });
      setName("");
      setApiKey("");
      setBaseUrl("");
      setFormError(null);
      dialogRef.current?.close();
    },
    onError: (err) => {
      setFormError(
        err instanceof ProblemDetailsError ? err.message : "프로바이더 등록에 실패했습니다.",
      );
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: { isDefault?: boolean; enabled?: boolean };
    }) => coworkApi.llmProviders.update(id, payload),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.llmProviders }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantProfile }),
      ]);
      toast.show({ title: "AI 서비스 상태를 변경했습니다.", color: "success" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: coworkApi.llmProviders.remove,
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.llmProviders }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantProfile }),
      ]);
      toast.show({ title: "AI 서비스를 삭제했습니다.", color: "neutral" });
    },
  });

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    createMutation.mutate({
      name: name.trim(),
      providerType,
      defaultModel: defaultModel.trim(),
      baseUrl: baseUrl.trim() || null,
      apiKey: apiKey.trim(),
      isDefault,
    });
  };

  const providers = providersQuery.data ?? [];

  return (
    <div className="cowork-stack-m">
      <Callout color="brand" variant="filled-outlined" size="s">
        <strong>회사 공용 키 한 번으로 모든 봇이 동작해요</strong>
        <p>
          등록한 API 키는 AES-256-GCM으로 암호화해 보관하며, 저장 후에는 마스킹 힌트만 보여요.
        </p>
      </Callout>

      {providers.length === 0 ? (
        <CoworkEmptyState
          stage
          kind="empty"
          title="등록된 AI 서비스가 없습니다"
          description="OpenAI, Anthropic, Google Gemini 또는 사내 호환 엔드포인트를 등록하면 팀원별 AI 봇과 조직 봇이 바로 활성화됩니다."
          actions={
            <Button
              color="brand"
              variant="accent"
              size="s"
              start={<Icon name="plus" size={15} />}
              onClick={() => dialogRef.current?.showModal()}
            >
              첫 AI 서비스 등록
            </Button>
          }
        />
      ) : (
        <div className="cowork-table-canvas">
          <Table size="m">
            <thead>
              <tr>
                <th scope="col">AI 서비스</th>
                <th scope="col">기본 모델</th>
                <th scope="col">상태</th>
                <th scope="col" className="cowork-table-action-col" aria-label="작업" />
              </tr>
            </thead>
            <tbody>
              {providers.map((prov) => (
                <tr key={prov.id}>
                  <td>
                    <div className="cowork-table-entity">
                      <div
                        className="cowork-table-icon"
                        data-tone={prov.isDefault ? "brand" : prov.enabled ? "success" : "neutral"}
                        aria-hidden="true"
                      >
                        <Icon name="sparkles" size={18} />
                      </div>
                      <div className="cowork-table-entity-text">
                        <div className="cowork-table-title">{prov.name}</div>
                        <div className="cowork-table-sub">
                          {PROVIDER_LABELS[prov.providerType]} ·{" "}
                          <span className="cowork-table-sub-code">{prov.apiKeyHint}</span>
                          {prov.baseUrl ? (
                            <>
                              {" · "}
                              <span className="cowork-table-sub-code">{prov.baseUrl}</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="cowork-table-sub-code">{prov.defaultModel}</span>
                  </td>
                  <td>
                    <StatusDotBadge
                      color={!prov.enabled ? "danger" : prov.isDefault ? "brand" : "success"}
                    >
                      {!prov.enabled ? "비활성" : prov.isDefault ? "기본값" : "활성"}
                    </StatusDotBadge>
                  </td>
                  <td className="cowork-table-action-col">
                    <div className="cowork-table-more-wrap">
                      <TableRowMenu
                        label={`${prov.name} 작업 메뉴`}
                        items={((): Array<TableRowMenuItem | "separator"> => {
                          const list: Array<TableRowMenuItem | "separator"> = [];
                          if (!prov.isDefault && prov.enabled) {
                            list.push({
                              id: "set-default",
                              label: "기본값 지정",
                              icon: "check",
                              disabled: updateMutation.isPending,
                              onSelect: () =>
                                updateMutation.mutate({
                                  id: prov.id,
                                  payload: { isDefault: true },
                                }),
                            });
                          }
                          list.push({
                            id: "toggle",
                            label: prov.enabled ? "비활성화" : "활성화",
                            icon: "sliders",
                            disabled: updateMutation.isPending,
                            onSelect: () =>
                              updateMutation.mutate({
                                id: prov.id,
                                payload: {
                                  enabled: !prov.enabled,
                                  isDefault: prov.enabled ? false : undefined,
                                },
                              }),
                          });
                          list.push("separator", {
                            id: "delete",
                            label: "삭제",
                            icon: "trash",
                            danger: true,
                            disabled: deleteMutation.isPending,
                            onSelect: () => setPendingDeleteProvider(prov),
                          });
                          return list;
                        })()}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}

      <ModalDialog id="cowork-create-llm-provider" ref={dialogRef} size="m" label="AI 서비스 추가">
        <form className="cowork-dialog-content" onSubmit={handleCreate}>
          <div className="cowork-row-between">
            <h2 className="cowork-dialog-title">AI 서비스 등록</h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => dialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          {formError ? (
            <Callout color="danger" variant="filled-outlined" size="s" role="alert">
              {formError}
            </Callout>
          ) : null}

          <FieldGroup>
            <div className="cowork-form-grid-2">
              <Field label="표시 이름" required>
                <TextField
                  variant="filled"
                  size="m"
                  required
                  placeholder="예: 팀 공용 OpenAI"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field label="AI 서비스" required>
                <Select
                  variant="filled"
                  size="m"
                  value={providerType}
                  onChange={(e) => {
                    const next = e.target.value as LlmProviderType;
                    setProviderType(next);
                    const firstPreset = MODEL_PRESETS[next][0]?.value ?? "";
                    setCustomModelMode(false);
                    setDefaultModel(firstPreset === "__custom__" ? "" : firstPreset);
                  }}
                >
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic (Claude)</option>
                  <option value="google">Google Gemini</option>
                  <option value="openai_compatible">OpenAI 호환</option>
                </Select>
              </Field>
            </div>

            <Field label="기본 모델" required>
              <div className="cowork-stack-xs">
                <Combobox
                  variant="filled"
                  size="m"
                  label="기본 모델 선택"
                  placeholder="모델 검색 또는 선택..."
                  value={customModelMode ? "__custom__" : defaultModel}
                  options={[...MODEL_PRESETS[providerType]]}
                  onValueChange={(picked) => {
                    if (picked === "__custom__") {
                      setCustomModelMode(true);
                      setDefaultModel("");
                    } else if (picked) {
                      setCustomModelMode(false);
                      setDefaultModel(picked);
                    }
                  }}
                />
                {customModelMode ? (
                  <TextField
                    variant="filled"
                    size="s"
                    required
                    placeholder={MODEL_PLACEHOLDERS[providerType]}
                    value={defaultModel}
                    onChange={(e) => setDefaultModel(e.target.value)}
                  />
                ) : null}
              </div>
            </Field>

            {providerType === "openai_compatible" || showCustomBaseUrl ? (
              <Field
                label={
                  providerType === "openai_compatible"
                    ? "베이스 URL"
                    : "커스텀 베이스 URL (프록시 · 게이트웨이)"
                }
                required={providerType === "openai_compatible"}
              >
                <TextField
                  variant="filled"
                  size="m"
                  required={providerType === "openai_compatible"}
                  placeholder="https://openrouter.ai/api/v1 또는 http://host:11434/v1"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
              </Field>
            ) : (
              <button
                type="button"
                className="cowork-ghost-link"
                style={{ alignSelf: "flex-start" }}
                onClick={() => setShowCustomBaseUrl(true)}
              >
                + 커스텀 베이스 URL(프록시·게이트웨이) 지정
              </button>
            )}

            <Field label="API 키" required>
              <TextField
                variant="filled"
                size="m"
                type="password"
                required
                autoComplete="new-password"
                placeholder="API 키 입력"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </Field>
          </FieldGroup>

          <div className="cowork-linear-footer">
            <label className="cowork-switch-label">
              <Switch
                size="s"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              <span>팀 기본 서비스로 지정</span>
            </label>
            <div className="cowork-row">
              <Button
                type="button"
                variant="plain"
                size="s"
                onClick={() => dialogRef.current?.close()}
              >
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                disabled={createMutation.isPending}
                start={<Icon name="check" size={15} />}
              >
                {createMutation.isPending ? "저장 중..." : "저장"}
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>

      <ConfirmAlertDialog
        id="delete-llm-provider-dialog"
        open={pendingDeleteProvider !== null}
        title="AI 서비스를 삭제할까요?"
        description={
          pendingDeleteProvider ? (
            <>
              <strong>{pendingDeleteProvider.name}</strong> ({pendingDeleteProvider.defaultModel})
              설정과 암호화된 API 키가 삭제됩니다.
            </>
          ) : null
        }
        confirmLabel="서비스 삭제"
        loading={deleteMutation.isPending}
        onCancel={() => setPendingDeleteProvider(null)}
        onConfirm={() => {
          if (!pendingDeleteProvider) return;
          deleteMutation.mutate(pendingDeleteProvider.id, {
            onSettled: () => setPendingDeleteProvider(null),
          });
        }}
      />
    </div>
  );
}

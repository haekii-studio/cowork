import { useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Switch,
  Table,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { Icon } from "@haekii-studio/ui-react/icons";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { LlmProviderType } from "@/shared/api/types";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Page } from "@/shared/ui/layout/page";

export const Route = createFileRoute("/_app/admin/llm")({
  component: AdminLlmProvidersPage,
});

const MODEL_PLACEHOLDERS: Record<LlmProviderType, string> = {
  openai: "gpt-4o-mini",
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

function AdminLlmProvidersPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [name, setName] = useState("");
  const [providerType, setProviderType] = useState<LlmProviderType>("openai");
  const [defaultModel, setDefaultModel] = useState("gpt-4o-mini");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [isDefault, setIsDefault] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const providersQuery = useQuery({
    queryKey: denQueryKeys.llmProviders,
    queryFn: () => denApi.llmProviders.list(),
  });

  const createMutation = useMutation({
    mutationFn: denApi.llmProviders.create,
    onSuccess: (created) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.llmProviders }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile }),
      ]);
      toast.show({
        title: `LLM 프로바이더 '${created.name}'를 등록했습니다.`,
        color: "success",
      });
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
    }) => denApi.llmProviders.update(id, payload),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.llmProviders }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile }),
      ]);
      toast.show({ title: "프로바이더 상태를 갱신했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "갱신 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: denApi.llmProviders.remove,
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.llmProviders }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile }),
      ]);
      toast.show({ title: "프로바이더를 삭제했습니다.", color: "neutral" });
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
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/governance" },
        { label: "LLM 프로바이더" },
      ]}
      description="개인 비서가 사용하는 OpenAI · Anthropic · Google Gemini · OpenAI 호환(Ollama/LiteLLM 등) 프로바이더와 기본 모델을 관리합니다."
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          start={<Icon name="plus" size={15} />}
          onClick={() => dialogRef.current?.showModal()}
        >
          프로바이더 추가
        </Button>
      }
    >
      <Callout color="brand" variant="filled-outlined" size="s">
        <strong>하이브리드 키 관리 (AES-256-GCM 암호화)</strong>
        <p>
          이 화면에 등록한 API 키는 서버에서 AES-256-GCM으로 암호화해 저장하며, 저장 이후에는
          마스킹 힌트만 표시됩니다. DB에 등록된 프로바이더가 없을 때는 서버 환경변수(
          <code className="den-mono">DEN_LLM_PROVIDER</code> ·{" "}
          <code className="den-mono">DEN_LLM_API_KEY</code>)가 기본 폴백으로 동작합니다.
        </p>
      </Callout>

      {providers.length === 0 ? (
        <Card variant="outlined" size="l">
          <DenEmptyState
            kind="empty"
            title="등록된 조직 LLM 프로바이더가 없습니다"
            description="OpenAI, Anthropic, Google Gemini 또는 사내 OpenAI 호환 엔드포인트를 등록하면 사원별 1:1 개인 비서가 즉시 활성화됩니다."
            actions={
              <Button
                color="brand"
                variant="accent"
                size="s"
                start={<Icon name="plus" size={15} />}
                onClick={() => dialogRef.current?.showModal()}
              >
                첫 프로바이더 등록
              </Button>
            }
          />
        </Card>
      ) : (
        <Card variant="outlined" size="m">
          <Table>
            <thead>
              <tr>
                <th>이름</th>
                <th>유형</th>
                <th>기본 모델</th>
                <th>API 키 힌트</th>
                <th>상태</th>
                <th>작업</th>
              </tr>
            </thead>
            <tbody>
              {providers.map((prov) => (
                <tr key={prov.id}>
                  <td>
                    <strong>{prov.name}</strong>
                    {prov.baseUrl ? <div className="den-mono den-muted">{prov.baseUrl}</div> : null}
                  </td>
                  <td>
                    <Badge color="brand" variant="outlined" size="xs">
                      {PROVIDER_LABELS[prov.providerType]}
                    </Badge>
                  </td>
                  <td className="den-mono">{prov.defaultModel}</td>
                  <td className="den-mono den-muted">{prov.apiKeyHint}</td>
                  <td>
                    <div className="den-row" style={{ gap: "4px" }}>
                      {prov.isDefault ? (
                        <Badge color="success" variant="filled-outlined" size="xs">
                          기본값
                        </Badge>
                      ) : null}
                      <Badge color={prov.enabled ? "neutral" : "danger"} variant="outlined" size="xs">
                        {prov.enabled ? "활성" : "비활성"}
                      </Badge>
                    </div>
                  </td>
                  <td>
                    <div className="den-row" style={{ gap: "4px" }}>
                      {!prov.isDefault && prov.enabled ? (
                        <Button
                          variant="outlined"
                          size="xs"
                          disabled={updateMutation.isPending}
                          onClick={() =>
                            updateMutation.mutate({ id: prov.id, payload: { isDefault: true } })
                          }
                        >
                          기본값 지정
                        </Button>
                      ) : null}
                      <Button
                        variant="plain"
                        size="xs"
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            id: prov.id,
                            payload: { enabled: !prov.enabled, isDefault: prov.enabled ? false : undefined },
                          })
                        }
                      >
                        {prov.enabled ? "비활성화" : "활성화"}
                      </Button>
                      <Button
                        variant="plain"
                        color="danger"
                        size="xs"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(prov.id)}
                      >
                        삭제
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <ModalDialog id="den-create-llm-provider" ref={dialogRef} size="m" label="LLM 프로바이더 추가">
        <form className="den-dialog-content" onSubmit={handleCreate}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">LLM 프로바이더 등록</h2>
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
            <Callout color="danger" variant="filled-outlined" size="s">
              {formError}
            </Callout>
          ) : null}

          <FieldGroup>
            <Field label="프로바이더 이름" required>
              <TextField
                size="m"
                required
                placeholder="예: 조직 OpenAI 공용"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>

            <Field label="프로바이더 유형" required>
              <Select
                size="m"
                value={providerType}
                onChange={(e) => {
                  const next = e.target.value as LlmProviderType;
                  setProviderType(next);
                  setDefaultModel(MODEL_PLACEHOLDERS[next].split(" ")[0] ?? "");
                }}
              >
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic (Claude)</option>
                <option value="google">Google Gemini</option>
                <option value="openai_compatible">OpenAI 호환 (Ollama · LiteLLM · vLLM)</option>
              </Select>
            </Field>

            <Field label="기본 모델 ID" required>
              <TextField
                size="m"
                required
                placeholder={MODEL_PLACEHOLDERS[providerType]}
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
              />
            </Field>

            <Field
              label={
                providerType === "openai_compatible"
                  ? "베이스 URL (필수)"
                  : "커스텀 베이스 URL (선택)"
              }
              required={providerType === "openai_compatible"}
            >
              <TextField
                size="m"
                required={providerType === "openai_compatible"}
                placeholder="예: https://openrouter.ai/api/v1 또는 http://host:11434/v1"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
              />
            </Field>

            <Field label="API 키" description="AES-256-GCM 암호화 저장 후 평문은 다시 표시되지 않습니다." required>
              <TextField
                size="m"
                type="password"
                required
                autoComplete="new-password"
                placeholder="API 키를 입력하세요 (로컬 Ollama는 임의 문자열)"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </Field>

            <label className="den-switch-label">
              <Switch
                size="s"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              <span>조직 기본 프로바이더로 즉시 지정</span>
            </label>
          </FieldGroup>

          <div className="den-row" style={{ justifyContent: "flex-end" }}>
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
        </form>
      </ModalDialog>
    </Page>
  );
}

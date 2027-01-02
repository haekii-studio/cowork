import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Callout, Combobox, Field, Select, TextField, useToast } from "@haekii-studio/ui-react";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { DiscoveredLlmModelView, LlmProviderType } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { FellowToggle } from "@/shared/ui/fellow-toggle";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";

const CUSTOM_MODEL_VALUE = "__custom__";

export interface AdminLlmConnectModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * 5-B / 5-BM. 관리자 · AI 키 연결 모달 / 모바일 바텀 시트.
 */
export function AdminLlmConnectModal({ open, onClose }: AdminLlmConnectModalProps) {
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [providerType, setProviderType] = useState<LlmProviderType>("openai");
  const [name, setName] = useState("");
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredLlmModelView[]>([]);
  const [discoverStatus, setDiscoverStatus] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState(CUSTOM_MODEL_VALUE);
  const [customModel, setCustomModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showBaseUrl, setShowBaseUrl] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [isDefault, setIsDefault] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const reset = () => {
    setProviderType("openai");
    setName("");
    setDiscoveredModels([]);
    setDiscoverStatus(null);
    setSelectedModel(CUSTOM_MODEL_VALUE);
    setCustomModel("");
    setApiKey("");
    setShowBaseUrl(false);
    setBaseUrl("");
    setIsDefault(true);
    setErrorMessage(null);
  };

  const discoverMutation = useMutation({
    mutationFn: fellowApi.llmProviders.discoverModels,
    onSuccess: (res) => {
      if (res.source === "remote" && res.models.length > 0) {
        setDiscoveredModels(res.models);
        setSelectedModel(res.models[0]!.id);
        setCustomModel("");
        setErrorMessage(null);
        setDiscoverStatus(`${res.models.length}개 모델을 불러왔어요.`);
      } else {
        setDiscoveredModels([]);
        setSelectedModel(CUSTOM_MODEL_VALUE);
        setDiscoverStatus(null);
        setErrorMessage(
          res.errorMessage ?? "사용 가능한 모델을 불러오지 못했어요. 모델 ID를 직접 입력해 주세요.",
        );
      }
    },
    onError: (err) => {
      setDiscoverStatus(null);
      setErrorMessage(
        err instanceof ProblemDetailsError ? err.message : "연결 확인 및 모델 조회에 실패했어요.",
      );
    },
  });

  const handleClose = () => {
    reset();
    onClose();
  };

  const createMutation = useMutation({
    mutationFn: fellowApi.llmProviders.create,
    onSuccess: (created) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: fellowQueryKeys.llmProviders }),
        queryClient.invalidateQueries({ queryKey: fellowQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: fellowQueryKeys.assistantProfile }),
      ]);
      toast.show({ title: `'${created.name}' 키를 연결했어요.`, color: "success" });
      handleClose();
    },
    onError: (err) => {
      setErrorMessage(
        err instanceof ProblemDetailsError ? err.message : "AI 키 연결에 실패했어요.",
      );
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const resolvedModel =
      selectedModel === "__custom__" ? customModel.trim() : selectedModel.trim();
    if (!name.trim()) {
      setErrorMessage("키 이름을 입력해 주세요.");
      return;
    }
    if (!resolvedModel) {
      setErrorMessage("기본 모델을 입력해 주세요.");
      return;
    }
    if (!apiKey.trim()) {
      setErrorMessage("API 키를 입력해 주세요.");
      return;
    }
    if (providerType === "openai_compatible" && !baseUrl.trim()) {
      setErrorMessage("API 주소를 입력해 주세요.");
      return;
    }
    createMutation.mutate({
      name: name.trim(),
      providerType,
      defaultModel: resolvedModel,
      baseUrl: baseUrl.trim() || null,
      apiKey: apiKey.trim(),
      isDefault,
    });
  };

  const needsBaseUrl = providerType === "openai_compatible" || showBaseUrl;

  const content = (
    <form noValidate className={isMobile ? "flex flex-col flex-1 min-h-0" : "flex flex-col"} onSubmit={handleSubmit}>
      {isMobile ? (
        <header className="fellow-mobile-bar border-b border-surface/70">
          <div className="fellow-mobile-bar-left min-w-0">
            <button
              type="button"
              aria-label="닫기"
              onClick={handleClose}
              className="fellow-liquid-glass-btn shrink-0"
            >
              <Icon name="arrow-left" size={18} />
            </button>
            <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal truncate">
              AI 키 연결
            </h2>
          </div>
        </header>
      ) : (
        <header className="px-0 pt-0 pb-3 flex items-center justify-between gap-4">
          <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal">
            AI 키 연결
          </h2>
          <Button
            variant="plain"
            size="m"
            aria-label="닫기"
            onClick={handleClose}
            className="rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
          >
            <Icon name="close" size={16} />
          </Button>
        </header>
      )}

      <div className={isMobile ? "flex-1 overflow-y-auto px-5 pt-[72px] pb-6 flex flex-col gap-4" : "px-0 py-3 flex flex-col gap-3.5"}>
        {errorMessage ? (
          <Callout color="danger" size="s" role="alert">
            <p className="m-0">{errorMessage}</p>
          </Callout>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-3">
          <Field label="AI 서비스">
            <Select
              value={providerType}
              onChange={(e) => {
                const next = e.target.value as LlmProviderType;
                setProviderType(next);
                setDiscoveredModels([]);
                setDiscoverStatus(null);
                setSelectedModel(CUSTOM_MODEL_VALUE);
                setCustomModel("");
              }}
            >
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
              <option value="google">Google Gemini</option>
              <option value="openai_compatible">OpenAI 호환</option>
            </Select>
          </Field>

          <Field label="키 이름" required invalid={Boolean(errorMessage && !name.trim())}>
            <TextField
              type="text"
              autoFocus={!isMobile}
              placeholder="예: 팀 공용 OpenAI"
              value={name}
              invalid={Boolean(errorMessage && !name.trim())}
              onChange={(e) => {
                setName(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
            />
          </Field>
        </div>

        <Field
          label="API 키"
          required
          invalid={Boolean(errorMessage && !apiKey.trim())}
          description={
            discoverStatus
              ? discoverStatus
              : "암호화해 저장하며 이후 힌트만 표시돼요. 키 입력 후 버튼을 눌러 실제 모델 목록을 불러올 수 있어요."
          }
        >
          <div className="flex items-center gap-2">
            <TextField
              type="password"
              autoComplete="new-password"
              placeholder="sk-..."
              value={apiKey}
              invalid={Boolean(errorMessage && !apiKey.trim())}
              onChange={(e) => {
                setApiKey(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              className="font-mono flex-1 min-w-0"
            />
            <Button
              variant="outlined"
              disabled={
                discoverMutation.isPending ||
                !apiKey.trim() ||
                (providerType === "openai_compatible" && !baseUrl.trim())
              }
              onClick={() => {
                setErrorMessage(null);
                discoverMutation.mutate({
                  providerType,
                  apiKey: apiKey.trim(),
                  baseUrl: baseUrl.trim() || null,
                });
              }}
              className="shrink-0"
            >
              {discoverMutation.isPending ? "확인 중..." : "연결 확인 · 모델 불러오기"}
            </Button>
          </div>
        </Field>

        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-normal">기본 모델</span>
            {discoveredModels.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  if (selectedModel === CUSTOM_MODEL_VALUE) {
                    setSelectedModel(discoveredModels[0]!.id);
                  } else {
                    setCustomModel(selectedModel);
                    setSelectedModel(CUSTOM_MODEL_VALUE);
                  }
                }}
                className="text-[12px] font-medium text-quiet hover:text-normal transition-colors"
              >
                {selectedModel === CUSTOM_MODEL_VALUE ? "목록에서 선택" : "직접 입력"}
              </button>
            ) : null}
          </div>
          {discoveredModels.length > 0 && selectedModel !== CUSTOM_MODEL_VALUE ? (
            <Combobox
              key={`llm-model-${providerType}-${discoveredModels.length}`}
              label="기본 모델"
              required
              invalid={Boolean(errorMessage && !selectedModel.trim())}
              placeholder="모델 검색 또는 선택"
              value={selectedModel || null}
              options={discoveredModels.map((opt) => ({
                value: opt.id,
                label: opt.label,
              }))}
              onValueChange={(next) => {
                if (next) setSelectedModel(next);
              }}
            />
          ) : (
            <TextField
              id="llm-model-input"
              type="text"
              aria-label="기본 모델"
              placeholder="예: gemini-2.5-flash 또는 gpt-4.1-mini"
              value={customModel}
              invalid={Boolean(errorMessage && !customModel.trim())}
              onChange={(e) => setCustomModel(e.target.value)}
              required
            />
          )}
        </div>

        {needsBaseUrl ? (
          <Field
            label="API 주소"
            required={providerType === "openai_compatible"}
            invalid={Boolean(errorMessage && providerType === "openai_compatible" && !baseUrl.trim())}
          >
            <TextField
              type="url"
              placeholder="https://openrouter.ai/api/v1"
              value={baseUrl}
              invalid={Boolean(errorMessage && providerType === "openai_compatible" && !baseUrl.trim())}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="font-mono"
            />
          </Field>
        ) : (
          <div className="flex items-center justify-start">
            <button
              type="button"
              onClick={() => setShowBaseUrl(true)}
              className="text-[12px] font-medium text-quiet hover:text-normal py-0.5 transition-colors"
            >
              + API 주소 직접 입력
            </button>
          </div>
        )}

        <div className="flex md:hidden items-center justify-between py-1">
          <span className="text-[13px] font-medium text-normal">기본 키로 사용</span>
          <FellowToggle
            checked={isDefault}
            ariaLabel="기본 키로 사용"
            onChange={setIsDefault}
          />
        </div>
      </div>

      <footer className={isMobile ? "px-5 pt-3 pb-6 bg-surface border-t border-surface flex items-center justify-between gap-2.5 shrink-0" : "px-0 pt-3 pb-0 border-t border-surface flex items-center justify-between gap-4"}>
        <div className="hidden md:flex items-center gap-2.5">
          <FellowToggle
            checked={isDefault}
            ariaLabel="기본 키로 사용"
            onChange={setIsDefault}
          />
          <span className="text-[13px] font-medium text-normal">기본 키로 사용</span>
        </div>

        <div className="flex flex-1 md:flex-none items-center justify-end gap-2.5 md:gap-2">
          <Button variant="outlined" onClick={handleClose}>
            취소
          </Button>
          <Button
            type="submit"
            variant="accent"
            color="brand"
            disabled={createMutation.isPending}
            className="flex-1 md:flex-none"
          >
            {createMutation.isPending ? "연결 중..." : "연결"}
          </Button>
        </div>
      </footer>
    </form>
  );

  return (
    <ResponsiveFormDialog
      id="fellow-llm-connect-modal"
      open={open}
      label="AI 키 연결"
      onClose={handleClose}
    >
      {content}
    </ResponsiveFormDialog>
  );
}

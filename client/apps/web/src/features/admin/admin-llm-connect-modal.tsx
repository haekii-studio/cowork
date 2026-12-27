import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Combobox, Select, useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { DiscoveredLlmModelView, LlmProviderType } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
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
    mutationFn: coworkApi.llmProviders.discoverModels,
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
    mutationFn: coworkApi.llmProviders.create,
    onSuccess: (created) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.llmProviders }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantProfile }),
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
    <form className={isMobile ? "flex flex-col flex-1 min-h-0" : "flex flex-col"} onSubmit={handleSubmit}>
      {isMobile ? (
        <header className="cowork-mobile-bar border-b border-surface/70">
          <div className="cowork-mobile-bar-left min-w-0">
            <button
              type="button"
              aria-label="닫기"
              onClick={handleClose}
              className="cowork-liquid-glass-btn shrink-0"
            >
              <Icon name="arrow-left" size={18} />
            </button>
            <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal truncate">
              AI 키 연결
            </h2>
          </div>
        </header>
      ) : (
        <header className="px-0 pt-0 pb-3 md:pb-4 flex items-center justify-between gap-4">
          <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal">
            AI 키 연결
          </h2>
          <button
            type="button"
            aria-label="닫기"
            onClick={handleClose}
            className="w-8 h-8 rounded-selector bg-surface-lowered text-quiet hover:bg-surface-hover active:bg-surface-active hover:text-normal inline-flex items-center justify-center shrink-0 transition-colors"
          >
            <Icon name="close" size={16} />
          </button>
        </header>
      )}

      <div className={isMobile ? "flex-1 overflow-y-auto px-5 pt-[72px] pb-6 flex flex-col gap-4" : "px-0 pb-4 md:pb-5 flex flex-col gap-3.5 md:gap-4"}>
        {errorMessage ? (
          <div
            role="alert"
            className="rounded-field bg-danger-quiet border border-danger-quiet px-3 py-2 text-[12.5px] text-danger-on-quiet"
          >
            {errorMessage}
          </div>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-3">
          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">AI 서비스</span>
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
          </label>

          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">키 이름</span>
            <input
              type="text"
              autoFocus={!isMobile}
              placeholder="예: 팀 공용 OpenAI"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="cowork-input h-11 md:h-10"
              required
            />
          </label>
        </div>

        <label className="flex flex-col gap-1.5 min-w-0">
          <span className="text-[13px] font-medium text-normal">API 키</span>
          <div className="flex items-center gap-2">
            <input
              type="password"
              autoComplete="new-password"
              placeholder="API 키 입력"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="cowork-input h-11 md:h-10 font-mono text-[13px] flex-1 min-w-0"
              required
            />
            <button
              type="button"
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
              className="cowork-btn-secondary h-11 md:h-10 px-3 shrink-0 whitespace-nowrap disabled:opacity-55 disabled:cursor-not-allowed"
            >
              {discoverMutation.isPending ? "확인 중..." : "연결 확인 · 모델 불러오기"}
            </button>
          </div>
          <span className="text-[12px] leading-4 text-quiet">
            {discoverStatus
              ? discoverStatus
              : "암호화해 저장하며 이후 힌트만 표시돼요. 키 입력 후 버튼을 눌러 실제 모델 목록을 불러올 수 있어요."}
          </span>
        </label>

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
            <input
              id="llm-model-input"
              type="text"
              aria-label="기본 모델"
              placeholder="예: gemini-2.5-flash 또는 gpt-4.1-mini"
              value={customModel}
              onChange={(e) => setCustomModel(e.target.value)}
              className="cowork-input h-11 md:h-10 text-[13px]"
              required
            />
          )}
        </div>

        {needsBaseUrl ? (
          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">API 주소</span>
            <input
              type="url"
              placeholder="https://openrouter.ai/api/v1"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="cowork-input h-11 md:h-10 font-mono text-[13px]"
              required={providerType === "openai_compatible"}
            />
          </label>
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
          <CoworkToggle
            checked={isDefault}
            ariaLabel="기본 키로 사용"
            onChange={setIsDefault}
          />
        </div>
      </div>

      <footer className={isMobile ? "px-5 pt-3 pb-6 bg-surface border-t border-surface flex items-center justify-between gap-2.5 shrink-0" : "px-0 pt-3.5 pb-0 border-t border-surface flex items-center justify-between gap-4"}>
        <div className="hidden md:flex items-center gap-2.5">
          <CoworkToggle
            checked={isDefault}
            ariaLabel="기본 키로 사용"
            onChange={setIsDefault}
          />
          <span className="text-[13px] font-medium text-normal">기본 키로 사용</span>
        </div>

        <div className="flex flex-1 md:flex-none items-center justify-end gap-2.5 md:gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="cowork-btn-secondary h-11 md:h-9 px-4"
          >
            취소
          </button>
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="flex-1 md:flex-none inline-flex items-center justify-center h-11 md:h-9 px-4 rounded-field bg-brand text-brand-on-loud hover:opacity-90 text-[13px] font-medium transition-opacity disabled:opacity-55 disabled:cursor-not-allowed"
          >
            {createMutation.isPending ? "연결 중..." : "연결"}
          </button>
        </div>
      </footer>
    </form>
  );

  return (
    <ResponsiveFormDialog
      id="cowork-llm-connect-modal"
      open={open}
      label="AI 키 연결"
      onClose={handleClose}
    >
      {content}
    </ResponsiveFormDialog>
  );
}

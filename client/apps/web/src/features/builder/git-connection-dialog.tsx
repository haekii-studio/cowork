import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Callout,
  Field,
  Select,
  Switch,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  CreatedGitConnectionView,
  GitConnectionView,
  GitProvider,
  VerifyGitConnectionResultView,
} from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";

const DEFAULT_BASE_URLS: Record<GitProvider, string> = {
  github: "https://api.github.com",
  gitlab: "https://gitlab.com",
  gitea: "",
};

const PROVIDER_TOKEN_HELP: Record<GitProvider, string> = {
  github: "Fine-grained PAT 권장 (Contents: Read-only)",
  gitlab: "Project/Group Access Token (read_repository)",
  gitea: "Access Token (read:repository)",
};

export interface GitConnectionDialogProps {
  readonly open: boolean;
  readonly editingConnection: GitConnectionView | null;
  readonly onClose: () => void;
  readonly onCreated?: (result: CreatedGitConnectionView) => void;
}

/**
 * GitHub · GitLab · Gitea 1:N 연결 생성/수정 모달입니다 (ADR-0021).
 * 저장 전 `연결 테스트`로 실시간 검증하며, 기존 연결의 Base URL 변경 시 새 토큰 입력을 강제합니다.
 */
export function GitConnectionDialog({
  open,
  editingConnection,
  onClose,
  onCreated,
}: GitConnectionDialogProps) {
  const isEditing = Boolean(editingConnection);
  const queryClient = useQueryClient();
  const toast = useToast();

  const [provider, setProvider] = useState<GitProvider>(editingConnection?.provider ?? "github");
  const [name, setName] = useState(editingConnection?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(editingConnection?.baseUrl ?? DEFAULT_BASE_URLS.github);
  const [token, setToken] = useState("");
  const [allowPrivateNetwork, setAllowPrivateNetwork] = useState(
    editingConnection?.allowPrivateNetwork ?? false,
  );
  const [pollIntervalSeconds, setPollIntervalSeconds] = useState(
    String(editingConnection?.pollIntervalSeconds ?? 300),
  );
  const [verifyResult, setVerifyResult] = useState<VerifyGitConnectionResultView | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const baseUrlChanged = Boolean(
    editingConnection &&
      baseUrl.trim().replace(/\/+$/, "") !== editingConnection.baseUrl.trim().replace(/\/+$/, ""),
  );

  const handleProviderChange = (next: GitProvider) => {
    setProvider(next);
    setVerifyResult(null);
    if (!isEditing) {
      setBaseUrl(DEFAULT_BASE_URLS[next]);
    }
  };

  const verifyMutation = useMutation({
    mutationFn: () => {
      if (!baseUrl.trim()) {
        throw new Error("호스팅 Base URL을 입력해 주세요.");
      }
      if (!token.trim()) {
        throw new Error("연결 테스트에 사용할 읽기 전용 토큰을 입력해 주세요.");
      }
      return fellowApi.builder.sources.verifyConnection({
        provider,
        baseUrl: baseUrl.trim(),
        token: token.trim(),
        allowPrivateNetwork,
      });
    },
    onSuccess: (res) => {
      setFormError(null);
      setVerifyResult(res);
    },
    onError: (err) => {
      setVerifyResult(null);
      setFormError(
        err instanceof ProblemDetailsError
          ? err.message
          : err instanceof Error
            ? err.message
            : "연결 테스트에 실패했어요.",
      );
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const trimmedName = name.trim();
      const trimmedUrl = baseUrl.trim();
      const trimmedToken = token.trim();
      const interval = Number(pollIntervalSeconds);

      if (!trimmedName) throw new Error("연결 이름을 입력해 주세요.");
      if (!trimmedUrl) throw new Error("호스팅 Base URL을 입력해 주세요.");
      if (!isEditing && !trimmedToken) throw new Error("읽기 전용 토큰을 입력해 주세요.");
      if (baseUrlChanged && !trimmedToken) {
        throw new Error("Base URL을 변경할 때는 보안을 위해 새 토큰을 함께 입력해야 합니다.");
      }
      const validInterval = Number.isFinite(interval) && interval >= 60 ? Math.round(interval) : 300;

      if (editingConnection) {
        const updated = await fellowApi.builder.sources.updateConnection(editingConnection.id, {
          name: trimmedName,
          baseUrl: trimmedUrl,
          token: trimmedToken || undefined,
          allowPrivateNetwork,
          pollIntervalSeconds: validInterval,
        });
        return { kind: "updated" as const, updated };
      }
      const created = await fellowApi.builder.sources.createConnection({
        name: trimmedName,
        provider,
        baseUrl: trimmedUrl,
        token: trimmedToken,
        allowPrivateNetwork,
        pollIntervalSeconds: validInterval,
        enabled: true,
      });
      return { kind: "created" as const, created };
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.builderSources });
      if (res.kind === "created") {
        toast.show({
          title: `'${res.created.connection.name}' Git 연결을 추가했어요.`,
          color: "success",
        });
        onCreated?.(res.created);
      } else {
        toast.show({
          title: `'${res.updated.name}' 연결 설정을 저장했어요.`,
          color: "success",
        });
      }
      onClose();
    },
    onError: (err) => {
      setFormError(
        err instanceof ProblemDetailsError
          ? err.message
          : err instanceof Error
            ? err.message
            : "연결을 저장하지 못했어요.",
      );
    },
  });

  return (
    <ResponsiveFormDialog
      id="git-connection-dialog"
      open={open}
      onClose={onClose}
      label={isEditing ? "Git 호스팅 연결 수정" : "Git 호스팅 연결 추가"}
      size="m"
    >
      <div className="flex flex-col gap-1 mb-4">
        <h2 className="text-[17px] font-semibold text-normal m-0">
          {isEditing ? "Git 호스팅 연결 수정" : "Git 호스팅 연결 추가"}
        </h2>
        <p className="text-[12.5px] text-quiet m-0">
          동일 호스팅에도 개인/조직 토큰별로 여러 연결을 추가할 수 있습니다. 토큰은 암호화 저장됩니다.
        </p>
      </div>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setFormError(null);
          saveMutation.mutate();
        }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-[148px_1fr] gap-3">
          <Field label="호스팅" htmlFor="git-conn-provider">
            <Select
              id="git-conn-provider"
              variant="filled"
              size="m"
              disabled={isEditing}
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value as GitProvider)}
            >
              <option value="github">GitHub</option>
              <option value="gitlab">GitLab</option>
              <option value="gitea">Gitea</option>
            </Select>
          </Field>

          <Field label="연결 이름" htmlFor="git-conn-name">
            <TextField
              id="git-conn-name"
              variant="filled"
              size="m"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 우리 조직 GitHub"
              required
            />
          </Field>
        </div>

        <Field
          label="서버 Base URL"
          htmlFor="git-conn-base-url"
          description={
            isEditing && baseUrlChanged
              ? "주의: Base URL이 변경되면 기존 토큰 재사용이 차단됩니다. 새 토큰을 함께 입력해 주세요."
              : "클라우드 또는 사내 셀프호스트 주소를 입력하세요."
          }
        >
          <TextField
            id="git-conn-base-url"
            type="url"
            variant="filled"
            size="m"
            value={baseUrl}
            onChange={(e) => {
              setBaseUrl(e.target.value);
              setVerifyResult(null);
            }}
            placeholder={
              provider === "gitea" ? "https://git.example.com" : DEFAULT_BASE_URLS[provider]
            }
            required
          />
        </Field>

        <Field
          label={isEditing ? "새 읽기 전용 토큰 (변경 시 입력)" : "읽기 전용 토큰"}
          htmlFor="git-conn-token"
          description={
            isEditing && editingConnection?.tokenHint
              ? `현재 저장됨: ${editingConnection.tokenHint} · ${PROVIDER_TOKEN_HELP[provider]}`
              : PROVIDER_TOKEN_HELP[provider]
          }
        >
          <TextField
            id="git-conn-token"
            type="password"
            variant="filled"
            size="m"
            autoComplete="new-password"
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              setVerifyResult(null);
            }}
            placeholder={isEditing ? "변경하지 않으려면 비워 두세요" : "토큰 붙여넣기"}
            required={!isEditing || baseUrlChanged}
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <Field
            label="자동 폴링 주기 (초)"
            htmlFor="git-conn-poll"
            description="기본 300초 (5분). 최소 60초."
          >
            <TextField
              id="git-conn-poll"
              type="number"
              min={60}
              max={86400}
              variant="filled"
              size="m"
              value={pollIntervalSeconds}
              onChange={(e) => setPollIntervalSeconds(e.target.value)}
            />
          </Field>

          <label className="flex items-center justify-between gap-3 h-10 px-3 rounded-field bg-surface-lowered cursor-pointer">
            <span className="text-[12.5px] font-medium text-normal">사설망 허용</span>
            <Switch
              checked={allowPrivateNetwork}
              onChange={(e) => {
                setAllowPrivateNetwork(e.target.checked);
                setVerifyResult(null);
              }}
              aria-label="사설망 허용"
            />
          </label>
        </div>

        {verifyResult ? (
          <Callout color={verifyResult.ok ? "success" : "danger"} size="s">
            <div className="flex items-center gap-2 text-[12.5px]">
              <Icon name={verifyResult.ok ? "check-circle" : "danger"} size={15} />
              {verifyResult.ok ? (
                <span>
                  연결 성공 — 계정{" "}
                  <strong className="font-semibold">{verifyResult.account ?? "확인됨"}</strong>
                  {verifyResult.apiHint ? ` (${verifyResult.apiHint})` : ""}
                </span>
              ) : (
                <span>{verifyResult.errorMessage ?? "호스팅 연결에 실패했어요."}</span>
              )}
            </div>
          </Callout>
        ) : null}

        {formError ? (
          <Callout color="danger" size="s">
            <p className="m-0 text-[12.5px]">{formError}</p>
          </Callout>
        ) : null}

        <div className="pt-3 border-t border-surface flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="outlined"
            size="m"
            loading={verifyMutation.isPending}
            disabled={!token.trim() || !baseUrl.trim() || saveMutation.isPending}
            start={<Icon name="plug" size={14} />}
            onClick={() => verifyMutation.mutate()}
          >
            연결 테스트
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outlined"
              size="m"
              disabled={saveMutation.isPending}
              onClick={onClose}
            >
              취소
            </Button>
            <Button
              type="submit"
              color="brand"
              size="m"
              loading={saveMutation.isPending}
            >
              {isEditing ? "저장" : "연결 추가"}
            </Button>
          </div>
        </div>
      </form>
    </ResponsiveFormDialog>
  );
}

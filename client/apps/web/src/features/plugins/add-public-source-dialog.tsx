import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Callout,
  Field,
  Select,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { PublicPluginSourceView, PublicSourceKind } from "@/shared/api/types";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";

export interface AddPublicSourceDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onAdded?: (source: PublicPluginSourceView) => void;
}

/**
 * 무토큰 공개 Git 저장소 URL 또는 공개 인덱스 저장소를 구독 추가하는 공용 모달입니다 (ADR-0021).
 */
export function AddPublicSourceDialog({
  open,
  onClose,
  onAdded,
}: AddPublicSourceDialogProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [sourceKind, setSourceKind] = useState<PublicSourceKind>("repo");
  const [repoUrl, setRepoUrl] = useState("");
  const [name, setName] = useState("");
  const [gitRef, setGitRef] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const resetAndClose = () => {
    setSourceKind("repo");
    setRepoUrl("");
    setName("");
    setGitRef("");
    setErrorMessage(null);
    onClose();
  };

  const addMutation = useMutation({
    mutationFn: () => {
      const trimmedUrl = repoUrl.trim();
      if (!trimmedUrl) {
        throw new Error("공개 Git 저장소 URL을 입력해 주세요.");
      }
      if (!/^https?:\/\//i.test(trimmedUrl)) {
        throw new Error("http:// 또는 https://로 시작하는 공개 Git URL을 입력해 주세요.");
      }
      return coworkApi.builder.sources.addPublicSource({
        repoUrl: trimmedUrl,
        sourceKind,
        name: name.trim() || undefined,
        gitRef: gitRef.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.builderSources }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedSources }),
      ]);
      toast.show({
        title:
          sourceKind === "index"
            ? `'${res.source.name}' 공개 인덱스 구독을 추가했어요.`
            : `'${res.source.name}' 공개 저장소를 연결했어요.`,
        color: "success",
      });
      onAdded?.(res.source);
      resetAndClose();
    },
    onError: (err) => {
      const msg =
        err instanceof ProblemDetailsError
          ? err.message
          : err instanceof Error
            ? err.message
            : "공개 저장소를 추가하지 못했어요.";
      setErrorMessage(msg);
    },
  });

  return (
    <ResponsiveFormDialog
      id="add-public-source-dialog"
      open={open}
      onClose={resetAndClose}
      label="공개 URL · 인덱스 추가"
      size="m"
    >
      <div className="flex flex-col gap-1 mb-4">
        <h2 className="text-[17px] font-semibold text-normal m-0">
          공개 URL · 인덱스 추가
        </h2>
        <p className="text-[12.5px] text-quiet m-0">
          토큰 없이 공개 Git 저장소를 직접 연결하거나, 여러 플러그인이 담긴 공개 인덱스 저장소를 구독합니다.
        </p>
      </div>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setErrorMessage(null);
          addMutation.mutate();
        }}
      >
        <Field label="소스 유형" htmlFor="public-source-kind">
          <Select
            id="public-source-kind"
            variant="filled"
            size="m"
            value={sourceKind}
            onChange={(e) => setSourceKind(e.target.value as PublicSourceKind)}
          >
            <option value="repo">단일 플러그인 저장소 (.cowork-plugin/plugin.json)</option>
            <option value="index">공개 인덱스 저장소 (.cowork-plugin/marketplace.json)</option>
          </Select>
        </Field>

        <Field
          label="공개 Git 저장소 URL"
          htmlFor="public-source-url"
          description="사설망·메타데이터 IP와 URL 내 자격증명은 보안 가드로 차단됩니다."
        >
          <TextField
            id="public-source-url"
            type="url"
            variant="filled"
            size="m"
            value={repoUrl}
            onChange={(e) => {
              setRepoUrl(e.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            placeholder="https://github.com/org/my-plugin.git"
            required
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="표시 이름 (선택)" htmlFor="public-source-name">
            <TextField
              id="public-source-name"
              variant="filled"
              size="m"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="비우면 저장소 이름 사용"
            />
          </Field>

          <Field label="브랜치 / 태그 (선택)" htmlFor="public-source-ref">
            <TextField
              id="public-source-ref"
              variant="filled"
              size="m"
              value={gitRef}
              onChange={(e) => setGitRef(e.target.value)}
              placeholder="기본 브랜치 (예: main)"
            />
          </Field>
        </div>

        {errorMessage ? (
          <Callout color="danger" size="s">
            <p className="m-0 text-[12.5px]">{errorMessage}</p>
          </Callout>
        ) : null}

        <div className="pt-3 border-t border-surface flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outlined"
            size="m"
            disabled={addMutation.isPending}
            onClick={resetAndClose}
          >
            취소
          </Button>
          <Button
            type="submit"
            color="brand"
            size="m"
            loading={addMutation.isPending}
          >
            추가하고 동기화
          </Button>
        </div>
      </form>
    </ResponsiveFormDialog>
  );
}

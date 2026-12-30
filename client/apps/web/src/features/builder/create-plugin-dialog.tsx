import { useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Callout,
  Field,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AppAuthMode,
  AppCapability,
  CatalogItemType,
  CatalogVisibility,
  OAuthScope,
} from "@/shared/api/types";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { normalizePluginSlug } from "./builder-plugin-helpers";

export type BuilderCreateKind = "app" | "mcp" | "skill";

interface CreatePluginDialogProps {
  open: boolean;
  canCreateApp: boolean;
  canCreateCatalog: boolean;
  onClose: (options?: { navigating?: boolean }) => void;
  onCreated?: (result: { slug: string; itemType: CatalogItemType; title: string }) => void;
}

const CREATE_KIND_META: ReadonlyArray<{
  id: BuilderCreateKind;
  label: string;
  description: string;
  icon: "buildings" | "plug" | "sparkles";
}> = [
  {
    id: "app",
    label: "앱 · 화면",
    description: "UI · OAuth 2.0 SSO · MCP · 스킬 통합 연결",
    icon: "buildings",
  },
  {
    id: "mcp",
    label: "MCP 커넥터",
    description: "원격 도구 서버 연결",
    icon: "plug",
  },
  {
    id: "skill",
    label: "스킬 · 지침",
    description: "에이전트 절차서(SKILL.md)",
    icon: "sparkles",
  },
];

const DEFAULT_OAUTH_SCOPES: OAuthScope[] = ["identity:read", "notifications:write"];
const DEFAULT_SKILL_BODY =
  "# 스킬 개요\n\n이 스킬을 사용할 때 따를 절차와 규칙을 작성해 주세요.\n";

/**
 * 빌더 전용 새 플러그인 생성 모달 (앱 · MCP 커넥터 · 스킬 3종 통합).
 */
export function CreatePluginDialog({
  open,
  canCreateApp,
  canCreateCatalog,
  onClose,
  onCreated,
}: CreatePluginDialogProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const defaultKind: BuilderCreateKind = canCreateApp
    ? "app"
    : canCreateCatalog
      ? "mcp"
      : "skill";

  const [kind, setKind] = useState<BuilderCreateKind>(defaultKind);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<CatalogVisibility>("org_private");
  const [tagsText, setTagsText] = useState("");

  // 앱 · 화면 전용 필드
  const [launchUrl, setLaunchUrl] = useState("");
  const [adminUrl, setAdminUrl] = useState("");
  const [appMcpUrl, setAppMcpUrl] = useState("");
  const [authMode, setAuthMode] = useState<AppAuthMode>("oauth");
  const [useMicrophone, setUseMicrophone] = useState(false);
  const [includeSkill, setIncludeSkill] = useState(false);
  const [installForOrg, setInstallForOrg] = useState(true);

  // MCP 커넥터 전용 필드
  const [transport, setTransport] = useState<"http" | "sse">("http");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [envKeysText, setEnvKeysText] = useState("");

  // 스킬 전용 필드 (앱 통합 스킬 초안 겸용)
  const [skillBody, setSkillBody] = useState(DEFAULT_SKILL_BODY);

  const [formError, setFormError] = useState<string | null>(null);
  const navigatingRef = useRef(false);
  const [createdResult, setCreatedResult] = useState<{
    slug: string;
    itemType: CatalogItemType;
    title: string;
    oauthCredentials: { clientId: string; clientSecret: string } | null;
  } | null>(null);

  const resetForm = () => {
    setKind(defaultKind);
    setTitle("");
    setSlug("");
    setSlugEdited(false);
    setDescription("");
    setVisibility("org_private");
    setTagsText("");
    setLaunchUrl("");
    setAdminUrl("");
    setAppMcpUrl("");
    setAuthMode("oauth");
    setUseMicrophone(false);
    setIncludeSkill(false);
    setInstallForOrg(true);
    setTransport("http");
    setEndpointUrl("");
    setEnvKeysText("");
    setSkillBody(DEFAULT_SKILL_BODY);
    setFormError(null);
    setCreatedResult(null);
  };

  const handleClose = () => {
    const navigating = navigatingRef.current;
    navigatingRef.current = false;
    resetForm();
    onClose(navigating ? { navigating: true } : undefined);
  };

  const handleNavigateDetail = () => {
    navigatingRef.current = true;
    resetForm();
    onClose({ navigating: true });
  };

  const invalidateCaches = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.adminNavApps }),
      queryClient.invalidateQueries({ queryKey: ["catalog"] }),
    ]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const cleanSlug = normalizePluginSlug(slug || title);
      const cleanTitle = title.trim();
      const cleanDesc = description.trim();
      const tags = tagsText
        .split(",")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);

      if (!cleanTitle || !cleanSlug || !cleanDesc) {
        throw new Error("이름, 슬러그, 한 줄 소개를 모두 입력해 주세요.");
      }

      if (kind === "app") {
        if (!launchUrl.trim()) {
          throw new Error("실행 URL을 입력해 주세요.");
        }
        const capabilities: AppCapability[] = ["ui"];
        if (appMcpUrl.trim()) capabilities.push("mcp");
        if (includeSkill) capabilities.push("skill");

        const res = await coworkApi.apps.register({
          slug: cleanSlug,
          title: cleanTitle,
          description: cleanDesc,
          visibility,
          tags,
          launchUrl: launchUrl.trim(),
          adminUrl: adminUrl.trim() ? adminUrl.trim() : null,
          mcpUrl: appMcpUrl.trim() ? appMcpUrl.trim() : null,
          authMode,
          requestedScopes: authMode === "oauth" ? DEFAULT_OAUTH_SCOPES : [],
          browserPermissions: useMicrophone ? ["microphone"] : [],
          capabilities,
          contentBody: includeSkill ? skillBody : undefined,
          installForOrg,
          pinned: installForOrg,
        });
        return {
          slug: res.app.slug,
          itemType: "app" as CatalogItemType,
          title: res.app.title,
          oauthCredentials: res.oauthCredentials,
        };
      }

      if (kind === "mcp") {
        if (!endpointUrl.trim()) {
          throw new Error("MCP 엔드포인트 URL을 입력해 주세요.");
        }
        const envKeys = envKeysText
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
        const res = await coworkApi.catalog.create({
          itemType: "mcp",
          slug: cleanSlug,
          title: cleanTitle,
          description: cleanDesc,
          visibility,
          runtime: "assistant",
          tags,
          spec: {
            transport,
            url: endpointUrl.trim(),
            ...(envKeys.length > 0 ? { env: envKeys } : {}),
          },
        });
        return {
          slug: res.item.slug,
          itemType: "mcp" as CatalogItemType,
          title: res.item.title,
          oauthCredentials: null,
        };
      }

      const res = await coworkApi.catalog.create({
        itemType: "skill",
        slug: cleanSlug,
        title: cleanTitle,
        description: cleanDesc,
        visibility,
        runtime: "universal",
        tags,
        contentBody: skillBody,
      });
      return {
        slug: res.item.slug,
        itemType: "skill" as CatalogItemType,
        title: res.item.title,
        oauthCredentials: null,
      };
    },
    onSuccess: (result) => {
      void invalidateCaches();
      setCreatedResult(result);
      toast.show({
        title: `'${result.title}' 플러그인을 만들었어요.`,
        color: "success",
      });
      onCreated?.({
        slug: result.slug,
        itemType: result.itemType,
        title: result.title,
      });
    },
    onError: (err) => {
      setFormError(
        err instanceof ProblemDetailsError
          ? err.message
          : err instanceof Error
            ? err.message
            : "플러그인 생성에 실패했어요.",
      );
    },
  });

  const handleTitleChange = (value: string) => {
    setTitle(value);
    if (!slugEdited) {
      setSlug(normalizePluginSlug(value));
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    createMutation.mutate();
  };

  const selectedAllowed = kind === "app" ? canCreateApp : canCreateCatalog;

  return (
    <ResponsiveFormDialog
      id="builder-create-plugin-dialog"
      open={open}
      size="l"
      label="새 플러그인 만들기"
      onClose={handleClose}
    >
      {createdResult ? (
        <div className="p-5 md:p-6 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal m-0">
              플러그인 생성 완료
            </h2>
            <Button
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={handleClose}
              className="w-8 h-8 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

          <Callout color="success" size="s">
            <p className="m-0 text-[13px]">
              <strong>{createdResult.title}</strong> 플러그인이 준비되었어요. 상세 설정에서 구성
              요소와 에이전트 연결을 마무리해 보세요.
            </p>
          </Callout>

          {createdResult.oauthCredentials ? (
            <div className="flex flex-col gap-2">
              <p className="text-[12.5px] text-quiet m-0">
                Client Secret은 보안을 위해 지금 1회만 표시됩니다. 서버 환경 변수에 저장해 주세요.
              </p>
              <CodeSnippet
                title="OAuth 2.0 자격 증명"
                code={`COWORK_OAUTH_CLIENT_ID=${createdResult.oauthCredentials.clientId}\nCOWORK_OAUTH_CLIENT_SECRET=${createdResult.oauthCredentials.clientSecret}`}
              />
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="outlined" size="m" onClick={handleClose}>
              닫기
            </Button>
            <Button
              color="brand"
              size="m"
              render={
                <Link
                  to="/builder/plugins/$slug"
                  params={{ slug: createdResult.slug }}
                  search={{ itemType: createdResult.itemType, tab: "components" }}
                  onClick={handleNavigateDetail}
                />
              }
            >
              상세 설정 열기
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="p-5 md:p-6 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal m-0">
                새 플러그인 만들기
              </h2>
              <p className="text-[12.5px] text-quiet m-0 mt-1">
                유형을 고른 뒤 기본 정보와 연결 방식을 입력해 주세요.
              </p>
            </div>
            <Button
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={handleClose}
              className="w-8 h-8 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

          {/* 3종 유형 선택 (SegmentedControl) */}
          <div className="flex flex-col gap-1.5">
            <SegmentedControl
              label="플러그인 유형"
              size="m"
              fit="equal"
              value={kind}
              onValueChange={(value) => {
                setKind(value as BuilderCreateKind);
                setFormError(null);
              }}
              options={CREATE_KIND_META.map((item) => ({
                value: item.id,
                label: item.label,
              }))}
            />
            <p className="text-[12px] text-quiet m-0 px-0.5">
              {CREATE_KIND_META.find((item) => item.id === kind)?.description}
            </p>
          </div>

          {!selectedAllowed ? (
            <Callout color="warning" size="s">
              <p className="m-0 text-[12.5px]">
                {kind === "app"
                  ? "앱 · 화면 등록에는 관리자 승인 권한(apps.approve)이 필요해요."
                  : "MCP · 스킬 생성 권한이 제한되어 있어요."}
              </p>
            </Callout>
          ) : null}

          {formError ? (
            <Callout color="danger" size="s" role="alert">
              <p className="m-0 text-[12.5px]">{formError}</p>
            </Callout>
          ) : null}

          {/* 공통 필드 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="이름" required>
              <TextField
                type="text"
                variant="filled"
                size="m"
                value={title}
                onChange={(e) => handleTitleChange(e.target.value)}
                placeholder={
                  kind === "app"
                    ? "예: 근태 관리"
                    : kind === "mcp"
                      ? "예: 이슈 트래커"
                      : "예: PR 리뷰 지침"
                }
              />
            </Field>

            <Field label="슬러그" required>
              <TextField
                type="text"
                variant="filled"
                size="m"
                value={slug}
                onChange={(e) => {
                  setSlugEdited(true);
                  setSlug(normalizePluginSlug(e.target.value));
                }}
                placeholder="예: issue-tracker"
                className="font-mono text-[13px]"
              />
            </Field>
          </div>

          <Field label="한 줄 소개" required>
            <TextField
              type="text"
              variant="filled"
              size="m"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="이 플러그인이 하는 일을 짧게 적어 주세요."
            />
          </Field>

          {/* 유형별 필드 */}
          {kind === "app" ? (
            <div className="flex flex-col gap-3">
              <Field label="실행 URL" required>
                <TextField
                  type="url"
                  variant="filled"
                  size="m"
                  value={launchUrl}
                  onChange={(e) => setLaunchUrl(e.target.value)}
                  placeholder="https://app.example.com"
                  className="font-mono text-[13px]"
                />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="관리 URL (선택)">
                  <TextField
                    type="url"
                    variant="filled"
                    size="m"
                    value={adminUrl}
                    onChange={(e) => setAdminUrl(e.target.value)}
                    placeholder="https://app.example.com/admin"
                    className="font-mono text-[12.5px]"
                  />
                </Field>

                <Field label="원격 MCP URL (선택)">
                  <TextField
                    type="url"
                    variant="filled"
                    size="m"
                    value={appMcpUrl}
                    onChange={(e) => setAppMcpUrl(e.target.value)}
                    placeholder="https://app.example.com/mcp"
                    className="font-mono text-[12.5px]"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <Field label="인증 방식">
                  <Select
                    variant="filled"
                    size="m"
                    value={authMode}
                    onChange={(e) => setAuthMode(e.target.value as AppAuthMode)}
                  >
                    <option value="oauth">OAuth 2.0 SSO (계정 연동)</option>
                    <option value="none">무인증 (단순 화면)</option>
                  </Select>
                </Field>

                <label className="inline-flex items-center gap-2 h-10 text-[12.5px] text-normal cursor-pointer">
                  <Switch
                    size="s"
                    checked={installForOrg}
                    onChange={(e) => setInstallForOrg(e.target.checked)}
                    aria-label="생성 즉시 워크스페이스에 설치"
                  />
                  <span>생성 즉시 워크스페이스에 설치</span>
                </label>
              </div>

              <label className="rounded-field bg-surface-lowered/70 p-3 flex items-center justify-between gap-3 cursor-pointer">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-normal m-0">마이크 사용</p>
                  <p className="text-[12px] text-quiet m-0 mt-0.5">
                    앱 화면에서 음성을 녹음해야 할 때만 켜 주세요.
                  </p>
                </div>
                <Switch
                  size="s"
                  checked={useMicrophone}
                  onChange={(e) => setUseMicrophone(e.target.checked)}
                  aria-label="마이크 사용"
                />
              </label>

              <div className="rounded-field bg-surface-lowered/70 p-3 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-normal m-0">
                      스킬 · 지식 (SKILL.md) 포함
                    </p>
                    <p className="text-[12px] text-quiet m-0 mt-0.5">
                      에이전트가 따를 절차서와 참고 파일을 이 앱 플러그인 안에 함께 담습니다.
                    </p>
                  </div>
                  <Switch
                    size="s"
                    checked={includeSkill}
                    onChange={(e) => setIncludeSkill(e.target.checked)}
                    aria-label="스킬 · 지식 포함"
                  />
                </div>

                {includeSkill ? (
                  <Field label="SKILL.md 초안">
                    <Textarea
                      variant="outlined"
                      size="m"
                      resize="vertical"
                      rows={5}
                      value={skillBody}
                      onChange={(e) => setSkillBody(e.target.value)}
                      className="font-mono text-[12.5px] leading-[1.6]"
                    />
                  </Field>
                ) : null}
              </div>
            </div>
          ) : null}

          {kind === "mcp" ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-3">
                <Field label="전송 방식">
                  <Select
                    variant="filled"
                    size="m"
                    value={transport}
                    onChange={(e) => setTransport(e.target.value as "http" | "sse")}
                  >
                    <option value="http">HTTP (Streamable)</option>
                    <option value="sse">SSE</option>
                  </Select>
                </Field>

                <Field label="MCP 엔드포인트 URL" required>
                  <TextField
                    type="url"
                    variant="filled"
                    size="m"
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder="https://mcp.example.com"
                    className="font-mono text-[13px]"
                  />
                </Field>
              </div>

              <Field label="필요 환경 변수 키 (쉼표로 구분)">
                <TextField
                  type="text"
                  variant="filled"
                  size="m"
                  value={envKeysText}
                  onChange={(e) => setEnvKeysText(e.target.value)}
                  placeholder="예: SERVICE_API_TOKEN, SERVICE_BASE_URL"
                  className="font-mono text-[12.5px]"
                />
              </Field>
            </div>
          ) : null}

          {kind === "skill" ? (
            <Field label="SKILL.md 초안">
              <Textarea
                variant="filled"
                size="m"
                resize="vertical"
                rows={6}
                value={skillBody}
                onChange={(e) => setSkillBody(e.target.value)}
                className="font-mono text-[12.5px] leading-[1.6]"
              />
            </Field>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="공개 범위">
              <Select
                variant="filled"
                size="m"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as CatalogVisibility)}
              >
                <option value="org_private">워크스페이스 전용</option>
                <option value="public">공개</option>
              </Select>
            </Field>

            <Field label="태그 (쉼표로 구분)">
              <TextField
                type="text"
                variant="filled"
                size="m"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="예: docs, release, ops"
              />
            </Field>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="outlined" size="m" onClick={handleClose}>
              취소
            </Button>
            <Button
              type="submit"
              color="brand"
              size="m"
              loading={createMutation.isPending}
              disabled={!selectedAllowed}
            >
              플러그인 만들기
            </Button>
          </div>
        </form>
      )}
    </ResponsiveFormDialog>
  );
}

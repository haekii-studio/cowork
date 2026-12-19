import { useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  FieldGroup,
  ModalDialog,
  SegmentedControl,
  Select,
  Spinner,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import { ChatMarkdown } from "@/features/assistant/chat-markdown";
import {
  SkillFolderPicker,
  type SelectedSkillUploadFile,
} from "@/features/catalog/skill-folder-picker";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { CatalogItemType, CatalogRuntime } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Page } from "@/shared/ui/layout/page";
import {
  CatalogTypeBadge,
  OntologyStatusBadge,
  RuntimeBadge,
  VisibilityBadge,
} from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/catalog/$itemType/$slug")({
  component: CatalogDetailPage,
});

function suggestNextVersion(current: string): string {
  const parts = current.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return `${parts[0]}.${parts[1]}.${parts[2]! + 1}`;
  }
  return `${current}.1`;
}

function CatalogDetailPage() {
  const { itemType, slug } = Route.useParams();
  const parsedType = itemType as CatalogItemType;
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [docViewMode, setDocViewMode] = useState<"rendered" | "raw">("rendered");
  const publishDialogRef = useRef<HTMLDialogElement>(null);

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [nextVersion, setNextVersion] = useState("");
  const [changelog, setChangelog] = useState("");
  const [draftRuntime, setDraftRuntime] = useState<CatalogRuntime>("universal");
  const [draftBody, setDraftBody] = useState("");
  const [draftFiles, setDraftFiles] = useState<SelectedSkillUploadFile[]>([]);
  const [publishError, setPublishError] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: denQueryKeys.catalogDetail(parsedType, slug),
    queryFn: () => denApi.catalog.get(parsedType, slug),
  });

  const revisionsQuery = useQuery({
    queryKey: denQueryKeys.catalogRevisions(parsedType, slug),
    queryFn: () => denApi.catalog.listRevisions(parsedType, slug),
    enabled: parsedType === "guide" || parsedType === "skill",
  });

  const fileQuery = useQuery({
    queryKey: denQueryKeys.catalogSkillFile(slug, selectedFilePath ?? ""),
    queryFn: () => denApi.catalog.getSkillFile(slug, selectedFilePath!),
    enabled: parsedType === "skill" && selectedFilePath !== null,
  });

  const approveMutation = useMutation({
    mutationFn: () => denApi.catalog.update(parsedType, slug, { status: "verified" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.show({ title: "항목을 승인했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "승인 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const publishMutation = useMutation({
    mutationFn: (payload: {
      version: string;
      changelog: string;
      runtime: CatalogRuntime;
      contentBody: string;
      files?: SelectedSkillUploadFile[];
    }) =>
      denApi.catalog.publishRevision(parsedType, slug, {
        version: payload.version,
        changelog: payload.changelog,
        runtime: payload.runtime,
        contentBody: payload.contentBody,
        files:
          payload.files && payload.files.length > 0
            ? payload.files.map((f) => ({
                relPath: f.relPath,
                content: f.content,
                contentBase64: f.contentBase64,
                mimeType: f.mimeType,
                isBinary: f.isBinary,
                executable: f.executable,
              }))
            : undefined,
        status: "verified",
      }),
    onSuccess: (rev) => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      publishDialogRef.current?.close();
      setPublishError(null);
      toast.show({
        title: `새 버전 v${rev.version}을 발행했습니다.`,
        description: "이 규칙을 추적 중인 프로젝트 검진 시 업데이트가 제안됩니다.",
        color: "success",
      });
    },
    onError: (err) => {
      setPublishError(
        err instanceof ProblemDetailsError ? err.message : "새 버전 발행에 실패했습니다.",
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => denApi.catalog.remove(parsedType, slug),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setDeleteDialogOpen(false);
      toast.show({ title: "항목을 삭제했습니다.", color: "neutral" });
      await navigate({ to: "/catalog" });
    },
    onError: (err) => {
      toast.show({
        title: "삭제 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const item = detailQuery.data;
  const revisions = revisionsQuery.data ?? [];
  const canPublishRevision = isAdmin && (parsedType === "guide" || parsedType === "skill");

  const openPublishModal = () => {
    if (!item) return;
    setNextVersion(suggestNextVersion(item.version));
    setChangelog("");
    setDraftRuntime(item.runtime);
    setDraftBody(item.contentBody ?? "");
    setDraftFiles([]);
    setPublishError(null);
    publishDialogRef.current?.showModal();
  };

  const handlePublishSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPublishError(null);
    publishMutation.mutate({
      version: nextVersion.trim(),
      changelog: changelog.trim(),
      runtime: draftRuntime,
      contentBody: draftBody,
      files: parsedType === "skill" && draftFiles.length > 0 ? draftFiles : undefined,
    });
  };

  const targetPathHint =
    item?.itemType === "guide"
      ? `docs/guides/${item.slug}.md`
      : item?.itemType === "skill"
        ? `.agents/skills/${item.slug}/SKILL.md`
        : null;

  return (
    <Page
      crumbs={[
        { label: "마켓스토어", to: "/catalog" },
        { label: item?.title ?? slug },
      ]}
      actions={
        item ? (
          <>
            {canPublishRevision ? (
              <Button
                color="brand"
                variant="accent"
                size="s"
                start={<Icon name="upload" size={14} />}
                onClick={openPublishModal}
              >
                새 버전 발행
              </Button>
            ) : null}
            {isAdmin && item.status !== "verified" ? (
              <Button
                color="success"
                variant="accent"
                size="s"
                start={<Icon name="check-circle" size={15} />}
                loading={approveMutation.isPending}
                onClick={() => approveMutation.mutate()}
              >
                승인
              </Button>
            ) : null}
            {isAdmin ? (
              <Button
                color="danger"
                variant="outlined"
                size="s"
                start={<Icon name="trash" size={14} />}
                onClick={() => setDeleteDialogOpen(true)}
              >
                삭제
              </Button>
            ) : null}
          </>
        ) : null
      }
      views={
        item ? (
          <div className="den-row">
            <CatalogTypeBadge itemType={item.itemType} />
            <RuntimeBadge runtime={item.runtime} />
            <VisibilityBadge visibility={item.visibility} />
            <OntologyStatusBadge status={item.status} />
            <span className="den-mono den-muted">{item.canonicalKey}</span>
            {targetPathHint ? (
              <Badge color="neutral" variant="outlined" size="xs">
                {targetPathHint}
              </Badge>
            ) : null}
          </div>
        ) : null
      }
      tools={item ? <span className="den-mono den-muted">v{item.version}</span> : null}
    >
      {detailQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "64px 0" }}>
          <Spinner label="항목 상세 불러오는 중" />
        </div>
      ) : !item ? (
        <DenEmptyState
          kind="not-found"
          title="항목을 찾을 수 없습니다"
          description="요청한 가이드, 스킬 또는 도구가 존재하지 않거나 삭제되었습니다."
          actions={
            <Button
              render={<Link to="/catalog" />}
              variant="outlined"
              start={<Icon name="arrow-left" size={15} />}
            >
              마켓스토어로 돌아가기
            </Button>
          }
        />
      ) : (
        <div className="den-stack-m">
          <p className="den-page-caption">{item.description}</p>

          {item.refs.length > 0 ? (
            <Card variant="outlined" size="m" header={<strong>연결된 회사 지식</strong>}>
              <div className="den-row">
                {item.refs.map((ref) => (
                  <Link
                    key={`${ref.targetEntityKey}-${ref.refField}`}
                    to="/ontology/$entityKey"
                    params={{ entityKey: ref.targetEntityKey }}
                  >
                    <Badge color="brand" variant="outlined" size="m">
                      {ref.targetEntityKey} ({ref.refField})
                    </Badge>
                  </Link>
                ))}
              </div>
            </Card>
          ) : null}

          {item.itemType === "guide" ? (
            <Card
              variant="outlined"
              size="m"
              header={
                <div className="den-row-between">
                  <strong>가이드 본문 ({targetPathHint})</strong>
                  <SegmentedControl
                    label="가이드 보기 형식"
                    size="xs"
                    fit="content"
                    value={docViewMode}
                    onValueChange={(next) => setDocViewMode(next as "rendered" | "raw")}
                    options={[
                      { value: "rendered", label: "문서 보기" },
                      { value: "raw", label: "마크다운 원문" },
                    ]}
                  />
                </div>
              }
            >
              {!item.contentBody ? (
                <div className="den-muted">(본문 없음)</div>
              ) : docViewMode === "rendered" ? (
                <div className="den-doc-markdown">
                  <ChatMarkdown content={item.contentBody} />
                </div>
              ) : (
                <pre className="den-code">{item.contentBody}</pre>
              )}
            </Card>
          ) : null}

          {item.itemType === "skill" ? (
            <div className="den-stack-m">
              <Card
                variant="outlined"
                size="m"
                header={
                  <div className="den-row-between">
                    <strong>SKILL.md 본문</strong>
                    <SegmentedControl
                      label="SKILL.md 보기 형식"
                      size="xs"
                      fit="content"
                      value={docViewMode}
                      onValueChange={(next) => setDocViewMode(next as "rendered" | "raw")}
                      options={[
                        { value: "rendered", label: "문서 보기" },
                        { value: "raw", label: "마크다운 원문" },
                      ]}
                    />
                  </div>
                }
              >
                {!item.contentBody ? (
                  <div className="den-muted">(본문 없음)</div>
                ) : docViewMode === "rendered" ? (
                  <div className="den-doc-markdown">
                    <ChatMarkdown content={item.contentBody} />
                  </div>
                ) : (
                  <pre className="den-code">{item.contentBody}</pre>
                )}
              </Card>

              {item.files.length > 0 ? (
                <Card
                  variant="outlined"
                  size="m"
                  header={<strong>하위 첨부 파일 (CAS 스토리지 · {item.files.length}건)</strong>}
                >
                  <div className="den-stack-m">
                    <div className="den-row" style={{ flexWrap: "wrap" }}>
                      {item.files.map((f) => (
                        <Button
                          key={f.relPath}
                          size="s"
                          variant={selectedFilePath === f.relPath ? "accent" : "outlined"}
                          color={selectedFilePath === f.relPath ? "brand" : "neutral"}
                          start={<Icon name={f.isBinary ? "image" : "document"} size={14} />}
                          onClick={() => setSelectedFilePath(f.relPath)}
                        >
                          {f.relPath}{" "}
                          {f.isBinary
                            ? `(${Math.max(1, Math.round(f.sizeBytes / 1024))}KB)`
                            : `(${f.lineCount}줄)`}
                          {f.executable ? " +x" : ""}
                        </Button>
                      ))}
                    </div>
                    {fileQuery.isLoading ? (
                      <Spinner size="s" label="첨부 파일 불러오는 중" />
                    ) : fileQuery.data ? (
                      <div className="den-stack-xs">
                        <div className="den-row-between">
                          <div className="den-row" style={{ gap: "6px" }}>
                            <span className="den-mono">{fileQuery.data.relPath}</span>
                            <Badge color="neutral" variant="outlined" size="xs">
                              {fileQuery.data.mimeType}
                            </Badge>
                            {fileQuery.data.executable ? (
                              <Badge color="warning" variant="outlined" size="xs">
                                실행 가능 (+x)
                              </Badge>
                            ) : null}
                          </div>
                          <Button
                            href={fileQuery.data.downloadUrl}
                            linkProps={{ download: true }}
                            size="xs"
                            variant="outlined"
                            start={<Icon name="download" size={13} />}
                          >
                            원본 다운로드
                          </Button>
                        </div>
                        {fileQuery.data.isBinary ? (
                          fileQuery.data.mimeType.startsWith("image/") &&
                          fileQuery.data.mimeType !== "image/svg+xml" ? (
                            <div
                              style={{
                                padding: "var(--hkui-sys-space-m)",
                                border: "1px solid var(--hkui-sys-color-surface-border)",
                                borderRadius: "var(--hkui-sys-radius-m)",
                                textAlign: "center",
                              }}
                            >
                              <img
                                src={fileQuery.data.downloadUrl}
                                alt={fileQuery.data.relPath}
                                style={{ maxWidth: "100%", maxHeight: "360px", objectFit: "contain" }}
                              />
                            </div>
                          ) : (
                            <Callout color="neutral" size="s">
                              <p>
                                바이너리 파일 ({fileQuery.data.mimeType} ·{" "}
                                {fileQuery.data.sizeBytes.toLocaleString()} bytes)입니다. 우측 상단{" "}
                                <strong>원본 다운로드</strong> 버튼으로 내려받을 수 있습니다.
                              </p>
                            </Callout>
                          )
                        ) : (
                          <pre className="den-code">{fileQuery.data.content ?? ""}</pre>
                        )}
                      </div>
                    ) : null}
                  </div>
                </Card>
              ) : null}
            </div>
          ) : null}

          {item.itemType === "mcp" ? (
            <Card
              variant="outlined"
              size="m"
              header={<strong>승인 MCP 연결 명세 (실물 시크릿 제외)</strong>}
            >
              <pre className="den-code">{JSON.stringify(item.spec, null, 2)}</pre>
            </Card>
          ) : null}

          {item.itemType === "bundle" ? (
            <Card variant="outlined" size="m" header={<strong>번들 포함 구성품</strong>}>
              {item.bundleMembers.length === 0 ? (
                <div className="den-muted">연결된 하위 가이드·스킬·MCP가 없습니다.</div>
              ) : (
                <div className="den-row">
                  {item.bundleMembers.map((m) => (
                    <Link
                      key={m.id}
                      to="/catalog/$itemType/$slug"
                      params={{ itemType: m.itemType, slug: m.slug }}
                    >
                      <Badge color="brand" variant="filled-outlined" size="m">
                        {m.canonicalKey} — {m.title}
                      </Badge>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          {parsedType === "guide" || parsedType === "skill" ? (
            <Card
              variant="outlined"
              size="m"
              header={
                <div className="den-row-between">
                  <strong>버전 이력 ({revisions.length})</strong>
                  <span className="den-muted">프로젝트별 3-way 병합 및 업데이트 기준 스냅샷</span>
                </div>
              }
            >
              {revisions.length === 0 ? (
                <div className="den-muted">
                  아직 기록된 스냅샷이 없습니다. 새 버전을 발행하거나 프로젝트가 처음 가져가면
                  자동 기록됩니다.
                </div>
              ) : (
                <div className="den-stack-xs">
                  {revisions.map((rev) => (
                    <div
                      key={rev.id}
                      className="den-row-between"
                      style={{
                        padding: "var(--hkui-sys-space-xs) 0",
                        borderBottom: "1px solid var(--hkui-sys-color-surface-border)",
                      }}
                    >
                      <div className="den-stack-2xs">
                        <div className="den-row">
                          <Badge color="brand" variant="filled-outlined" size="xs">
                            v{rev.version}
                          </Badge>
                          <span style={{ fontWeight: 500 }}>
                            {rev.changelog || "변경 요약 없음"}
                          </span>
                        </div>
                        <span className="den-mono den-muted" style={{ fontSize: "11px" }}>
                          {rev.contentHash.slice(0, 20)}...
                        </span>
                      </div>
                      <span className="den-muted" style={{ fontSize: "12px" }}>
                        {new Date(rev.createdAt).toLocaleString("ko-KR")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          {canPublishRevision ? (
            <ModalDialog
              id="publish-revision-dialog"
              ref={publishDialogRef}
              size="l"
              label="새 버전 발행"
            >
              <form className="den-dialog-content" onSubmit={handlePublishSubmit}>
                <h2 className="den-dialog-title">새 버전 발행 ({item.canonicalKey})</h2>
                {publishError ? (
                  <Callout color="danger" size="s" role="alert">
                    <p>{publishError}</p>
                  </Callout>
                ) : null}
                <FieldGroup>
                  <Field label="새 버전 번호" description={`현재 버전: v${item.version}`} required>
                    <TextField
                      value={nextVersion}
                      onChange={(e) => setNextVersion(e.target.value)}
                      placeholder="예: 0.2.0"
                      required
                    />
                  </Field>
                  <Field
                    label="변경 요약 (Changelog)"
                    description="프로젝트 검진 시 업데이트 이유로 표시됩니다."
                    required
                  >
                    <TextField
                      value={changelog}
                      onChange={(e) => setChangelog(e.target.value)}
                      placeholder="예: 계층별 한국어 주석 작성 기준 추가"
                      required
                    />
                  </Field>
                  <Field label="실행 환경" required>
                    <Select
                      value={draftRuntime}
                      onChange={(e) => setDraftRuntime(e.target.value as CatalogRuntime)}
                    >
                      <option value="workspace">코딩 에이전트용 (프로젝트 Git 설치)</option>
                      <option value="assistant">웹 AI 비서용 (전 직원)</option>
                      <option value="universal">공통 (웹 AI 비서 + 코딩 에이전트)</option>
                    </Select>
                  </Field>
                  {parsedType === "skill" ? (
                    <Field
                      label="하위 첨부 파일 교체 (선택)"
                      description={`새 폴더·파일을 선택하지 않으면 기존 첨부 파일 ${item.files.length}건이 그대로 유지됩니다.`}
                    >
                      <SkillFolderPicker
                        files={draftFiles}
                        onChange={setDraftFiles}
                        onSkillMdDetected={(content) => setDraftBody(content)}
                        hint="폴더를 통째로 올리면 SKILL.md 본문과 하위 파일 전체가 새 버전 스냅샷으로 갱신됩니다."
                      />
                    </Field>
                  ) : null}
                  <Field label="본문 마크다운" required>
                    <Textarea
                      rows={12}
                      resize="vertical"
                      value={draftBody}
                      onChange={(e) => setDraftBody(e.target.value)}
                      className="den-mono"
                    />
                  </Field>
                </FieldGroup>
                <div className="den-row" style={{ justifyContent: "flex-end" }}>
                  <Button
                    type="button"
                    variant="outlined"
                    onClick={() => publishDialogRef.current?.close()}
                  >
                    취소
                  </Button>
                  <Button
                    type="submit"
                    color="brand"
                    variant="accent"
                    loading={publishMutation.isPending}
                  >
                    v{nextVersion || "?"} 발행
                  </Button>
                </div>
              </form>
            </ModalDialog>
          ) : null}

          {isAdmin ? (
            <ConfirmAlertDialog
              id="delete-catalog-dialog"
              open={deleteDialogOpen}
              title="카탈로그 항목을 삭제할까요?"
              description={
                <>
                  <code className="den-mono">{item.canonicalKey}</code> 항목을 마켓스토어에서
                  삭제합니다.
                </>
              }
              confirmLabel="삭제"
              loading={deleteMutation.isPending}
              onCancel={() => setDeleteDialogOpen(false)}
              onConfirm={() => deleteMutation.mutate()}
            />
          ) : null}
        </div>
      )}
    </Page>
  );
}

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
  Spinner,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { Icon } from "@haekii-studio/ui-react/icons";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { CatalogItemType } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Page } from "@/shared/ui/layout/page";
import {
  CatalogTypeBadge,
  OntologyStatusBadge,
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
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const publishDialogRef = useRef<HTMLDialogElement>(null);

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [nextVersion, setNextVersion] = useState("");
  const [changelog, setChangelog] = useState("");
  const [draftBody, setDraftBody] = useState("");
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
    mutationFn: (payload: { version: string; changelog: string; contentBody: string }) =>
      denApi.catalog.publishRevision(parsedType, slug, {
        ...payload,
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
      deleteDialogRef.current?.close();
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
    setDraftBody(item.contentBody ?? "");
    setPublishError(null);
    publishDialogRef.current?.showModal();
  };

  const handlePublishSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPublishError(null);
    publishMutation.mutate({
      version: nextVersion.trim(),
      changelog: changelog.trim(),
      contentBody: draftBody,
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
                onClick={() => deleteDialogRef.current?.showModal()}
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
            <Link to="/catalog">
              <Button variant="outlined" start={<Icon name="arrow-left" size={15} />}>
                마켓스토어로 돌아가기
              </Button>
            </Link>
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
                  <span className="den-mono den-muted">v{item.version}</span>
                </div>
              }
            >
              <pre className="den-code">{item.contentBody ?? "(본문 없음)"}</pre>
            </Card>
          ) : null}

          {item.itemType === "skill" ? (
            <div className="den-stack-m">
              <Card variant="outlined" size="m" header={<strong>SKILL.md 본문</strong>}>
                <pre className="den-code">{item.contentBody ?? "(본문 없음)"}</pre>
              </Card>

              {item.files.length > 0 ? (
                <Card
                  variant="outlined"
                  size="m"
                  header={<strong>하위 참조 문서 (점진적 공개 파일 {item.files.length}건)</strong>}
                >
                  <div className="den-stack-m">
                    <div className="den-row">
                      {item.files.map((f) => (
                        <Button
                          key={f.relPath}
                          size="s"
                          variant={selectedFilePath === f.relPath ? "accent" : "outlined"}
                          color={selectedFilePath === f.relPath ? "brand" : "neutral"}
                          start={<Icon name="document" size={14} />}
                          onClick={() => setSelectedFilePath(f.relPath)}
                        >
                          {f.relPath} ({f.lineCount}줄)
                        </Button>
                      ))}
                    </div>
                    {fileQuery.isLoading ? (
                      <Spinner size="s" label="참조 파일 불러오는 중" />
                    ) : fileQuery.data ? (
                      <pre className="den-code">{fileQuery.data.content}</pre>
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
                        borderBottom: "1px solid var(--hkui-sys-color-border-subtle)",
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
                  <Callout color="danger" size="s">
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
            <ModalDialog
              id="delete-catalog-dialog"
              ref={deleteDialogRef}
              size="s"
              label="카탈로그 항목 삭제 확인"
            >
              <div className="den-dialog-content">
                <h2 className="den-dialog-title">카탈로그 항목 삭제</h2>
                <p className="den-muted" style={{ margin: 0 }}>
                  <code className="den-mono">{item.canonicalKey}</code> 항목을 소프트
                  삭제하시겠습니까?
                </p>
                <div className="den-row" style={{ justifyContent: "flex-end" }}>
                  <Button variant="outlined" onClick={() => deleteDialogRef.current?.close()}>
                    취소
                  </Button>
                  <Button
                    color="danger"
                    variant="accent"
                    loading={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate()}
                  >
                    삭제
                  </Button>
                </div>
              </div>
            </ModalDialog>
          ) : null}
        </div>
      )}
    </Page>
  );
}

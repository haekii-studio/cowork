import { useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Card, ModalDialog, Spinner, useToast } from "@haekii-studio/ui-react";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import type { CatalogItemType } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { HkIcon } from "@/shared/ui/hk-icon";
import { Page } from "@/shared/ui/layout/page";
import {
  CatalogTypeBadge,
  OntologyStatusBadge,
  VisibilityBadge,
} from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/catalog/$itemType/$slug")({
  component: CatalogDetailPage,
});

function CatalogDetailPage() {
  const { itemType, slug } = Route.useParams();
  const parsedType = itemType as CatalogItemType;
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: denQueryKeys.catalogDetail(parsedType, slug),
    queryFn: () => denApi.catalog.get(parsedType, slug),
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
      toast.show({ title: "verified 상태로 승인했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "승인 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => denApi.catalog.remove(parsedType, slug),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      deleteDialogRef.current?.close();
      toast.show({ title: "카탈로그 항목을 삭제했습니다.", color: "neutral" });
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

  return (
    <Page
      crumbs={[
        { label: "마켓스토어", to: "/catalog" },
        { label: item?.title ?? slug },
      ]}
      actions={
        item ? (
          <>
            {isAdmin && item.status !== "verified" ? (
              <Button
                color="success"
                variant="accent"
                size="s"
                start={<HkIcon name="check-circle" size={15} />}
                loading={approveMutation.isPending}
                onClick={() => approveMutation.mutate()}
              >
                verified 승인
              </Button>
            ) : null}
            {isAdmin ? (
              <Button
                color="danger"
                variant="outlined"
                size="s"
                start={<HkIcon name="trash" size={14} />}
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
          title="카탈로그 항목을 찾을 수 없습니다"
          description="요청한 스킬·MCP 항목이 존재하지 않거나 삭제되었습니다."
          actions={
            <Link to="/catalog">
              <Button variant="outlined" start={<HkIcon name="arrow-left" size={15} />}>
                마켓스토어로 돌아가기
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="den-stack-m">
          <p className="den-page-caption">{item.description}</p>

          {item.refs.length > 0 ? (
            <Card variant="outlined" size="m" header={<strong>연결된 레이어 1 온톨로지 참조</strong>}>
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
                          start={<HkIcon name="document" size={14} />}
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
                <div className="den-muted">연결된 하위 스킬·MCP가 없습니다.</div>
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

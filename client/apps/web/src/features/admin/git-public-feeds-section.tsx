import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Field,
  FieldGroup,
  ModalDialog,
  Spinner,
  Switch,
  Table,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { FeedSourceView } from "@/shared/api/types";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { FlatSection } from "@/shared/ui/layout/settings-page";
import { StatusDotBadge } from "@/shared/ui/status-badge";
import { GIT_SYNC_STATUS_LABELS } from "./git-meta";

interface GitPublicFeedsSectionProps {
  feeds: FeedSourceView[];
  loading: boolean;
  onRequestDeleteFeed: (feed: FeedSourceView) => void;
}

/** 공개 스킬 피드(Haekii 공식 기본 구독 포함) 목록 및 추가 모달 섹션입니다. */
export function GitPublicFeedsSection({
  feeds,
  loading,
  onRequestDeleteFeed,
}: GitPublicFeedsSectionProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const feedDialogRef = useRef<HTMLDialogElement>(null);

  const [feedSlug, setFeedSlug] = useState("");
  const [feedName, setFeedName] = useState("");
  const [feedRepoUrl, setFeedRepoUrl] = useState("https://github.com/example-org/skills.git");
  const [feedRef, setFeedRef] = useState("main");
  const [feedPaths, setFeedPaths] = useState("skills, .agents/skills");
  const [feedError, setFeedError] = useState<string | null>(null);

  const toggleFeedMutation = useMutation({
    mutationFn: ({ slug, enabled }: { slug: string; enabled: boolean }) =>
      coworkApi.catalog.toggleFeed(slug, enabled),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedSources });
      toast.show({
        title: `'${updated.name}' 피드를 ${updated.enabled ? "활성화" : "비활성화"}했습니다.`,
        color: "success",
      });
    },
  });

  const syncFeedMutation = useMutation({
    mutationFn: coworkApi.catalog.syncFeed,
    onSuccess: (res) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedSources }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      ]);
      toast.show({
        title: `'${res.sourceSlug}' 동기화 완료`,
        description: `수집 ${res.importedCount}건 · 건너뜀 ${res.skippedCount}건`,
        color: res.skippedCount > 0 ? "warning" : "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "공개 피드 동기화 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const createFeedMutation = useMutation({
    mutationFn: coworkApi.catalog.createFeed,
    onSuccess: (feed) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedSources });
      setFeedSlug("");
      setFeedName("");
      feedDialogRef.current?.close();
      toast.show({ title: `공개 피드 '${feed.name}'을 연결했습니다.`, color: "success" });
    },
    onError: (err) => {
      setFeedError(err instanceof ProblemDetailsError ? err.message : "피드 등록에 실패했습니다.");
    },
  });

  const handleCreateFeed = (e: FormEvent) => {
    e.preventDefault();
    setFeedError(null);
    const paths = feedPaths
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    createFeedMutation.mutate({
      slug: feedSlug,
      name: feedName,
      repoUrl: feedRepoUrl,
      gitRef: feedRef,
      paths,
      visibility: "public",
    });
  };

  return (
    <>
      <FlatSection
        title={`공개 스킬 피드 (${feeds.length})`}
        description="Haekii 공식 스킬 저장소가 기본 구독되어 있으며, 원할 때 비활성화하거나 외부 공개 저장소를 추가할 수 있습니다. 사내 저장소와 슬러그가 겹치면 우리 조직 스킬이 우선 적용됩니다."
        actions={
          <Button
            type="button"
            variant="outlined"
            size="xs"
            className="min-h-9 md:min-h-8 h-9 md:h-8"
            start={<Icon name="plus" size={13} />}
            onClick={() => {
              setFeedError(null);
              feedDialogRef.current?.showModal();
            }}
          >
            공개 피드 추가
          </Button>
        }
      >
        {loading ? (
          <Spinner size="s" label="공개 피드 목록 불러오는 중" />
        ) : feeds.length === 0 ? (
          <CoworkEmptyState
            size="m"
            kind="empty"
            title="등록된 공개 스킬 피드가 없습니다"
            description="공개 Git 저장소 URL을 연결해 외부 커뮤니티 스킬을 단방향으로 가져오세요."
          />
        ) : (
          <div className="cowork-table-canvas">
            <Table size="m">
              <thead>
                <tr>
                  <th scope="col">피드 · 저장소</th>
                  <th scope="col">수집 경로</th>
                  <th scope="col">동기화 상태</th>
                  <th scope="col" data-align="end">
                    구독
                  </th>
                  <th scope="col" className="cowork-table-action-col" aria-label="작업" />
                </tr>
              </thead>
              <tbody>
                {feeds.map((feed) => {
                  const isOfficial = feed.slug === "haekii-official";
                  return (
                    <tr key={feed.id}>
                      <td>
                        <div className="cowork-table-entity">
                          <div
                            className="cowork-table-icon"
                            data-tone={isOfficial ? "brand" : "neutral"}
                            aria-hidden="true"
                          >
                            <Icon name={isOfficial ? "sparkles" : "globe"} size={18} />
                          </div>
                          <div className="cowork-table-entity-text">
                            <div className="cowork-table-title">
                              {feed.name}{" "}
                              {isOfficial ? (
                                <Badge color="brand" variant="filled-outlined" size="xs">
                                  Haekii 공식 기본
                                </Badge>
                              ) : null}
                            </div>
                            <div className="cowork-table-sub">
                              <span className="cowork-table-sub-code">{feed.repoUrl}</span> ·{" "}
                              <span className="cowork-table-sub-code">{feed.gitRef}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="cowork-table-sub-code">{feed.paths.join(", ")}</span>
                      </td>
                      <td>
                        <StatusDotBadge
                          color={
                            feed.lastSyncStatus === "success"
                              ? "success"
                              : feed.lastSyncStatus === "failed"
                                ? "danger"
                                : "neutral"
                          }
                        >
                          {GIT_SYNC_STATUS_LABELS[feed.lastSyncStatus] ?? feed.lastSyncStatus}
                        </StatusDotBadge>
                      </td>
                      <td data-align="end">
                        <Switch
                          size="s"
                          checked={feed.enabled}
                          aria-label={`${feed.name} 구독 활성`}
                          onChange={(e) =>
                            toggleFeedMutation.mutate({
                              slug: feed.slug,
                              enabled: e.target.checked,
                            })
                          }
                        />
                      </td>
                      <td className="cowork-table-action-col">
                        <div
                          className="cowork-row"
                          style={{ gap: "4px", justifyContent: "flex-end" }}
                        >
                          <Button
                            type="button"
                            size="xs"
                            variant="filled"
                            className="min-h-9 md:min-h-8 h-9 md:h-8"
                            disabled={!feed.enabled}
                            loading={
                              syncFeedMutation.isPending &&
                              syncFeedMutation.variables === feed.slug
                            }
                            start={<Icon name="refresh" size={12} />}
                            onClick={() => syncFeedMutation.mutate(feed.slug)}
                          >
                            동기화
                          </Button>
                          {!isOfficial ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="plain"
                              color="danger"
                              aria-label={`${feed.name} 삭제`}
                              onClick={() => onRequestDeleteFeed(feed)}
                            >
                              <Icon name="trash" size={14} />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
        )}
      </FlatSection>

      <ModalDialog
        id="cowork-create-public-feed"
        ref={feedDialogRef}
        size="m"
        label="공개 스킬 피드 추가"
      >
        <form className="cowork-dialog-content" onSubmit={handleCreateFeed}>
          <div className="cowork-row-between">
            <h2 className="cowork-dialog-title">공개 스킬 피드 추가</h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => feedDialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          {feedError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{feedError}</p>
            </Callout>
          ) : null}
          <FieldGroup>
            <div className="cowork-form-grid-2">
              <Field label="표시 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 커뮤니티 스킬 모음"
                  value={feedName}
                  onChange={(e) => setFeedName(e.target.value)}
                  required
                />
              </Field>
              <Field label="슬러그" required>
                <TextField
                  variant="filled"
                  placeholder="예: community-skills"
                  value={feedSlug}
                  onChange={(e) => setFeedSlug(e.target.value)}
                  required
                />
              </Field>
            </div>
            <Field label="공개 Git 저장소 URL" required>
              <TextField
                variant="filled"
                value={feedRepoUrl}
                onChange={(e) => setFeedRepoUrl(e.target.value)}
                required
              />
            </Field>
            <div className="cowork-form-grid-2">
              <Field label="브랜치 / 태그" required>
                <TextField
                  variant="filled"
                  value={feedRef}
                  onChange={(e) => setFeedRef(e.target.value)}
                  required
                />
              </Field>
              <Field label="수집 경로 (쉼표 구분)" required>
                <TextField
                  variant="filled"
                  value={feedPaths}
                  onChange={(e) => setFeedPaths(e.target.value)}
                  required
                />
              </Field>
            </div>
          </FieldGroup>
          <div className="cowork-linear-footer">
            <span />
            <div className="cowork-row">
              <Button
                type="button"
                variant="plain"
                size="s"
                onClick={() => feedDialogRef.current?.close()}
              >
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={createFeedMutation.isPending}
              >
                피드 추가
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </>
  );
}

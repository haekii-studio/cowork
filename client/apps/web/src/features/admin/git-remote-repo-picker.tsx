import { useQuery } from "@tanstack/react-query";
import { Badge, Button, Callout, Spinner, TextField } from "@haekii-studio/ui-react";
import { coworkApi } from "@/shared/api/cowork-api";
import type { RemoteGitRepositoryItem } from "@/shared/api/types";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { Icon } from "@/shared/ui/icon";

export interface GitAddRepoParams {
  connectionId: string;
  repoFullName: string;
  cloneUrl: string;
  webUrl?: string;
  defaultBranch?: string;
  isPrivate?: boolean;
}

interface GitRemoteRepoPickerProps {
  connectionId: string;
  search: string;
  onSearchChange: (next: string) => void;
  addPending: boolean;
  addingRepoFullName?: string;
  onAddRepo: (params: GitAddRepoParams) => void;
}

/** Git 호스팅 원격 저장소를 검색해 추적 대상으로 추가하는 공용 피커입니다. */
export function GitRemoteRepoPicker({
  connectionId,
  search,
  onSearchChange,
  addPending,
  addingRepoFullName,
  onAddRepo,
}: GitRemoteRepoPickerProps) {
  const debouncedSearch = useDebouncedValue(search, 250);

  const remoteReposQuery = useQuery({
    queryKey: ["admin", "git", "remote-repos", connectionId, debouncedSearch],
    queryFn: () =>
      coworkApi.git.browseRemoteRepos(connectionId, {
        q: debouncedSearch.trim() || undefined,
        page: 1,
        perPage: 30,
      }),
    enabled: Boolean(connectionId),
  });

  const items = remoteReposQuery.data?.items ?? [];

  return (
    <div className="cowork-stack-s">
      <TextField
        variant="filled"
        size="s"
        aria-label="원격 저장소 검색"
        placeholder="저장소 이름으로 검색..."
        start={<Icon name="search" size={14} />}
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
      />

      {remoteReposQuery.isLoading ? (
        <div className="cowork-row" style={{ justifyContent: "center", padding: "24px 0" }}>
          <Spinner size="s" label="원격 저장소 불러오는 중" />
        </div>
      ) : remoteReposQuery.isError ? (
        <Callout color="warning" size="s">
          <p>
            원격 저장소 목록을 자동으로 불러오지 못했습니다. 아래 직접 입력으로 저장소를 추가할 수
            있습니다.
          </p>
        </Callout>
      ) : items.length === 0 ? (
        <div
          className="cowork-muted"
          style={{ padding: "12px 0", fontSize: "var(--hkui-sys-font-size-s)" }}
        >
          조건에 맞는 원격 저장소가 없습니다.
        </div>
      ) : (
        <div className="cowork-git-repo-picker-list">
          {items.map((repo: RemoteGitRepositoryItem) => (
            <div key={repo.repoFullName} className="cowork-git-repo-picker-row">
              <div className="cowork-git-repo-picker-meta">
                <div className="cowork-row" style={{ gap: "6px" }}>
                  <span className="cowork-git-repo-picker-name cowork-mono">
                    {repo.repoFullName}
                  </span>
                  <Badge variant="outlined" size="xs">
                    {repo.defaultBranch}
                  </Badge>
                  {repo.isPrivate ? (
                    <Badge color="neutral" variant="filled" size="xs">
                      비공개
                    </Badge>
                  ) : null}
                </div>
                {repo.description ? (
                  <span className="cowork-git-repo-picker-desc">{repo.description}</span>
                ) : null}
              </div>
              {repo.alreadyTracked ? (
                <Badge color="success" variant="filled-outlined" size="xs">
                  추적 중
                </Badge>
              ) : (
                <Button
                  type="button"
                  size="xs"
                  color="brand"
                  variant="accent"
                  loading={addPending && addingRepoFullName === repo.repoFullName}
                  onClick={() =>
                    onAddRepo({
                      connectionId,
                      repoFullName: repo.repoFullName,
                      cloneUrl: repo.cloneUrl,
                      webUrl: repo.webUrl,
                      defaultBranch: repo.defaultBranch,
                      isPrivate: repo.isPrivate,
                    })
                  }
                >
                  연결
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

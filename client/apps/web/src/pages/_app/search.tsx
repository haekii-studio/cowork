import { useEffect, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner, TextField } from "@haekii-studio/ui-react";
import { meQueryOptions } from "@/shared/api/cowork-api";
import { isAdminRole } from "@/shared/lib/permissions";
import {
  SEARCH_SCOPE_OPTIONS,
  useCommandSearch,
  type SearchScope,
} from "@/shared/lib/use-command-search";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";

export const Route = createFileRoute("/_app/search")({
  validateSearch: (search: Record<string, unknown>): { q?: string; scope?: SearchScope } => {
    const rawScope = typeof search.scope === "string" ? search.scope : undefined;
    const scope = SEARCH_SCOPE_OPTIONS.some((o) => o.value === rawScope)
      ? (rawScope as SearchScope)
      : undefined;
    return {
      q: typeof search.q === "string" && search.q.trim() ? search.q : undefined,
      scope,
    };
  },
  component: MobileSearchPage,
});

/**
 * 모바일 전용 전체 화면 통합 검색 페이지(/search).
 * 데스크톱은 Ctrl+K 다이얼로그(CommandSearchModal)를 유지하고, 모바일에서는 가상 키보드 충돌 없이
 * 상단 자동 초점 검색창 · 가로 스크롤 범위 칩 · 전체 화면 결과 목록과 네이티브 뒤로가기를 제공한다.
 */
function MobileSearchPage() {
  const { q: initialQ, scope: initialScope } = Route.useSearch();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState(initialQ ?? "");
  const [scope, setScope] = useState<SearchScope>(initialScope ?? "all");

  useEffect(() => {
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);

  const { results, grouped, isFetching } = useCommandSearch({
    enabled: true,
    isAdmin,
    query,
    scope,
    limitPerGroup: 12,
  });

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    void navigate({ to: "/messages" });
  };

  return (
    <div className="cowork-search-page">
      <h1 className="cowork-sr-only">통합 검색</h1>

      <header className="cowork-search-page-head">
        <div className="cowork-search-page-bar">
          <Button
            type="button"
            variant="plain"
            size="s"
            className="cowork-header-icon-btn cowork-search-back-btn"
            aria-label="이전 화면으로 돌아가기"
            onClick={handleBack}
          >
            <Icon name="chevron-left" size={20} />
          </Button>

          <div className="cowork-search-page-input">
            <TextField
              ref={inputRef}
              variant="filled"
              size="m"
              type="search"
              enterKeyHint="search"
              aria-label="메뉴, 대화방, 온톨로지, 익스텐션 검색"
              placeholder="앱, 스킬, 온톨로지, 대화, 메뉴 검색..."
              start={<Icon name="search" size={17} />}
              end={
                isFetching ? (
                  <Spinner size="s" label="검색 중" />
                ) : query ? (
                  <button
                    type="button"
                    className="cowork-table-search-clear"
                    aria-label="검색어 지우기"
                    onClick={() => {
                      setQuery("");
                      inputRef.current?.focus();
                    }}
                  >
                    <Icon name="close" size={14} />
                  </button>
                ) : undefined
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="cowork-search-scope-rail" role="tablist" aria-label="검색 범위">
          {SEARCH_SCOPE_OPTIONS.map((opt) => {
            const active = scope === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                className="cowork-search-scope-chip"
                data-active={active ? "" : undefined}
                onClick={() => setScope(opt.value)}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </header>

      <div className="cowork-search-page-body">
        {results.length === 0 ? (
          <div className="cowork-search-page-empty">
            <CoworkEmptyState
              kind="search"
              size="s"
              title="일치하는 결과가 없습니다"
              description="다른 키워드를 입력하거나 상단 범위 필터를 변경해 보세요."
              actions={
                query || scope !== "all" ? (
                  <Button
                    variant="filled"
                    size="s"
                    onClick={() => {
                      setQuery("");
                      setScope("all");
                      inputRef.current?.focus();
                    }}
                  >
                    검색 조건 초기화
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="cowork-search-page-groups">
            {grouped.map(([groupName, entries]) => (
              <section key={groupName} className="cowork-search-page-group" aria-label={groupName}>
                <div className="cowork-search-page-group-label">{groupName}</div>
                <div className="cowork-search-page-list">
                  {entries.map(({ item }) => (
                    <button
                      key={item.id}
                      type="button"
                      className="cowork-search-page-item"
                      onClick={() => void item.onSelect()}
                    >
                      <span className="cowork-search-page-item-icon" aria-hidden="true">
                        <Icon name={item.icon} variant="duotone" size={18} />
                      </span>
                      <span className="cowork-search-page-item-text">
                        <span className="cowork-search-page-item-title">{item.title}</span>
                        {item.subtitle ? (
                          <span className="cowork-search-page-item-sub">{item.subtitle}</span>
                        ) : null}
                      </span>
                      {item.badge ? (
                        <Badge variant="outlined" size="xs">
                          {item.badge}
                        </Badge>
                      ) : null}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

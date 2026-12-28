import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@haekii-studio/ui-react";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";

export const Route = createFileRoute("/_app/builder")({
  component: BuilderPlaceholderPage,
});

/**
 * 에이전틱 빌더 준비 화면 (/builder).
 * 3단계 리팩토링에서 빌더 홈 · 내 플러그인 · 연결 테스트 · 가이드가 추가됩니다.
 */
function BuilderPlaceholderPage() {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface">
      <header className="cowork-mobile-bar">
        <div className="cowork-mobile-bar-left gap-2">
          <Link
            to="/"
            className="cowork-liquid-glass-btn shrink-0"
            aria-label="대화로 돌아가기"
          >
            <Icon name="arrow-left" size={17} />
          </Link>
          <h1 className="text-[18px] font-semibold tracking-[-0.025em] text-normal m-0">
            에이전틱 빌더
          </h1>
        </div>
      </header>

      <div className="max-w-[700px] mx-auto px-6 md:px-10 pt-20 md:pt-16 pb-28 md:pb-16 flex flex-col items-center justify-center min-h-[calc(100%-32px)]">
        <CoworkEmptyState
          stage
          size="m"
          kind="welcome"
          title="에이전틱 빌더를 준비하고 있어요"
          description="플러그인 제작, 연결 테스트 디버거, 로컬 에이전트 가이드가 다음 단계에서 열립니다. 지금은 둘러보기에서 설치된 플러그인을 확인해 보세요."
          actions={
            <>
              <Button color="brand" size="s" render={<Link to="/plugins" />}>
                플러그인 둘러보기
              </Button>
              <Button variant="outlined" size="s" render={<Link to="/" />}>
                대화로 돌아가기
              </Button>
            </>
          }
        />
      </div>
    </div>
  );
}

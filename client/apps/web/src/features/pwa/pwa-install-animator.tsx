import { useEffect, useState } from "react";
import { Button } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import { CoworkBrandMark } from "@/shared/ui/shell-icons";

export type InstallGuideScenario =
  | "ios"
  | "installed_in_browser"
  | "android_prompt"
  | "android_manual"
  | "inapp"
  | "desktop";

interface StepMeta {
  short: string;
  title: string;
  desc: string;
}

const STEP_DURATION_MS = 3400;

function getSteps(scenario: InstallGuideScenario, workspaceName: string): StepMeta[] {
  switch (scenario) {
    case "ios":
      return [
        {
          short: "1. 공유",
          title: "하단 가운데 ‘공유’ 버튼을 눌러요",
          desc: "네모에서 위 화살표가 나오는 Safari 공유 아이콘을 탭하세요.",
        },
        {
          short: "2. 홈 추가",
          title: "목록에서 ‘홈 화면에 추가’를 골라요",
          desc: "공유 시트를 살짝 위로 올려 ‘홈 화면에 추가’를 선택하세요.",
        },
        {
          short: "3. 완료",
          title: "오른쪽 위 ‘추가’를 누르면 끝!",
          desc: `홈 화면의 ${workspaceName} 아이콘으로 열면 푸시 알림도 받을 수 있어요.`,
        },
      ];
    case "installed_in_browser":
      return [
        {
          short: "1. 열기",
          title: "브라우저 메뉴에서 ‘앱 열기’를 눌러요",
          desc: `오른쪽 위 ⋮ 메뉴의 ‘${workspaceName} 열기’를 누르면 설치된 앱으로 전환돼요.`,
        },
        {
          short: "2. 실행",
          title: "홈 화면 아이콘으로 바로 실행해요",
          desc: "주소창 없이 더 넓고 빠르게 쓰고 알림도 바로 받을 수 있어요.",
        },
      ];
    case "android_prompt":
      return [
        {
          short: "1. 버튼",
          title: "아래 ‘앱 바로 설치하기’ 버튼을 눌러요",
          desc: "버튼을 누르면 OS 설치 확인 팝업이 바로 열려요.",
        },
        {
          short: "2. 설치",
          title: "팝업에서 ‘설치’를 누르면 완료!",
          desc: `홈 화면과 앱 목록에 ${workspaceName} 아이콘이 추가돼요.`,
        },
      ];
    case "android_manual":
      return [
        {
          short: "1. 메뉴 ⋮",
          title: "주소창 오른쪽 ⋮ 메뉴를 눌러요",
          desc: "Chrome 또는 삼성 인터넷 더보기 메뉴를 여세요.",
        },
        {
          short: "2. 앱 설치",
          title: "목록에서 ‘앱 설치’를 선택해요",
          desc: "‘앱 열기’가 보인다면 이미 설치된 상태예요.",
        },
        {
          short: "3. 완료",
          title: "확인 팝업에서 ‘설치’를 누르면 끝!",
          desc: `이제 홈 화면에서 ${workspaceName} 앱으로 바로 열 수 있어요.`,
        },
      ];
    case "inapp":
      return [
        {
          short: "1. 메뉴 ⋮",
          title: "인앱 화면 오른쪽 아래 ⋮를 눌러요",
          desc: "일부 앱은 오른쪽 위에 메뉴 버튼이 있어요.",
        },
        {
          short: "2. 외부 열기",
          title: "‘다른 브라우저로 열기’를 선택해요",
          desc: "Chrome이나 Safari로 열면 바로 앱을 설치할 수 있어요.",
        },
      ];
    case "desktop":
      return [
        {
          short: "1. 설치 아이콘",
          title: "주소창 오른쪽 설치 아이콘을 클릭해요",
          desc: "Chrome · Edge 주소창 끝의 모니터+화살표 아이콘을 누르세요.",
        },
        {
          short: "2. 완료",
          title: "팝업에서 ‘설치’를 누르면 전용 창 완성",
          desc: "작업표시줄이나 Dock에 고정해 탭과 분리해 쓸 수 있어요.",
        },
      ];
  }
}

/** iOS Safari 하단 툴바 전용 공유 심볼 (네모 + 위 화살표) */
function IosShareGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="m7 8 5-5 5 5" />
      <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    </svg>
  );
}

function MiniSkeletonPage({ workspaceName }: { workspaceName: string }) {
  return (
    <div className="cowork-pwa-anim-body">
      <div className="flex items-center gap-2">
        <span className="w-7 h-7 rounded-[8px] bg-brand text-brand-on-loud inline-flex items-center justify-center shrink-0">
          <CoworkBrandMark size={14} />
        </span>
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-normal truncate">{workspaceName}</div>
          <div className="text-[10px] text-quiet truncate">cowork</div>
        </div>
      </div>
      <div className="rounded-[8px] border border-surface bg-surface-lowered p-2 flex flex-col gap-1.5">
        <div className="h-2 w-3/4 rounded-full bg-[var(--hkui-sys-color-surface-border)]" />
        <div className="h-2 w-1/2 rounded-full bg-[var(--hkui-sys-color-surface-border)]" />
      </div>
      <div className="h-7 rounded-[8px] bg-surface-lowered opacity-70" />
      <div className="h-7 rounded-[8px] bg-surface-lowered opacity-50" />
    </div>
  );
}

function HomeGridScene({ workspaceName }: { workspaceName: string }) {
  return (
    <div className="cowork-pwa-anim-home">
      <div className="cowork-pwa-anim-grid">
        {["메모", "사진", "지도", "음악", "메일", "시계"].map((name) => (
          <div key={name} className="cowork-pwa-anim-tile">
            <span className="cowork-pwa-anim-tile-box" />
            <span>{name}</span>
          </div>
        ))}
        <div className="cowork-pwa-anim-tile">
          <span className="cowork-pwa-anim-tile-app">
            <CoworkBrandMark size={16} />
            <span className="cowork-pwa-anim-tile-check">
              <Icon name="check" size={9} />
            </span>
            <span className="cowork-pwa-anim-ring" />
          </span>
          <span className="font-semibold text-normal truncate max-w-[54px]">{workspaceName}</span>
        </div>
      </div>
      <div className="cowork-pwa-anim-callout" data-tone="success">
        <Icon name="check-circle" size={12} />
        <span>주소창 없이 앱처럼 열려요</span>
      </div>
    </div>
  );
}

function detectPrefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface PwaInstallAnimatorProps {
  scenario: InstallGuideScenario;
  workspaceName: string;
  inAppBrowserName?: string | null;
  activeStepOverride?: number | null;
  onStepChange?: (step: number) => void;
}

/**
 * 기기별 PWA 설치 절차를 루프 애니메이션 폰/데스크톱 미니 프레임으로 시각화합니다 (ADR-0022).
 */
export function PwaInstallAnimator({
  scenario,
  workspaceName,
  inAppBrowserName,
  activeStepOverride = null,
  onStepChange,
}: PwaInstallAnimatorProps) {
  const steps = getSteps(scenario, workspaceName);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(() => !detectPrefersReducedMotion());
  const [prevScenario, setPrevScenario] = useState(scenario);
  const [prevOverride, setPrevOverride] = useState<number | null>(activeStepOverride);

  if (prevScenario !== scenario) {
    setPrevScenario(scenario);
    setStepIdx(0);
  }

  if (prevOverride !== activeStepOverride) {
    setPrevOverride(activeStepOverride);
    if (activeStepOverride !== null) {
      setStepIdx(Math.min(Math.max(activeStepOverride, 0), steps.length - 1));
    }
  }

  const safeStep = Math.min(stepIdx, steps.length - 1);
  const currentStep = steps[safeStep] ?? steps[0]!;

  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => {
      const next = (safeStep + 1) % steps.length;
      setStepIdx(next);
      onStepChange?.(next);
    }, STEP_DURATION_MS);
    return () => window.clearTimeout(id);
  }, [playing, safeStep, steps.length, scenario, onStepChange]);

  const handleSelectStep = (idx: number) => {
    setStepIdx(idx);
    onStepChange?.(idx);
  };

  const handleReplay = () => {
    setStepIdx(0);
    setPlaying(true);
    onStepChange?.(0);
  };

  const isDesktopFrame = scenario === "desktop";

  const renderFrameContent = () => {
    if (scenario === "ios") {
      if (safeStep === 0) {
        return (
          <>
            <div className="cowork-pwa-anim-status">
              <span>9:41</span>
              <span className="cowork-pwa-anim-notch" />
              <span>89%</span>
            </div>
            <MiniSkeletonPage workspaceName={workspaceName} />
            <div className="cowork-pwa-anim-bar flex-col" data-pos="bottom">
              <div className="cowork-pwa-anim-callout">여기 ‘공유’ 버튼 ↓</div>
              <div className="w-full flex items-center justify-around pt-1">
                <span className="text-quiet opacity-50">
                  <Icon name="chevron-left" size={14} />
                </span>
                <span className="text-quiet opacity-50">
                  <Icon name="chevron-right" size={14} />
                </span>
                <span className="cowork-pwa-anim-target w-8 h-8">
                  <IosShareGlyph size={16} />
                  <span className="cowork-pwa-anim-ring" />
                  <span className="cowork-pwa-anim-tap" />
                </span>
                <span className="text-quiet opacity-50">
                  <Icon name="bookmark" size={13} />
                </span>
                <span className="text-quiet opacity-50">
                  <Icon name="layers" size={13} />
                </span>
              </div>
            </div>
          </>
        );
      }
      if (safeStep === 1) {
        return (
          <>
            <div className="cowork-pwa-anim-status">
              <span>9:41</span>
              <span className="cowork-pwa-anim-notch" />
              <span>89%</span>
            </div>
            <div className="relative flex-1 min-h-0 flex flex-col">
              <div className="opacity-35 flex-1 flex flex-col">
                <MiniSkeletonPage workspaceName={workspaceName} />
              </div>
              <div className="cowork-pwa-anim-overlay">
                <div className="cowork-pwa-anim-sheet">
                  <div className="w-8 h-1 rounded-full bg-[var(--hkui-sys-color-surface-border)] mx-auto" />
                  <div className="rounded-[10px] border border-surface bg-surface overflow-hidden">
                    <div className="cowork-pwa-anim-row opacity-55">
                      <span>복사하기</span>
                      <Icon name="copy" size={12} />
                    </div>
                    <div className="cowork-pwa-anim-row" data-active="true">
                      <span>홈 화면에 추가</span>
                      <span className="relative inline-flex">
                        <Icon name="plus" size={13} />
                        <span className="cowork-pwa-anim-ring" />
                        <span className="cowork-pwa-anim-tap" />
                      </span>
                    </div>
                    <div className="cowork-pwa-anim-row opacity-55">
                      <span>책갈피 추가</span>
                      <Icon name="star" size={12} />
                    </div>
                  </div>
                  <div className="cowork-pwa-anim-callout">‘홈 화면에 추가’ 선택 ↑</div>
                </div>
              </div>
            </div>
          </>
        );
      }
      return (
        <>
          <div className="cowork-pwa-anim-status">
            <span>9:41</span>
            <span className="cowork-pwa-anim-notch" />
            <span>89%</span>
          </div>
          <HomeGridScene workspaceName={workspaceName} />
        </>
      );
    }

    if (scenario === "installed_in_browser") {
      if (safeStep === 0) {
        return (
          <>
            <div className="cowork-pwa-anim-status">
              <span>1:19</span>
              <span>89%</span>
            </div>
            <div className="cowork-pwa-anim-bar" data-pos="top">
              <div className="cowork-pwa-anim-url">
                <span className="truncate">/install</span>
              </div>
              <Icon name="menu-dots-vertical" variant="solid" size={14} className="text-quiet" />
            </div>
            <div className="relative flex-1 min-h-0 flex flex-col">
              <MiniSkeletonPage workspaceName={workspaceName} />
              <div className="cowork-pwa-anim-menu">
                <div className="cowork-pwa-anim-row opacity-55">
                  <span>새 탭</span>
                </div>
                <div className="cowork-pwa-anim-row" data-active="true">
                  <span className="truncate">{workspaceName} 열기</span>
                  <span className="relative inline-flex shrink-0">
                    <Icon name="external-link" size={12} />
                    <span className="cowork-pwa-anim-ring" />
                    <span className="cowork-pwa-anim-tap" />
                  </span>
                </div>
                <div className="cowork-pwa-anim-row opacity-55">
                  <span>공유</span>
                </div>
              </div>
              <div className="absolute bottom-3 inset-x-0 flex justify-center px-2">
                <div className="cowork-pwa-anim-callout" data-tone="success">
                  이미 설치되어 ‘열기’로 떠요
                </div>
              </div>
            </div>
          </>
        );
      }
      return (
        <>
          <div className="cowork-pwa-anim-status">
            <span>1:19</span>
            <span>89%</span>
          </div>
          <HomeGridScene workspaceName={workspaceName} />
        </>
      );
    }

    if (scenario === "android_prompt") {
      if (safeStep === 0) {
        return (
          <>
            <div className="cowork-pwa-anim-status">
              <span>1:19</span>
              <span>89%</span>
            </div>
            <div className="cowork-pwa-anim-bar" data-pos="top">
              <div className="cowork-pwa-anim-url">
                <span className="truncate">/install</span>
              </div>
            </div>
            <div className="cowork-pwa-anim-body justify-center items-center text-center gap-3">
              <span className="w-10 h-10 rounded-[12px] bg-brand text-brand-on-loud inline-flex items-center justify-center">
                <CoworkBrandMark size={20} />
              </span>
              <div className="text-[12px] font-semibold text-normal">{workspaceName} 설치</div>
              <div className="relative w-full max-w-[180px] h-9 rounded-field bg-brand text-brand-on-loud text-[11.5px] font-semibold flex items-center justify-center gap-1.5">
                <Icon name="download" size={13} />
                <span>앱 바로 설치하기</span>
                <span className="cowork-pwa-anim-ring" />
                <span className="cowork-pwa-anim-tap" />
              </div>
              <div className="cowork-pwa-anim-callout">한 번 누르면 팝업 열림 ↑</div>
            </div>
          </>
        );
      }
      return (
        <>
          <div className="cowork-pwa-anim-status">
            <span>1:19</span>
            <span>89%</span>
          </div>
          <div className="relative flex-1 min-h-0 flex flex-col">
            <div className="opacity-35 flex-1 flex flex-col">
              <HomeGridScene workspaceName={workspaceName} />
            </div>
            <div className="cowork-pwa-anim-overlay" data-align="center">
              <div className="cowork-pwa-anim-modal">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-[8px] bg-brand text-brand-on-loud inline-flex items-center justify-center shrink-0">
                    <CoworkBrandMark size={16} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-semibold text-normal truncate">
                      앱을 설치할까요?
                    </div>
                    <div className="text-[10px] text-quiet truncate">{workspaceName}</div>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <span className="text-[11px] text-quiet px-2 py-1">취소</span>
                  <span className="relative px-3 py-1 rounded-field bg-[var(--hkui-sys-color-info-fill-loud)] text-[var(--hkui-sys-color-info-on-loud)] text-[11px] font-semibold">
                    설치
                    <span className="cowork-pwa-anim-ring" />
                    <span className="cowork-pwa-anim-tap" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </>
      );
    }

    if (scenario === "android_manual") {
      if (safeStep === 0) {
        return (
          <>
            <div className="cowork-pwa-anim-status">
              <span>1:19</span>
              <span>89%</span>
            </div>
            <div className="cowork-pwa-anim-bar" data-pos="top">
              <div className="cowork-pwa-anim-url">
                <span className="truncate">/install</span>
              </div>
              <span className="cowork-pwa-anim-target w-7 h-7">
                <Icon name="menu-dots-vertical" variant="solid" size={14} />
                <span className="cowork-pwa-anim-ring" />
                <span className="cowork-pwa-anim-tap" />
              </span>
            </div>
            <div className="relative flex-1 min-h-0 flex flex-col">
              <MiniSkeletonPage workspaceName={workspaceName} />
              <div className="absolute top-2 right-2">
                <div className="cowork-pwa-anim-callout">오른쪽 위 ⋮ 탭 ↑</div>
              </div>
            </div>
          </>
        );
      }
      if (safeStep === 1) {
        return (
          <>
            <div className="cowork-pwa-anim-status">
              <span>1:19</span>
              <span>89%</span>
            </div>
            <div className="cowork-pwa-anim-bar" data-pos="top">
              <div className="cowork-pwa-anim-url">
                <span className="truncate">/install</span>
              </div>
              <Icon name="menu-dots-vertical" variant="solid" size={14} className="text-quiet" />
            </div>
            <div className="relative flex-1 min-h-0 flex flex-col">
              <MiniSkeletonPage workspaceName={workspaceName} />
              <div className="cowork-pwa-anim-menu">
                <div className="cowork-pwa-anim-row opacity-55">
                  <span>번역</span>
                </div>
                <div className="cowork-pwa-anim-row" data-active="true">
                  <span>앱 설치</span>
                  <span className="relative inline-flex">
                    <Icon name="download" size={12} />
                    <span className="cowork-pwa-anim-ring" />
                    <span className="cowork-pwa-anim-tap" />
                  </span>
                </div>
                <div className="cowork-pwa-anim-row opacity-55">
                  <span>설정</span>
                </div>
              </div>
            </div>
          </>
        );
      }
      return (
        <>
          <div className="cowork-pwa-anim-status">
            <span>1:19</span>
            <span>89%</span>
          </div>
          <HomeGridScene workspaceName={workspaceName} />
        </>
      );
    }

    if (scenario === "inapp") {
      if (safeStep === 0) {
        return (
          <>
            <div className="cowork-pwa-anim-status">
              <span>1:19</span>
              <span>89%</span>
            </div>
            <div className="cowork-pwa-anim-bar" data-pos="top">
              <Icon name="close" size={12} className="text-quiet" />
              <span className="text-[11px] font-semibold text-normal truncate">
                {inAppBrowserName ?? "인앱"} 브라우저
              </span>
              <span className="w-3" />
            </div>
            <div className="cowork-pwa-anim-body justify-center">
              <div className="rounded-[8px] border border-[var(--hkui-sys-color-warning-border-normal)] bg-[var(--hkui-sys-color-warning-fill-quiet)] text-[var(--hkui-sys-color-warning-on-quiet)] p-2.5 text-[11px] leading-4">
                인앱 안에서는 앱 설치와 푸시 알림이 제한돼요.
              </div>
              <div className="h-7 rounded-[8px] bg-surface-lowered opacity-70" />
              <div className="h-7 rounded-[8px] bg-surface-lowered opacity-50" />
            </div>
            <div className="cowork-pwa-anim-bar" data-pos="bottom">
              <span className="text-quiet opacity-50">
                <Icon name="chevron-left" size={14} />
              </span>
              <span className="text-quiet opacity-50">
                <Icon name="chevron-right" size={14} />
              </span>
              <span className="text-quiet opacity-50">
                <Icon name="refresh" size={13} />
              </span>
              <span className="cowork-pwa-anim-target w-7 h-7">
                <Icon name="menu-dots-vertical" variant="solid" size={14} />
                <span className="cowork-pwa-anim-ring" />
                <span className="cowork-pwa-anim-tap" />
              </span>
            </div>
          </>
        );
      }
      return (
        <>
          <div className="cowork-pwa-anim-status">
            <span>1:19</span>
            <span>89%</span>
          </div>
          <div className="relative flex-1 min-h-0 flex flex-col">
            <div className="opacity-35 flex-1 flex flex-col">
              <MiniSkeletonPage workspaceName={workspaceName} />
            </div>
            <div className="cowork-pwa-anim-overlay">
              <div className="cowork-pwa-anim-sheet">
                <div className="w-8 h-1 rounded-full bg-[var(--hkui-sys-color-surface-border)] mx-auto" />
                <div className="cowork-pwa-anim-row opacity-55">
                  <span>URL 복사</span>
                  <Icon name="copy" size={12} />
                </div>
                <div className="cowork-pwa-anim-row" data-active="true">
                  <span>다른 브라우저로 열기</span>
                  <span className="relative inline-flex">
                    <Icon name="external-link" size={12} />
                    <span className="cowork-pwa-anim-ring" />
                    <span className="cowork-pwa-anim-tap" />
                  </span>
                </div>
                <div className="cowork-pwa-anim-callout">외부 브라우저로 이동</div>
              </div>
            </div>
          </div>
        </>
      );
    }

    // desktop
    if (safeStep === 0) {
      return (
        <>
          <div className="cowork-pwa-anim-bar" data-pos="top">
            <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
              <span className="w-2 h-2 rounded-full bg-[var(--hkui-sys-color-surface-border)]" />
              <span className="w-2 h-2 rounded-full bg-[var(--hkui-sys-color-surface-border)]" />
              <span className="w-2 h-2 rounded-full bg-[var(--hkui-sys-color-surface-border)]" />
            </div>
            <div className="cowork-pwa-anim-url">
              <span className="truncate">https://.../install</span>
              <span className="cowork-pwa-anim-target w-5 h-5 shrink-0">
                <Icon name="monitor" size={12} />
                <span className="cowork-pwa-anim-ring" />
                <span className="cowork-pwa-anim-tap" />
              </span>
            </div>
          </div>
          <div className="cowork-pwa-anim-body justify-center items-center text-center gap-2">
            <div className="cowork-pwa-anim-callout">주소창 오른쪽 설치 아이콘 클릭 ↑</div>
            <span className="w-9 h-9 rounded-[10px] bg-brand text-brand-on-loud inline-flex items-center justify-center">
              <CoworkBrandMark size={18} />
            </span>
            <div className="text-[11.5px] font-semibold text-normal">
              {workspaceName} 데스크톱 앱 설치
            </div>
          </div>
        </>
      );
    }
    return (
      <>
        <div className="cowork-pwa-anim-bar" data-pos="top">
          <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
            <span className="w-2 h-2 rounded-full bg-[var(--hkui-sys-color-surface-border)]" />
            <span className="w-2 h-2 rounded-full bg-[var(--hkui-sys-color-surface-border)]" />
            <span className="w-2 h-2 rounded-full bg-[var(--hkui-sys-color-surface-border)]" />
          </div>
          <div className="cowork-pwa-anim-url">
            <span className="truncate">https://.../install</span>
          </div>
        </div>
        <div className="cowork-pwa-anim-body items-center justify-center">
          <div className="cowork-pwa-anim-modal">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-[7px] bg-brand text-brand-on-loud inline-flex items-center justify-center shrink-0">
                <CoworkBrandMark size={14} />
              </span>
              <span className="text-[11px] font-semibold text-normal truncate">
                {workspaceName} 설치할까요?
              </span>
            </div>
            <div className="flex items-center justify-end gap-2">
              <span className="text-[10.5px] text-quiet px-2 py-0.5">취소</span>
              <span className="relative px-2.5 py-0.5 rounded-field bg-[var(--hkui-sys-color-info-fill-loud)] text-[var(--hkui-sys-color-info-on-loud)] text-[10.5px] font-semibold">
                설치
                <span className="cowork-pwa-anim-ring" />
                <span className="cowork-pwa-anim-tap" />
              </span>
            </div>
          </div>
        </div>
        <div className="cowork-pwa-anim-bar justify-center gap-2" data-pos="bottom">
          <span className="w-6 h-6 rounded-[6px] bg-[var(--hkui-sys-color-surface-border)] opacity-50" />
          <span className="cowork-pwa-anim-tile-app !w-6 !h-6 !rounded-[6px]">
            <CoworkBrandMark size={12} />
          </span>
          <span className="w-6 h-6 rounded-[6px] bg-[var(--hkui-sys-color-surface-border)] opacity-50" />
        </div>
      </>
    );
  };

  return (
    <div className="cowork-pwa-anim-wrap" data-paused={playing ? "false" : "true"}>
      {/* 단계 전환 버튼 + 재생 제어 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {steps.map((st, idx) => (
            <Button
              key={`${scenario}-${st.short}`}
              variant={idx === safeStep ? "filled" : "plain"}
              size="s"
              onClick={() => handleSelectStep(idx)}
            >
              {st.short}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            variant="plain"
            size="s"
            aria-label={playing ? "애니메이션 일시정지" : "애니메이션 재생"}
            onClick={() => setPlaying((prev) => !prev)}
          >
            <Icon name={playing ? "pause" : "play"} size={14} />
          </Button>
          <Button
            variant="plain"
            size="s"
            aria-label="처음 단계부터 다시 보기"
            onClick={handleReplay}
          >
            <Icon name="refresh" size={14} />
          </Button>
        </div>
      </div>

      {/* 진행 바 */}
      <div className="cowork-pwa-anim-progress" aria-hidden="true">
        <div
          key={`${scenario}-${safeStep}-${playing ? "play" : "pause"}`}
          className="cowork-pwa-anim-progress-fill"
          style={{ animationDuration: `${STEP_DURATION_MS}ms` }}
        />
      </div>

      {/* 디바이스 프레임 */}
      <div className="cowork-pwa-anim-bezel" data-device={isDesktopFrame ? "desktop" : "phone"}>
        <div className="cowork-pwa-anim-screen" role="img" aria-label={currentStep.title}>
          {renderFrameContent()}
        </div>
      </div>

      {/* 현재 단계 캡션 */}
      <div className="text-center flex flex-col gap-0.5 px-1 pt-0.5">
        <span className="text-[12.5px] font-semibold text-normal break-keep">
          {currentStep.title}
        </span>
        <span className="text-[11.5px] leading-4 text-quiet break-keep">
          {currentStep.desc}
        </span>
      </div>
    </div>
  );
}

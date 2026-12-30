import type { ReactNode } from "react";
import { Button, useToast } from "@haekii-studio/ui-react";
import { Icon, type IconName } from "@/shared/ui/icon";

/**
 * 문서 화면 공통 클립보드 복사 훅입니다.
 */
export function useDocCopy() {
  const toast = useToast();

  const copyText = async (text: string, message = "클립보드에 복사했어요.") => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: message, color: "success" });
    } catch {
      toast.show({ title: "클립보드 복사에 실패했어요.", color: "warning" });
    }
  };

  return copyText;
}

export interface DocCodeBlockProps {
  header: string;
  code: string;
  copyMessage?: string;
}

/**
 * 중첩 없는 단일 평면 코드 블록입니다.
 */
export function DocCodeBlock({
  header,
  code,
  copyMessage = "코드를 복사했어요.",
}: DocCodeBlockProps) {
  const copyText = useDocCopy();

  return (
    <div className="rounded-field border border-surface bg-surface-lowered/40 overflow-hidden min-w-0">
      <div className="px-3.5 py-2 border-b border-surface bg-surface-lowered/75 flex items-center justify-between gap-2">
        <span className="font-mono text-[12px] text-quiet truncate">{header}</span>
        <Button
          variant="plain"
          size="xs"
          start={<Icon name="copy" size={13} />}
          onClick={() => void copyText(code, copyMessage)}
          className="shrink-0"
        >
          복사
        </Button>
      </div>
      <pre className="m-0 px-4 py-3.5 font-mono text-[12px] leading-[1.65] text-normal overflow-x-auto whitespace-pre-wrap break-words">
        {code}
      </pre>
    </div>
  );
}

/**
 * 인라인 모노스페이스 토큰 스타일입니다.
 */
export function DocInlineCode({ children }: { children: ReactNode }) {
  return (
    <code className="font-mono text-[12px] px-1.5 py-0.5 rounded-[5px] bg-surface-lowered text-normal">
      {children}
    </code>
  );
}

/**
 * 섹션 제목(H2)과 앵커 오프셋을 통일합니다.
 */
export function DocSectionHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-[18px] leading-[26px] font-semibold tracking-[-0.02em] text-normal m-0">
      {children}
    </h2>
  );
}

/**
 * 중첩 박스 대신 좌측 2px 헤어라인만 두는 평면 안내 행입니다.
 */
export function DocCalloutLine({
  tone = "info",
  icon = "info",
  children,
}: {
  tone?: "info" | "warning" | "success";
  icon?: IconName;
  children: ReactNode;
}) {
  const borderClass =
    tone === "warning"
      ? "border-[var(--hkui-sys-color-warning-fill-loud)]"
      : tone === "success"
        ? "border-[var(--hkui-sys-color-success-fill-loud)]"
        : "border-[var(--hkui-sys-color-info-fill-loud)]";
  const iconClass =
    tone === "warning"
      ? "text-warning-on-quiet"
      : tone === "success"
        ? "text-success-on-quiet"
        : "text-info-on-quiet";

  return (
    <div className={`flex items-start gap-2.5 py-2 pl-3.5 border-l-2 ${borderClass}`}>
      <Icon name={icon} variant="duotone" size={16} className={`shrink-0 mt-0.5 ${iconClass}`} />
      <div className="text-[13px] leading-[1.6] text-quiet min-w-0">{children}</div>
    </div>
  );
}

/**
 * 1.5px 세로 타임라인 스텝퍼 아이템입니다.
 */
export function DocTimelineStep({
  id,
  step,
  title,
  description,
  isLast = false,
  children,
}: {
  id: string;
  step: number;
  title: string;
  description: string;
  isLast?: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} className="relative pl-10 scroll-mt-8">
      {!isLast ? (
        <span
          aria-hidden="true"
          className="absolute left-[13px] top-8 -bottom-8 w-[1.5px] bg-[var(--hkui-sys-color-surface-border)]"
        />
      ) : null}
      <span
        aria-hidden="true"
        className="w-7 h-7 rounded-full bg-brand-loud text-brand-on-loud text-[12px] font-semibold inline-flex items-center justify-center tabular-nums absolute left-0 top-0"
      >
        {step}
      </span>
      <div className="flex flex-col gap-4 min-w-0">
        <div className="flex flex-col gap-1 min-w-0">
          <DocSectionHeading>{title}</DocSectionHeading>
          <p className="text-[13.5px] leading-[1.65] text-quiet m-0">{description}</p>
        </div>
        {children}
      </div>
    </section>
  );
}

export interface DocFlowStep {
  readonly title: string;
  readonly subtitle: string;
  readonly accent?: "default" | "success" | "info";
}

/**
 * 하드코딩 색 없이 시맨틱 CSS 변수만 사용하는 플랫 인라인 SVG 3단계 플로우 다이어그램입니다.
 */
export function DocFlowDiagram({
  ariaLabel,
  steps,
}: {
  ariaLabel: string;
  steps: readonly [DocFlowStep, DocFlowStep, DocFlowStep];
}) {
  const strokeFor = (accent: DocFlowStep["accent"]) => {
    if (accent === "success") return "var(--hkui-sys-color-success-fill-loud)";
    if (accent === "info") return "var(--hkui-sys-color-info-fill-loud)";
    return "var(--hkui-sys-color-surface-border)";
  };

  const boxes = [2, 246, 490];
  const widths = [188, 188, 188];

  return (
    <div className="overflow-x-auto py-1">
      <svg
        viewBox="0 0 680 92"
        className="w-full min-w-[520px] h-auto"
        role="img"
        aria-label={ariaLabel}
      >
        {steps.map((step, idx) => {
          const x = boxes[idx]!;
          const w = widths[idx]!;
          const stroke = strokeFor(step.accent);
          const arrowStart = x + w + 8;
          const arrowEnd = idx < 2 ? boxes[idx + 1]! - 8 : 0;

          return (
            <g key={step.title}>
              <rect
                x={x}
                y={14}
                width={w}
                height={62}
                rx={10}
                fill="var(--hkui-sys-color-surface-lowered)"
                fillOpacity="0.45"
                stroke={stroke}
                strokeWidth="1.25"
              />
              <text
                x={x + 18}
                y={40}
                fontSize="13"
                fontWeight="600"
                fill="var(--hkui-sys-color-text-normal)"
              >
                {step.title}
              </text>
              <text
                x={x + 18}
                y={59}
                fontSize="11.5"
                fill="var(--hkui-sys-color-text-quiet)"
              >
                {step.subtitle}
              </text>
              {idx < 2 ? (
                <g>
                  <line
                    x1={arrowStart}
                    y1={45}
                    x2={arrowEnd}
                    y2={45}
                    stroke="var(--hkui-sys-color-text-quiet)"
                    strokeWidth="1.5"
                  />
                  <path
                    d={`M${arrowEnd - 6} 39l6 6-6 6`}
                    fill="none"
                    stroke="var(--hkui-sys-color-text-quiet)"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

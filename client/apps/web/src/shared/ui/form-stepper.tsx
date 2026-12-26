import type { ReactNode } from "react";
import { Button } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";

export interface FormStepSpec {
  id: string;
  label: string;
}

interface FormStepperProps {
  steps: readonly FormStepSpec[];
  current: number;
  onStepChange?: (nextIndex: number) => void;
}

/**
 * 2~3단계 등록 양식 상단 진행 표시기 (Wave 2 F1 표준).
 * 완료된 이전 단계는 탭해서 바로 되돌아갈 수 있습니다.
 */
export function FormStepper({ steps, current, onStepChange }: FormStepperProps) {
  return (
    <div className="cowork-stepper" aria-label="입력 단계">
      <div className="cowork-stepper-bars" role="presentation">
        {steps.map((step, index) => {
          const state = index < current ? "done" : index === current ? "current" : "upcoming";
          return <span key={step.id} className="cowork-stepper-bar" data-state={state} />;
        })}
      </div>
      <ol className="cowork-stepper-labels">
        {steps.map((step, index) => {
          const state = index < current ? "done" : index === current ? "current" : "upcoming";
          const canJump = Boolean(onStepChange && index < current);
          return (
            <li key={step.id} className="cowork-stepper-label-item" data-state={state}>
              {canJump ? (
                <button
                  type="button"
                  className="cowork-stepper-label-btn"
                  onClick={() => onStepChange?.(index)}
                >
                  <span className="cowork-stepper-num">{index + 1}.</span> {step.label}
                </button>
              ) : (
                <span className="cowork-stepper-label-text" aria-current={state === "current" ? "step" : undefined}>
                  <span className="cowork-stepper-num">{index + 1}.</span> {step.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

interface FormStepFooterProps {
  step: number;
  totalSteps: number;
  hint?: ReactNode;
  canProceed?: boolean;
  submitting?: boolean;
  submitLabel: string;
  onCancel: () => void;
  onBack: () => void;
  onNext: () => void;
}

/**
 * 위자드 하단 표준 액션 바: 첫 단계에서는 취소, 중간 단계에서는 이전/다음, 마지막 단계에서는 제출.
 */
export function FormStepFooter({
  step,
  totalSteps,
  hint,
  canProceed = true,
  submitting = false,
  submitLabel,
  onCancel,
  onBack,
  onNext,
}: FormStepFooterProps) {
  const isFirst = step <= 0;
  const isLast = step >= totalSteps - 1;

  return (
    <div className="cowork-linear-footer cowork-stepper-footer">
      <div className="cowork-stepper-footer-hint">
        {hint ? <span className="cowork-muted">{hint}</span> : null}
      </div>
      <div className="cowork-row cowork-stepper-footer-actions">
        {isFirst ? (
          <Button type="button" variant="plain" size="s" onClick={onCancel}>
            취소
          </Button>
        ) : (
          <Button
            type="button"
            variant="outlined"
            size="s"
            start={<Icon name="chevron-left" size={14} />}
            onClick={onBack}
          >
            이전
          </Button>
        )}

        {isLast ? (
          <Button
            key="step-submit"
            type="submit"
            color="brand"
            variant="accent"
            size="s"
            loading={submitting}
            disabled={!canProceed}
            start={<Icon name="check" size={14} />}
          >
            {submitLabel}
          </Button>
        ) : (
          <Button
            key="step-next"
            type="button"
            color="brand"
            variant="accent"
            size="s"
            disabled={!canProceed}
            end={<Icon name="arrow-right" size={14} />}
            onClick={onNext}
          >
            다음 단계
          </Button>
        )}
      </div>
    </div>
  );
}

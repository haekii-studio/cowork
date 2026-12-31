import { useMemo, useState, type FormEvent } from "react";
import {
  Button,
  Callout,
  DatePicker,
  Field,
  Switch,
  Textarea,
  TextField,
} from "@haekii-studio/ui-react";
import type { KnowledgeSchemaView, OntologyEntityDetail } from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { StructuredAttributesEditor } from "@/shared/ui/structured-attributes";
import { buildEntityKeyRegex } from "./knowledge-queries";

export interface KnowledgeSupersedeSubmitPayload {
  oldEntityKey: string;
  newEntityKey: string;
  title: string;
  summary: string;
  effectiveFrom: string;
  validTo: string | null;
  pinned: boolean;
  attributes: Record<string, unknown>;
  reason?: string;
}

interface KnowledgeSupersedeDialogProps {
  open: boolean;
  source: OntologyEntityDetail | null;
  schema?: KnowledgeSchemaView;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: KnowledgeSupersedeSubmitPayload) => void;
}

export function KnowledgeSupersedeDialog({
  open,
  source,
  schema,
  busy,
  onClose,
  onSubmit,
}: KnowledgeSupersedeDialogProps) {
  return (
    <ResponsiveFormDialog
      id="knowledge-supersede-dialog"
      open={open && Boolean(source)}
      label="무중단 교체"
      size="l"
      placement="top"
      className="cowork-flush-dialog"
      onClose={onClose}
    >
      {open && source ? (
        <KnowledgeSupersedeFormInner
          key={`${source.entityKey}:${source.currentRevisionNo}`}
          source={source}
          schema={schema}
          busy={busy}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </ResponsiveFormDialog>
  );
}

function KnowledgeSupersedeFormInner({
  source,
  schema,
  busy,
  onClose,
  onSubmit,
}: {
  source: OntologyEntityDetail;
  schema?: KnowledgeSchemaView;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: KnowledgeSupersedeSubmitPayload) => void;
}) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [newEntityKey, setNewEntityKey] = useState(`${source.entityKey}-v2`);
  const [title, setTitle] = useState(source.title);
  const [summary, setSummary] = useState(source.summary);
  const [effectiveFrom, setEffectiveFrom] = useState(todayStr);
  const [validTo, setValidTo] = useState("");
  const [pinned, setPinned] = useState(Boolean(source.pinned));
  const [attributesJson, setAttributesJson] = useState(() =>
    JSON.stringify(source.attributes, null, 2),
  );
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const entityKeyRegex = useMemo(() => buildEntityKeyRegex(schema), [schema]);

  const handleSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    setFormError(null);

    const trimmedKey = newEntityKey.trim();
    if (!trimmedKey || trimmedKey === source.entityKey) {
      setFormError("기존 식별자와 다른 새 식별자를 입력해 주세요.");
      return;
    }
    if (!effectiveFrom) {
      setFormError("교체 적용일을 선택해 주세요.");
      return;
    }
    if (validTo && validTo < effectiveFrom) {
      setFormError("만료일은 교체 적용일보다 빠를 수 없어요.");
      return;
    }

    let parsedAttrs: Record<string, unknown>;
    try {
      const candidate = JSON.parse(attributesJson) as unknown;
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
        setFormError("상세 속성은 JSON 객체 형태여야 해요.");
        return;
      }
      parsedAttrs = candidate as Record<string, unknown>;
    } catch {
      setFormError("상세 속성 JSON 형식을 다시 확인해 주세요.");
      return;
    }

    onSubmit({
      oldEntityKey: source.entityKey,
      newEntityKey: trimmedKey,
      title: title.trim(),
      summary: summary.trim(),
      effectiveFrom,
      validTo: validTo || null,
      pinned,
      attributes: parsedAttrs,
      reason: reason.trim() || undefined,
    });
  };

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col h-full min-h-0 max-h-[88dvh]">
      <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-surface shrink-0">
        <div className="min-w-0">
          <h2 className="m-0 text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal truncate">
            무중단 교체 (-1ms)
          </h2>
          <p className="m-0 mt-0.5 text-[12px] text-quiet truncate">
            기존 <span className="cowork-mono">{source.entityKey}</span> 항목을 마감하고 새 항목을 즉시 연결해요.
          </p>
        </div>
        <Button
          type="button"
          variant="plain"
          size="m"
          aria-label="닫기"
          className="rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </Button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 flex flex-col gap-4">
        {formError ? (
          <Callout color="danger" size="s">
            <p className="m-0 text-[13px]">{formError}</p>
          </Callout>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="새 식별자">
            <TextField
              variant="filled"
              size="m"
              className="cowork-mono"
              value={newEntityKey}
              onChange={(e) => setNewEntityKey(e.target.value)}
            />
          </Field>
          <Field label="교체 사유">
            <TextField
              variant="filled"
              size="m"
              placeholder="예: 2027년 신규 정책 전환"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Field label="교체 적용일" description="기존 항목은 직전 시점으로 마감돼요.">
            <DatePicker
              variant="filled"
              size="m"
              placeholder="날짜 선택"
              value={effectiveFrom || null}
              onValueChange={setEffectiveFrom}
            />
          </Field>
          <div className="flex flex-col gap-1">
            <Field label="새 만료일 (선택)">
              <DatePicker
                variant="filled"
                size="m"
                placeholder="날짜 선택"
                min={effectiveFrom || undefined}
                value={validTo || null}
                onValueChange={setValidTo}
              />
            </Field>
            {validTo ? (
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="plain"
                  size="xs"
                  className="text-quiet hover:text-normal"
                  onClick={() => setValidTo("")}
                >
                  지우기
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        <Field label="제목">
          <TextField
            variant="filled"
            size="m"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>

        <Field label="요약">
          <Textarea
            variant="filled"
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        </Field>

        <div className="px-3 py-2.5 rounded-field bg-surface-lowered flex items-center justify-between gap-2">
          <div>
            <div className="text-[13px] font-medium text-normal">핵심 항목 유지</div>
            <div className="text-[11px] text-quiet">
              기존 항목의 핵심 표시는 해제되고 새 항목으로 옮겨가요.
            </div>
          </div>
          <Switch
            size="s"
            checked={pinned}
            onChange={(e) => setPinned(e.target.checked)}
            aria-label="핵심 항목 유지"
          />
        </div>

        <div className="pt-2 border-t border-surface">
          <StructuredAttributesEditor
            jsonText={attributesJson}
            onJsonChange={setAttributesJson}
            rows={8}
            entityKeyRegex={entityKeyRegex}
          />
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-surface bg-surface shrink-0">
        <Button type="button" variant="outlined" size="m" onClick={onClose} disabled={busy}>
          취소
        </Button>
        <Button type="submit" variant="filled" color="brand" size="m" disabled={busy}>
          {busy ? "교체 중..." : "기간 마감하고 교체"}
        </Button>
      </div>
    </form>
  );
}

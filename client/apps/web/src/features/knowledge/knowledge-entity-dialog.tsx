import { useState, type FormEvent } from "react";
import {
  Badge,
  Button,
  Callout,
  DatePicker,
  Field,
  Select,
  Switch,
  Textarea,
  TextField,
} from "@haekii-studio/ui-react";
import type { OntologyDomainGroup, OntologyEntityDetail } from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { StructuredAttributesEditor } from "@/shared/ui/structured-attributes";
import {
  KNOWLEDGE_DOMAIN_MAP,
  KNOWLEDGE_DOMAIN_OPTIONS,
  toDateInputValue,
} from "./knowledge-queries";

export interface KnowledgeEntitySubmitPayload {
  mode: "create" | "edit";
  entityKey: string;
  domainGroup: OntologyDomainGroup;
  title: string;
  summary: string;
  pinned: boolean;
  validFrom: string | null;
  validTo: string | null;
  attributes: Record<string, unknown>;
  reason?: string;
}

interface KnowledgeEntityDialogProps {
  open: boolean;
  editing: OntologyEntityDetail | null;
  canWrite: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: KnowledgeEntitySubmitPayload) => void;
}

export function KnowledgeEntityDialog({
  open,
  editing,
  canWrite,
  busy,
  onClose,
  onSubmit,
}: KnowledgeEntityDialogProps) {
  const formKey = editing
    ? `edit:${editing.entityKey}:${editing.currentRevisionNo}:${open ? "1" : "0"}`
    : `create:${open ? "1" : "0"}`;

  return (
    <ResponsiveFormDialog
      id="knowledge-entity-form-dialog"
      open={open}
      label={editing ? "지식 항목 수정" : "새 지식 항목 추가"}
      size="l"
      placement="top"
      className="cowork-flush-dialog"
      onClose={onClose}
    >
      {open ? (
        <KnowledgeEntityFormInner
          key={formKey}
          editing={editing}
          canWrite={canWrite}
          busy={busy}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </ResponsiveFormDialog>
  );
}

function KnowledgeEntityFormInner({
  editing,
  canWrite,
  busy,
  onClose,
  onSubmit,
}: Omit<KnowledgeEntityDialogProps, "open">) {
  const initialDomain: OntologyDomainGroup = editing?.domainGroup ?? "policies";
  const [domainGroup, setDomainGroup] = useState<OntologyDomainGroup>(initialDomain);
  const [entityKey, setEntityKey] = useState(
    editing?.entityKey ?? KNOWLEDGE_DOMAIN_MAP.get(initialDomain)?.keyPrefix ?? "policy.",
  );
  const [title, setTitle] = useState(editing?.title ?? "");
  const [summary, setSummary] = useState(editing?.summary ?? "");
  const [pinned, setPinned] = useState(Boolean(editing?.pinned));
  const [validFrom, setValidFrom] = useState(toDateInputValue(editing?.validFrom));
  const [validTo, setValidTo] = useState(toDateInputValue(editing?.validTo));
  const [attributesJson, setAttributesJson] = useState(() =>
    JSON.stringify(
      editing?.attributes ?? KNOWLEDGE_DOMAIN_MAP.get(initialDomain)?.template ?? {},
      null,
      2,
    ),
  );
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const handleDomainChange = (nextGroup: OntologyDomainGroup) => {
    setDomainGroup(nextGroup);
    if (editing) return;
    const meta = KNOWLEDGE_DOMAIN_MAP.get(nextGroup);
    if (meta) {
      setEntityKey(meta.keyPrefix);
      setAttributesJson(JSON.stringify(meta.template, null, 2));
    }
  };

  const handleSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    setFormError(null);

    const trimmedKey = entityKey.trim();
    if (!trimmedKey || trimmedKey.length < 3) {
      setFormError("식별자는 3자 이상 입력해 주세요.");
      return;
    }
    if (validFrom && validTo && validTo < validFrom) {
      setFormError("만료일은 적용일보다 빠를 수 없어요.");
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
      mode: editing ? "edit" : "create",
      entityKey: trimmedKey,
      domainGroup,
      title: title.trim(),
      summary: summary.trim(),
      pinned,
      validFrom: validFrom || null,
      validTo: validTo || null,
      attributes: parsedAttrs,
      reason: reason.trim() || undefined,
    });
  };

  const domainMeta = KNOWLEDGE_DOMAIN_MAP.get(domainGroup);

  return (
    <form onSubmit={handleSubmit} className="flex flex-col h-full min-h-0 max-h-[88dvh]">
      <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-surface shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="m-0 text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal truncate">
            {editing ? "지식 항목 수정" : "새 지식 항목 추가"}
          </h2>
          {canWrite ? (
            <Badge color="success" variant="filled" size="xs">
              즉시 반영
            </Badge>
          ) : (
            <Badge color="warning" variant="filled" size="xs">
              검토 대기 제출
            </Badge>
          )}
        </div>
        <Button
          type="button"
          variant="plain"
          size="s"
          aria-label="닫기"
          className="w-8 h-8 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </Button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 flex flex-col gap-5">
        {!canWrite ? (
          <Callout color="warning" size="s">
            <p className="m-0 text-[13px] leading-[1.5]">
              제안 권한으로 저장하면 <strong>검토 대기</strong> 상태로 등록돼요. 승인 권한이 있는 멤버가 확인한 뒤 반영돼요.
            </p>
          </Callout>
        ) : null}

        {formError ? (
          <Callout color="danger" size="s">
            <p className="m-0 text-[13px]">{formError}</p>
          </Callout>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="유형">
            <Select
              variant="filled"
              size="m"
              value={domainGroup}
              disabled={Boolean(editing)}
              onChange={(e) => handleDomainChange(e.target.value as OntologyDomainGroup)}
            >
              {KNOWLEDGE_DOMAIN_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="식별자"
            description={editing ? "식별자는 변경할 수 없어요." : `예: ${domainMeta?.keyPrefix ?? "policy."}deploy-guide`}
          >
            <TextField
              variant="filled"
              size="m"
              disabled={Boolean(editing)}
              className="cowork-mono"
              value={entityKey}
              onChange={(e) => setEntityKey(e.target.value)}
            />
          </Field>

          <Field label="제목">
            <TextField
              variant="filled"
              size="m"
              placeholder="비워 두면 속성에서 자동으로 채워요"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>

          <Field label="변경 사유" description="변경 이력과 롤백 확인 시 표시돼요.">
            <TextField
              variant="filled"
              size="m"
              placeholder="예: 배포 도메인 변경 반영"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </div>

        <Field label="한 줄 요약">
          <Textarea
            variant="filled"
            rows={2}
            placeholder="항목의 역할이나 핵심 기준을 짧게 적어 주세요."
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        </Field>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="flex flex-col gap-1">
            <Field label="적용일 (선택)" description="비워 두면 즉시 적용돼요.">
              <DatePicker
                variant="filled"
                size="m"
                placeholder="날짜 선택"
                value={validFrom || null}
                onValueChange={setValidFrom}
              />
            </Field>
            {validFrom ? (
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="plain"
                  size="xs"
                  className="text-quiet hover:text-normal"
                  onClick={() => setValidFrom("")}
                >
                  지우기
                </Button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <Field label="만료일 (선택)" description="지나면 과거 기록으로 숨겨져요.">
              <DatePicker
                variant="filled"
                size="m"
                placeholder="날짜 선택"
                min={validFrom || undefined}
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

          <div className="h-10 px-3 rounded-field bg-surface-lowered flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-normal leading-tight">핵심 항목</div>
              <div className="text-[11px] text-quiet truncate">에이전트 요약 목차에 포함</div>
            </div>
            <Switch
              size="s"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
              aria-label="핵심 항목 지정"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-surface">
          <StructuredAttributesEditor
            jsonText={attributesJson}
            onJsonChange={setAttributesJson}
            rows={8}
          />
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-surface bg-surface shrink-0">
        <Button type="button" variant="outlined" size="m" onClick={onClose} disabled={busy}>
          취소
        </Button>
        <Button type="submit" variant="filled" color="brand" size="m" disabled={busy}>
          {busy
            ? "저장 중..."
            : editing
              ? canWrite
                ? "수정 반영"
                : "수정 제안"
              : canWrite
                ? "등록하고 반영"
                : "검토 요청 제출"}
        </Button>
      </div>
    </form>
  );
}

import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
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
import { fellowApi } from "@/shared/api/fellow-api";
import type {
  KnowledgeDomainGroup,
  KnowledgeSchemaView,
  OntologyEntityDetail,
} from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { StructuredAttributesEditor } from "@/shared/ui/structured-attributes";
import {
  buildEntityKeyRegex,
  extractExplicitRelations,
  knowledgeQueryKeys,
  resolveEntityTypeMeta,
  toDateInputValue,
  type ExplicitRelationEntry,
} from "./knowledge-queries";

export interface KnowledgeEntitySubmitPayload {
  mode: "create" | "edit";
  entityKey: string;
  domainGroup: KnowledgeDomainGroup;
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
  schema?: KnowledgeSchemaView;
  initialDomainGroup?: KnowledgeDomainGroup;
  canWrite: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: KnowledgeEntitySubmitPayload) => void;
}

export function KnowledgeEntityDialog({
  open,
  editing,
  schema,
  initialDomainGroup,
  canWrite,
  busy,
  onClose,
  onSubmit,
}: KnowledgeEntityDialogProps) {
  const formKey = editing
    ? `edit:${editing.entityKey}:${editing.currentRevisionNo}:${open ? "1" : "0"}`
    : `create:${initialDomainGroup ?? "default"}:${open ? "1" : "0"}`;

  return (
    <ResponsiveFormDialog
      id="knowledge-entity-form-dialog"
      open={open}
      label={editing ? "지식 항목 수정" : "새 지식 항목 추가"}
      size="l"
      placement="top"
      className="fellow-flush-dialog"
      onClose={onClose}
    >
      {open ? (
        <KnowledgeEntityFormInner
          key={formKey}
          editing={editing}
          schema={schema}
          initialDomainGroup={initialDomainGroup}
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
  schema,
  initialDomainGroup,
  canWrite,
  busy,
  onClose,
  onSubmit,
}: Omit<KnowledgeEntityDialogProps, "open">) {
  const entityTypes = schema?.entityTypes ?? [];
  const relationTypes = schema?.relationTypes ?? [];
  const defaultDomain: KnowledgeDomainGroup =
    editing?.domainGroup ?? initialDomainGroup ?? entityTypes[0]?.slug ?? "policies";

  const initialTypeMeta = resolveEntityTypeMeta(schema, defaultDomain);

  const [domainGroup, setDomainGroup] = useState<KnowledgeDomainGroup>(defaultDomain);
  const [entityKey, setEntityKey] = useState(
    editing?.entityKey ?? initialTypeMeta?.keyPrefix ?? `${defaultDomain}.`,
  );
  const [title, setTitle] = useState(editing?.title ?? "");
  const [summary, setSummary] = useState(editing?.summary ?? "");
  const [pinned, setPinned] = useState(Boolean(editing?.pinned));
  const [validFrom, setValidFrom] = useState(toDateInputValue(editing?.validFrom));
  const [validTo, setValidTo] = useState(toDateInputValue(editing?.validTo));
  const [relations, setRelations] = useState<ExplicitRelationEntry[]>(() =>
    editing ? extractExplicitRelations(editing.attributes) : [],
  );
  const [attributesJson, setAttributesJson] = useState(() => {
    const baseAttrs: Record<string, unknown> = editing?.attributes
      ? { ...editing.attributes }
      : { ...(initialTypeMeta?.defaultTemplate ?? {}) };
    delete baseAttrs.relations;
    return JSON.stringify(baseAttrs, null, 2);
  });
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [newRelType, setNewRelType] = useState(relationTypes[0]?.key ?? "references");
  const [newRelTarget, setNewRelTarget] = useState("");

  // 관계 대상 선택 편의를 위한 기존 엔티티 경량 목록
  const candidateEntitiesQuery = useQuery({
    queryKey: knowledgeQueryKeys.list({ size: 100, validity: "active", purpose: "relation-picker" }),
    queryFn: () => fellowApi.ontology.list({ size: 100, validity: "active" }),
    staleTime: 30_000,
  });

  const entityKeyRegex = useMemo(() => buildEntityKeyRegex(schema), [schema]);

  const targetCandidates = useMemo(
    () =>
      (candidateEntitiesQuery.data?.items ?? []).filter(
        (item) => item.entityKey !== editing?.entityKey,
      ),
    [candidateEntitiesQuery.data?.items, editing?.entityKey],
  );

  const domainMeta = resolveEntityTypeMeta(schema, domainGroup);

  const handleDomainChange = (nextGroup: KnowledgeDomainGroup) => {
    setDomainGroup(nextGroup);
    if (editing) return;
    const meta = resolveEntityTypeMeta(schema, nextGroup);
    if (meta) {
      setEntityKey(meta.keyPrefix);
      setAttributesJson(JSON.stringify(meta.defaultTemplate ?? {}, null, 2));
    }
  };

  const handleAddRelation = () => {
    const relKey = newRelType.trim();
    const targetKey = newRelTarget.trim();
    if (!relKey || !targetKey) return;
    if (
      relations.some((entry) => entry.relationType === relKey && entry.toEntityKey === targetKey)
    ) {
      return;
    }
    setRelations((prev) => [...prev, { relationType: relKey, toEntityKey: targetKey }]);
    setNewRelTarget("");
  };

  const handleRemoveRelation = (index: number) => {
    setRelations((prev) => prev.filter((_, idx) => idx !== index));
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
      parsedAttrs = { ...(candidate as Record<string, unknown>) };
    } catch {
      setFormError("상세 속성 JSON 형식을 다시 확인해 주세요.");
      return;
    }

    // TBox 필수 필드 점검(빈 값 시 사전 안내)
    if (domainMeta?.requiredFields.length) {
      const missing = domainMeta.requiredFields.filter((field) => {
        const value = parsedAttrs[field];
        if (value === null || value === undefined) return true;
        if (typeof value === "string") return value.trim().length === 0;
        if (Array.isArray(value)) return value.length === 0;
        return false;
      });
      if (missing.length > 0) {
        setFormError(`필수 속성을 입력해 주세요: ${missing.join(", ")}`);
        return;
      }
    }

    const cleanedRelations = relations
      .map((entry) => ({
        relationType: entry.relationType.trim(),
        toEntityKey: entry.toEntityKey.trim(),
      }))
      .filter((entry) => entry.relationType && entry.toEntityKey);

    if (cleanedRelations.length > 0) {
      parsedAttrs.relations = cleanedRelations;
    } else if (editing && "relations" in editing.attributes) {
      delete parsedAttrs.relations;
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

  const hasDynamicTypes = entityTypes.length > 0;

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col h-full min-h-0 max-h-[88dvh]">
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
              변경 제안 등록
            </Badge>
          )}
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

      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 flex flex-col gap-5">
        {!canWrite ? (
          <Callout color="warning" size="s">
            <p className="m-0 text-[13px] leading-[1.5]">
              제안 권한으로 저장하면 원본을 덮어쓰지 않고 <strong>변경 제안</strong> 대기열에 등록돼요.
              쓰기 권한이 있는 멤버가 검토 후 승인·반영합니다.
            </p>
          </Callout>
        ) : null}

        {formError ? (
          <Callout color="danger" size="s" role="alert">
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
              onChange={(e) => handleDomainChange(e.target.value as KnowledgeDomainGroup)}
            >
              {hasDynamicTypes ? (
                entityTypes.map((opt) => (
                  <option key={opt.slug} value={opt.slug}>
                    {opt.label} ({opt.slug})
                  </option>
                ))
              ) : (
                <option value={domainGroup}>{domainGroup}</option>
              )}
            </Select>
          </Field>

          <Field
            label="식별자"
            description={
              editing
                ? "식별자는 변경할 수 없어요."
                : `접두어: ${domainMeta?.keyPrefix ?? `${domainGroup}.`} (예: ${domainMeta?.keyPrefix ?? `${domainGroup}.`}example)`
            }
          >
            <TextField
              variant="filled"
              size="m"
              disabled={Boolean(editing)}
              className="fellow-mono"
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

          <Field label="변경 사유" description="변경 이력·제안 검토 시 표시돼요.">
            <TextField
              variant="filled"
              size="m"
              placeholder="예: 배포 도메인 변경 반영"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </div>

        {domainMeta?.requiredFields.length ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-quiet">
            <span>필수 속성:</span>
            {domainMeta.requiredFields.map((field) => (
              <Badge key={field} color="neutral" variant="outlined" size="xs">
                {field}
              </Badge>
            ))}
          </div>
        ) : null}

        <Field label="한 줄 요약">
          <Textarea
            variant="filled"
            rows={2}
            placeholder="항목 역할·핵심 기준"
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

        {/* 1급 의미 관계 선택기 (attributes.relations) */}
        <section className="pt-3 border-t border-surface flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-normal">
              의미 관계 연결 ({relations.length})
            </span>
            <span className="text-[11.5px] text-quiet">
              TBox 관계 사전 기반 명시 연결
            </span>
          </div>

          {relations.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              {relations.map((entry, idx) => {
                const relMeta = relationTypes.find((r) => r.key === entry.relationType);
                return (
                  <div
                    key={`${entry.relationType}:${entry.toEntityKey}:${idx}`}
                    className="px-3 py-2 rounded-field bg-surface-lowered flex items-center justify-between gap-2 min-w-0"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Badge color="brand" variant="filled" size="xs" className="shrink-0">
                        {relMeta?.label ?? entry.relationType}
                      </Badge>
                      <span className="fellow-mono text-[12.5px] text-normal truncate">
                        {entry.toEntityKey}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="plain"
                      size="xs"
                      aria-label={`${entry.toEntityKey} 관계 삭제`}
                      className="text-quiet hover:text-danger shrink-0"
                      onClick={() => handleRemoveRelation(idx)}
                    >
                      <Icon name="trash" size={14} />
                    </Button>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="grid grid-cols-1 md:grid-cols-[180px_minmax(0,1fr)_auto] gap-2 items-end">
            <Field label="관계 유형">
              <Select
                variant="filled"
                size="s"
                value={newRelType}
                onChange={(e) => setNewRelType(e.target.value)}
              >
                {relationTypes.length > 0 ? (
                  relationTypes.map((rel) => (
                    <option key={rel.key} value={rel.key}>
                      {rel.label} ({rel.key})
                    </option>
                  ))
                ) : (
                  <option value="references">참조 (references)</option>
                )}
              </Select>
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Field label="기존 항목 선택">
                <Select
                  variant="filled"
                  size="s"
                  value={
                    targetCandidates.some((item) => item.entityKey === newRelTarget)
                      ? newRelTarget
                      : ""
                  }
                  onChange={(e) => setNewRelTarget(e.target.value)}
                >
                  <option value="">직접 입력 또는 선택</option>
                  {targetCandidates.map((item) => (
                    <option key={item.id} value={item.entityKey}>
                      {item.title} ({item.entityKey})
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="대상 식별자">
                <TextField
                  variant="filled"
                  size="s"
                  className="fellow-mono"
                  placeholder="예: role.ops-lead"
                  value={newRelTarget}
                  onChange={(e) => setNewRelTarget(e.target.value)}
                />
              </Field>
            </div>

            <Button
              type="button"
              variant="outlined"
              size="s"
              disabled={!newRelType.trim() || !newRelTarget.trim()}
              start={<Icon name="plus" size={14} />}
              onClick={handleAddRelation}
            >
              관계 추가
            </Button>
          </div>
        </section>

        <div className="pt-3 border-t border-surface">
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
          {busy
            ? "저장 중..."
            : editing
              ? canWrite
                ? "수정 반영"
                : "변경 제안 제출"
              : canWrite
                ? "등록하고 반영"
                : "변경 제안 제출"}
        </Button>
      </div>
    </form>
  );
}

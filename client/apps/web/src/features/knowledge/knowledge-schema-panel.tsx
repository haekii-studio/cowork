import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Field,
  Select,
  Spinner,
  Switch,
  Table,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi } from "@/shared/api/cowork-api";
import type {
  KnowledgeConstraintRuleKind,
  KnowledgeEntityTypeView,
  KnowledgeRelationTypeView,
  KnowledgeSchemaView,
} from "@/shared/api/types";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import {
  getKnowledgeErrorMessage,
  KNOWLEDGE_CONSTRAINT_RULE_LABELS,
  knowledgeQueryKeys,
  resolveSafeIconName,
} from "./knowledge-queries";

interface KnowledgeSchemaPanelProps {
  schema?: KnowledgeSchemaView;
  loading: boolean;
  canWrite: boolean;
}

const RULE_KIND_OPTIONS: ReadonlyArray<{ value: KnowledgeConstraintRuleKind; label: string }> = [
  { value: "required_relation", label: "필수 관계 연결" },
  { value: "required_field", label: "필수 필드 입력" },
  { value: "orphan_warning", label: "미연결 항목 경고" },
  { value: "expiring_soon", label: "만료 임박 알림" },
];

export function KnowledgeSchemaPanel({
  schema,
  loading,
  canWrite,
}: KnowledgeSchemaPanelProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [relModalOpen, setRelModalOpen] = useState(false);
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [deleteTypeTarget, setDeleteTypeTarget] = useState<KnowledgeEntityTypeView | null>(null);
  const [deleteRelTarget, setDeleteRelTarget] = useState<KnowledgeRelationTypeView | null>(null);

  const invalidateAll = () =>
    queryClient.invalidateQueries({ queryKey: knowledgeQueryKeys.root });

  const toggleConstraintMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      coworkApi.ontology.updateConstraint(id, { enabled }),
    onSuccess: async (_res, vars) => {
      await invalidateAll();
      toast.show({
        title: vars.enabled ? "규칙을 활성화했어요" : "규칙을 비활성화했어요",
        color: "neutral",
      });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "규칙 상태를 바꾸지 못했어요"),
        color: "danger",
      });
    },
  });

  const deleteTypeMutation = useMutation({
    mutationFn: (slug: string) => coworkApi.ontology.deleteEntityType(slug),
    onSuccess: async () => {
      await invalidateAll();
      setDeleteTypeTarget(null);
      toast.show({ title: "커스텀 유형을 삭제했어요", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "유형을 삭제하지 못했어요"),
        color: "danger",
      });
    },
  });

  const deleteRelMutation = useMutation({
    mutationFn: (key: string) => coworkApi.ontology.deleteRelationType(key),
    onSuccess: async () => {
      await invalidateAll();
      setDeleteRelTarget(null);
      toast.show({ title: "커스텀 관계를 삭제했어요", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: getKnowledgeErrorMessage(err, "관계를 삭제하지 못했어요"),
        color: "danger",
      });
    },
  });

  if (loading) {
    return (
      <div className="py-16 flex justify-center">
        <Spinner size="s" label="유형 · 규칙 불러오는 중" />
      </div>
    );
  }

  const entityTypes = schema?.entityTypes ?? [];
  const relationTypes = schema?.relationTypes ?? [];
  const constraints = schema?.constraints ?? [];

  return (
    <div className="flex flex-col gap-8 min-w-0">
      {/* 1. 유형 사전 (kb_entity_types) */}
      <section className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-[15px] font-semibold text-normal">
              유형 사전 ({entityTypes.length})
            </h2>
            <p className="m-0 mt-0.5 text-[12.5px] text-quiet">
              지식 항목의 분류, 식별자 접두어, 필수 속성을 정의합니다.
            </p>
          </div>
          {canWrite ? (
            <Button
              type="button"
              variant="outlined"
              size="s"
              start={<Icon name="plus" size={14} />}
              onClick={() => setTypeModalOpen(true)}
            >
              유형 추가
            </Button>
          ) : null}
        </div>

        <Table size="s" data-layout="fixed" aria-label="유형 사전">
          <thead>
            <tr>
              <th className="w-[160px]">유형</th>
              <th className="w-[120px]">접두어</th>
              <th>필수 속성</th>
              <th className="w-[74px]">구분</th>
              {canWrite ? <th className="w-[68px] text-right">작업</th> : null}
            </tr>
          </thead>
          <tbody>
            {entityTypes.map((item) => (
              <tr key={item.slug}>
                <td className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-6 h-6 rounded-[6px] bg-surface-lowered text-quiet inline-flex items-center justify-center shrink-0">
                      <Icon name={resolveSafeIconName(item.icon)} size={13} />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-normal truncate">
                        {item.label}
                      </div>
                      <div className="cowork-mono text-[11px] text-quiet truncate">{item.slug}</div>
                    </div>
                  </div>
                </td>
                <td className="whitespace-nowrap">
                  <span className="cowork-mono text-[12px] text-normal">{item.keyPrefix}</span>
                </td>
                <td className="min-w-0">
                  {item.requiredFields.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {item.requiredFields.map((field) => (
                        <Badge key={field} color="neutral" variant="outlined" size="xs">
                          {field}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[12px] text-quiet">없음</span>
                  )}
                </td>
                <td className="whitespace-nowrap">
                  <Badge color={item.isCore ? "brand" : "neutral"} variant="filled" size="xs">
                    {item.isCore ? "코어" : "커스텀"}
                  </Badge>
                </td>
                {canWrite ? (
                  <td className="text-right whitespace-nowrap">
                    {item.isCore ? (
                      <span className="text-[11px] text-quiet">보호됨</span>
                    ) : (
                      <Button
                        type="button"
                        variant="plain"
                        size="xs"
                        className="text-quiet hover:text-danger"
                        aria-label={`${item.label} 삭제`}
                        onClick={() => setDeleteTypeTarget(item)}
                      >
                        <Icon name="trash" size={14} />
                      </Button>
                    )}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      {/* 2. 의미 관계 사전 (kb_relation_types) */}
      <section className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-[15px] font-semibold text-normal">
              의미 관계 사전 ({relationTypes.length})
            </h2>
            <p className="m-0 mt-0.5 text-[12.5px] text-quiet">
              항목 간 연결 의미와 역방향 라벨을 정의합니다.
            </p>
          </div>
          {canWrite ? (
            <Button
              type="button"
              variant="outlined"
              size="s"
              start={<Icon name="plus" size={14} />}
              onClick={() => setRelModalOpen(true)}
            >
              관계 추가
            </Button>
          ) : null}
        </div>

        <Table size="s" data-layout="fixed" aria-label="의미 관계 사전">
          <thead>
            <tr>
              <th className="w-[170px]">관계 키</th>
              <th className="w-[140px]">정방향 / 역방향</th>
              <th>허용 범위</th>
              <th className="w-[74px]">구분</th>
              {canWrite ? <th className="w-[68px] text-right">작업</th> : null}
            </tr>
          </thead>
          <tbody>
            {relationTypes.map((rel) => (
              <tr key={rel.key}>
                <td className="min-w-0">
                  <span className="cowork-mono text-[12px] text-normal truncate block">
                    {rel.key}
                  </span>
                </td>
                <td className="whitespace-nowrap">
                  <span className="text-[12.5px] text-normal">{rel.label}</span>
                  <span className="text-[11.5px] text-quiet ml-1">/ {rel.inverseLabel}</span>
                </td>
                <td className="min-w-0">
                  <span className="text-[12px] text-quiet truncate block">
                    {(rel.fromTypes.length ? rel.fromTypes.join(", ") : "*") +
                      " → " +
                      (rel.toTypes.length ? rel.toTypes.join(", ") : "*")}
                  </span>
                </td>
                <td className="whitespace-nowrap">
                  <Badge color={rel.isCore ? "brand" : "neutral"} variant="filled" size="xs">
                    {rel.isCore ? "코어" : "커스텀"}
                  </Badge>
                </td>
                {canWrite ? (
                  <td className="text-right whitespace-nowrap">
                    {rel.isCore ? (
                      <span className="text-[11px] text-quiet">보호됨</span>
                    ) : (
                      <Button
                        type="button"
                        variant="plain"
                        size="xs"
                        className="text-quiet hover:text-danger"
                        aria-label={`${rel.label} 삭제`}
                        onClick={() => setDeleteRelTarget(rel)}
                      >
                        <Icon name="trash" size={14} />
                      </Button>
                    )}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      {/* 3. 점검 규칙 (kb_constraints) */}
      <section className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-[15px] font-semibold text-normal">
              점검 규칙 ({constraints.length})
            </h2>
            <p className="m-0 mt-0.5 text-[12.5px] text-quiet">
              보안 키 실물 차단 규칙은 코어 불변식으로 잠겨 있어 끌 수 없습니다.
            </p>
          </div>
          {canWrite ? (
            <Button
              type="button"
              variant="outlined"
              size="s"
              start={<Icon name="plus" size={14} />}
              onClick={() => setRuleModalOpen(true)}
            >
              규칙 추가
            </Button>
          ) : null}
        </div>

        <Table size="s" data-layout="fixed" aria-label="점검 규칙">
          <thead>
            <tr>
              <th>규칙</th>
              <th className="w-[100px]">대상 유형</th>
              <th className="w-[140px]">종류</th>
              <th className="w-[96px] text-right">상태</th>
            </tr>
          </thead>
          <tbody>
            {constraints.map((rule) => (
              <tr key={rule.id}>
                <td className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {rule.isLocked ? (
                      <Icon
                        name="lock"
                        variant="duotone"
                        size={13}
                        className="text-danger shrink-0"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="text-[13px] font-medium text-normal truncate">
                      {rule.label}
                    </span>
                    {rule.isLocked ? (
                      <Badge color="danger" variant="filled" size="xs" className="shrink-0">
                        잠금
                      </Badge>
                    ) : null}
                  </div>
                  <div className="cowork-mono text-[11px] text-quiet truncate">{rule.code}</div>
                </td>
                <td className="whitespace-nowrap">
                  <Badge color="neutral" variant="outlined" size="xs">
                    {rule.targetType || "*"}
                  </Badge>
                </td>
                <td className="whitespace-nowrap">
                  <span className="text-[12px] text-quiet">
                    {KNOWLEDGE_CONSTRAINT_RULE_LABELS[rule.ruleKind] ?? rule.ruleKind}
                  </span>
                </td>
                <td className="text-right whitespace-nowrap">
                  <div className="inline-flex items-center justify-end gap-2">
                    <Switch
                      size="s"
                      checked={rule.enabled}
                      disabled={!canWrite || rule.isLocked || toggleConstraintMutation.isPending}
                      aria-label={`${rule.label} 활성화 전환`}
                      onChange={(e) =>
                        toggleConstraintMutation.mutate({
                          id: rule.id,
                          enabled: e.target.checked,
                        })
                      }
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      <AddEntityTypeDialog
        open={typeModalOpen}
        onClose={() => setTypeModalOpen(false)}
        onCreated={() => void invalidateAll()}
      />

      <AddRelationTypeDialog
        open={relModalOpen}
        onClose={() => setRelModalOpen(false)}
        onCreated={() => void invalidateAll()}
      />

      <AddConstraintDialog
        open={ruleModalOpen}
        entityTypes={entityTypes}
        relationTypes={relationTypes}
        onClose={() => setRuleModalOpen(false)}
        onCreated={() => void invalidateAll()}
      />

      <ConfirmAlertDialog
        id="knowledge-delete-entity-type-dialog"
        open={Boolean(deleteTypeTarget)}
        title="커스텀 유형 삭제"
        description={
          deleteTypeTarget
            ? `'${deleteTypeTarget.label}(${deleteTypeTarget.slug})' 유형을 삭제할까요? 유형 정의만 삭제되며 기존 항목 데이터는 유지됩니다.`
            : ""
        }
        confirmLabel="삭제"
        confirmColor="danger"
        loading={deleteTypeMutation.isPending}
        onCancel={() => setDeleteTypeTarget(null)}
        onConfirm={() => {
          if (deleteTypeTarget) deleteTypeMutation.mutate(deleteTypeTarget.slug);
        }}
      />

      <ConfirmAlertDialog
        id="knowledge-delete-relation-type-dialog"
        open={Boolean(deleteRelTarget)}
        title="커스텀 관계 삭제"
        description={
          deleteRelTarget
            ? `'${deleteRelTarget.label}(${deleteRelTarget.key})' 관계를 삭제할까요?`
            : ""
        }
        confirmLabel="삭제"
        confirmColor="danger"
        loading={deleteRelMutation.isPending}
        onCancel={() => setDeleteRelTarget(null)}
        onConfirm={() => {
          if (deleteRelTarget) deleteRelMutation.mutate(deleteRelTarget.key);
        }}
      />
    </div>
  );
}

function AddEntityTypeDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const toast = useToast();
  const [slug, setSlug] = useState("");
  const [label, setLabel] = useState("");
  const [keyPrefix, setKeyPrefix] = useState("");
  const [namespace, setNamespace] = useState("");
  const [requiredFields, setRequiredFields] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () => {
      const cleanSlug = slug.trim();
      const rawPrefix = keyPrefix.trim();
      const normalizedPrefix = rawPrefix.endsWith(".") ? rawPrefix : `${rawPrefix}.`;
      const prefixNamespace = normalizedPrefix.split(".")[0]?.trim() || "";
      const resolvedNamespace =
        namespace.trim() || prefixNamespace || cleanSlug.replace(/s$/, "") || cleanSlug;
      return coworkApi.ontology.createEntityType({
        slug: cleanSlug,
        label: label.trim(),
        keyPrefix: normalizedPrefix,
        namespace: resolvedNamespace,
        description: description.trim() || undefined,
        requiredFields: requiredFields
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      });
    },
    onSuccess: () => {
      toast.show({ title: "새 유형을 추가했어요", color: "success" });
      setSlug("");
      setLabel("");
      setKeyPrefix("");
      setNamespace("");
      setRequiredFields("");
      setDescription("");
      setError(null);
      onCreated();
      onClose();
    },
    onError: (err) => setError(getKnowledgeErrorMessage(err, "유형을 추가하지 못했어요")),
  });

  const handleSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!slug.trim() || !label.trim() || !keyPrefix.trim()) {
      setError("슬러그, 표시 이름, 접두어를 모두 입력해 주세요.");
      return;
    }
    setError(null);
    createMutation.mutate();
  };

  return (
    <ResponsiveFormDialog
      id="knowledge-add-entity-type-dialog"
      open={open}
      label="새 유형 추가"
      size="m"
      onClose={onClose}
    >
      <form noValidate onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="m-0 text-[16px] font-semibold text-normal">새 유형 추가</h3>
          <Button type="button" variant="plain" size="s" aria-label="닫기" onClick={onClose}>
            <Icon name="close" size={16} />
          </Button>
        </div>
        {error ? (
          <Callout color="danger" size="s">
            <p className="m-0 text-[12.5px]">{error}</p>
          </Callout>
        ) : null}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="슬러그" required description="예: vendors">
            <TextField
              variant="filled"
              size="s"
              className="cowork-mono"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          </Field>
          <Field label="표시 이름" required description="예: 협력사">
            <TextField
              variant="filled"
              size="s"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>
          <Field label="식별자 접두어" required description="예: vendor.">
            <TextField
              variant="filled"
              size="s"
              className="cowork-mono"
              value={keyPrefix}
              onChange={(e) => setKeyPrefix(e.target.value)}
            />
          </Field>
          <Field label="네임스페이스 (선택)" description="비워 두면 자동 지정">
            <TextField
              variant="filled"
              size="s"
              className="cowork-mono"
              value={namespace}
              onChange={(e) => setNamespace(e.target.value)}
            />
          </Field>
        </div>
        <Field label="필수 속성 (선택)" description="쉼표(,)로 구분 (예: name, owner)">
          <TextField
            variant="filled"
            size="s"
            value={requiredFields}
            onChange={(e) => setRequiredFields(e.target.value)}
          />
        </Field>
        <Field label="설명 (선택)">
          <Textarea
            variant="filled"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outlined" size="s" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" variant="filled" color="brand" size="s" disabled={createMutation.isPending}>
            {createMutation.isPending ? "추가 중..." : "유형 추가"}
          </Button>
        </div>
      </form>
    </ResponsiveFormDialog>
  );
}

function AddRelationTypeDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const toast = useToast();
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [inverseLabel, setInverseLabel] = useState("");
  const [fromTypes, setFromTypes] = useState("");
  const [toTypes, setToTypes] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () =>
      coworkApi.ontology.createRelationType({
        key: key.trim(),
        label: label.trim(),
        inverseLabel: inverseLabel.trim(),
        fromTypes: fromTypes.split(",").map((s) => s.trim()).filter(Boolean),
        toTypes: toTypes.split(",").map((s) => s.trim()).filter(Boolean),
        description: description.trim() || undefined,
      }),
    onSuccess: () => {
      toast.show({ title: "새 관계를 추가했어요", color: "success" });
      setKey("");
      setLabel("");
      setInverseLabel("");
      setFromTypes("");
      setToTypes("");
      setDescription("");
      setError(null);
      onCreated();
      onClose();
    },
    onError: (err) => setError(getKnowledgeErrorMessage(err, "관계를 추가하지 못했어요")),
  });

  const handleSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!key.trim() || !label.trim() || !inverseLabel.trim()) {
      setError("관계 키, 정방향 라벨, 역방향 라벨을 모두 입력해 주세요.");
      return;
    }
    setError(null);
    createMutation.mutate();
  };

  return (
    <ResponsiveFormDialog
      id="knowledge-add-relation-type-dialog"
      open={open}
      label="새 관계 추가"
      size="m"
      onClose={onClose}
    >
      <form noValidate onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="m-0 text-[16px] font-semibold text-normal">새 관계 추가</h3>
          <Button type="button" variant="plain" size="s" aria-label="닫기" onClick={onClose}>
            <Icon name="close" size={16} />
          </Button>
        </div>
        {error ? (
          <Callout color="danger" size="s">
            <p className="m-0 text-[12.5px]">{error}</p>
          </Callout>
        ) : null}
        <Field label="관계 키" required description="예: contracted_with">
          <TextField
            variant="filled"
            size="s"
            className="cowork-mono"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="정방향 라벨" required description="예: 계약함">
            <TextField
              variant="filled"
              size="s"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>
          <Field label="역방향 라벨" required description="예: 계약 대상">
            <TextField
              variant="filled"
              size="s"
              value={inverseLabel}
              onChange={(e) => setInverseLabel(e.target.value)}
            />
          </Field>
          <Field label="출발 유형 (선택)" description="쉼표 구분, 비우면 전체">
            <TextField
              variant="filled"
              size="s"
              value={fromTypes}
              onChange={(e) => setFromTypes(e.target.value)}
            />
          </Field>
          <Field label="도착 유형 (선택)" description="쉼표 구분, 비우면 전체">
            <TextField
              variant="filled"
              size="s"
              value={toTypes}
              onChange={(e) => setToTypes(e.target.value)}
            />
          </Field>
        </div>
        <Field label="설명 (선택)">
          <Textarea
            variant="filled"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outlined" size="s" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" variant="filled" color="brand" size="s" disabled={createMutation.isPending}>
            {createMutation.isPending ? "추가 중..." : "관계 추가"}
          </Button>
        </div>
      </form>
    </ResponsiveFormDialog>
  );
}

function AddConstraintDialog({
  open,
  entityTypes,
  relationTypes,
  onClose,
  onCreated,
}: {
  open: boolean;
  entityTypes: KnowledgeEntityTypeView[];
  relationTypes: KnowledgeRelationTypeView[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const toast = useToast();
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [targetType, setTargetType] = useState(entityTypes[0]?.slug ?? "services");
  const [ruleKind, setRuleKind] = useState<KnowledgeConstraintRuleKind>("required_relation");
  const [paramValue, setParamValue] = useState(relationTypes[0]?.key ?? "owned_by");
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () => {
      const config: Record<string, unknown> = {};
      if (ruleKind === "required_relation") config.relationType = paramValue.trim();
      if (ruleKind === "required_field") config.field = paramValue.trim();
      if (ruleKind === "expiring_soon") config.days = Number(paramValue) || 14;
      return coworkApi.ontology.createConstraint({
        code: code.trim(),
        label: label.trim(),
        targetType,
        ruleKind,
        config,
        enabled: true,
      });
    },
    onSuccess: () => {
      toast.show({ title: "새 점검 규칙을 추가했어요", color: "success" });
      setCode("");
      setLabel("");
      setError(null);
      onCreated();
      onClose();
    },
    onError: (err) => setError(getKnowledgeErrorMessage(err, "규칙을 추가하지 못했어요")),
  });

  const handleSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!code.trim() || !label.trim()) {
      setError("규칙 코드와 이름을 입력해 주세요.");
      return;
    }
    setError(null);
    createMutation.mutate();
  };

  return (
    <ResponsiveFormDialog
      id="knowledge-add-constraint-dialog"
      open={open}
      label="새 점검 규칙 추가"
      size="m"
      onClose={onClose}
    >
      <form noValidate onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="m-0 text-[16px] font-semibold text-normal">새 점검 규칙 추가</h3>
          <Button type="button" variant="plain" size="s" aria-label="닫기" onClick={onClose}>
            <Icon name="close" size={16} />
          </Button>
        </div>
        {error ? (
          <Callout color="danger" size="s">
            <p className="m-0 text-[12.5px]">{error}</p>
          </Callout>
        ) : null}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="규칙 코드" required description="예: services_need_host">
            <TextField
              variant="filled"
              size="s"
              className="cowork-mono"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <Field label="규칙 이름" required>
            <TextField
              variant="filled"
              size="s"
              placeholder="예: 서비스 호스트 연결 필수"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>
          <Field label="대상 유형">
            <Select
              variant="filled"
              size="s"
              value={targetType}
              onChange={(e) => setTargetType(e.target.value)}
            >
              <option value="*">전체 (*)</option>
              {entityTypes.map((et) => (
                <option key={et.slug} value={et.slug}>
                  {et.label} ({et.slug})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="규칙 종류">
            <Select
              variant="filled"
              size="s"
              value={ruleKind}
              onChange={(e) => {
                const nextKind = e.target.value as KnowledgeConstraintRuleKind;
                setRuleKind(nextKind);
                if (nextKind === "expiring_soon") {
                  setParamValue("14");
                } else if (nextKind === "required_field") {
                  setParamValue("");
                } else if (nextKind === "required_relation") {
                  setParamValue(relationTypes[0]?.key ?? "owned_by");
                } else {
                  setParamValue("");
                }
              }}
            >
              {RULE_KIND_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {ruleKind === "required_relation" ? (
          <Field label="필수 관계">
            <Select
              variant="filled"
              size="s"
              value={paramValue}
              onChange={(e) => setParamValue(e.target.value)}
            >
              {relationTypes.map((rt) => (
                <option key={rt.key} value={rt.key}>
                  {rt.label} ({rt.key})
                </option>
              ))}
            </Select>
          </Field>
        ) : ruleKind === "required_field" ? (
          <Field label="필수 속성 이름">
            <TextField
              variant="filled"
              size="s"
              className="cowork-mono"
              placeholder="예: owner"
              value={paramValue}
              onChange={(e) => setParamValue(e.target.value)}
            />
          </Field>
        ) : ruleKind === "expiring_soon" ? (
          <Field label="경고 기준 일수">
            <TextField
              variant="filled"
              size="s"
              value={paramValue}
              onChange={(e) => setParamValue(e.target.value)}
            />
          </Field>
        ) : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outlined" size="s" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" variant="filled" color="brand" size="s" disabled={createMutation.isPending}>
            {createMutation.isPending ? "추가 중..." : "규칙 추가"}
          </Button>
        </div>
      </form>
    </ResponsiveFormDialog>
  );
}

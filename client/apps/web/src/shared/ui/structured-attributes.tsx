import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Badge,
  Button,
  Field,
  SegmentedControl,
  Switch,
  Textarea,
  TextField,
} from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";

const ATTRIBUTE_LABELS: Record<string, string> = {
  name: "이름",
  title: "제목",
  domain: "도메인",
  provider: "제공자",
  repo: "저장소",
  visibility: "공개 범위",
  owner: "담당 역할",
  policies: "적용 정책",
  scope: "적용 범위",
  rule: "핵심 규칙",
  email: "이메일",
  purpose: "용도",
  env: "환경변수 이름",
  stored_in: "보관 위치",
  term: "용어",
  meaning: "정의",
  approves: "승인 권한",
  description: "설명",
  url: "주소",
  notes: "비고",
};

/** 스키마 미지정 시 사용하는 기본 식별자(prefix.name) 패턴입니다. */
const DEFAULT_ENTITY_KEY_RE = /^[a-z][a-z0-9_-]*\.[a-z0-9._-]+$/;

function labelForKey(key: string): string {
  return ATTRIBUTE_LABELS[key] ?? key;
}

function renderValue(value: unknown, entityKeyRegex: RegExp) {
  if (value === null || value === undefined || value === "") {
    return <span className="fellow-muted">-</span>;
  }
  if (typeof value === "boolean") {
    return (
      <Badge color={value ? "success" : "neutral"} variant="outlined" size="xs">
        {value ? "예" : "아니오"}
      </Badge>
    );
  }
  if (typeof value === "string") {
    if (entityKeyRegex.test(value)) {
      return (
        <Link to="/knowledge" search={{ key: value }} className="fellow-feed-entity-chip">
          <Icon name="layers" variant="duotone" size={12} />
          <span className="fellow-mono">{value}</span>
        </Link>
      );
    }
    return <span style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{value}</span>;
  }
  if (typeof value === "number") {
    return <span className="fellow-mono fellow-tabular">{value}</span>;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="fellow-muted">(비어 있음)</span>;
    const allPrimitive = value.every(
      (item) => typeof item === "string" || typeof item === "number",
    );
    if (allPrimitive) {
      return (
        <div className="fellow-feed-chips">
          {value.map((item, idx) => {
            const text = String(item);
            if (entityKeyRegex.test(text)) {
              return (
                <Link
                  key={`${text}-${idx}`}
                  to="/knowledge"
                  search={{ key: text }}
                  className="fellow-feed-entity-chip"
                >
                  <Icon name="layers" variant="duotone" size={12} />
                  <span className="fellow-mono">{text}</span>
                </Link>
              );
            }
            return (
              <Badge key={`${text}-${idx}`} color="neutral" variant="outlined" size="xs">
                {text}
              </Badge>
            );
          })}
        </div>
      );
    }
    return <pre className="fellow-code">{JSON.stringify(value, null, 2)}</pre>;
  }
  return <pre className="fellow-code">{JSON.stringify(value, null, 2)}</pre>;
}

/**
 * 지식베이스 속성(JSONB)을 비개발자도 읽기 쉬운 항목 목록으로 렌더링하고,
 * 필요 시 하단에서 원본 JSON을 접어 볼 수 있습니다.
 */
export function StructuredAttributesView({
  attributes,
  excludeKeys = [],
  entityKeyRegex = DEFAULT_ENTITY_KEY_RE,
}: {
  attributes: Record<string, unknown>;
  excludeKeys?: readonly string[];
  entityKeyRegex?: RegExp;
}) {
  const excluded = new Set(excludeKeys);
  const entries = Object.entries(attributes).filter(([key]) => !excluded.has(key));

  return (
    <div className="fellow-stack-m">
      {entries.length === 0 ? (
        <div className="fellow-muted">기록된 속성이 없습니다.</div>
      ) : (
        <dl className="fellow-attr-dl">
          {entries.map(([key, value]) => (
            <div key={key} className="fellow-attr-row">
              <dt className="fellow-attr-key">
                <span>{labelForKey(key)}</span>
                {ATTRIBUTE_LABELS[key] ? <span className="fellow-mono fellow-muted">{key}</span> : null}
              </dt>
              <dd className="fellow-attr-val">{renderValue(value, entityKeyRegex)}</dd>
            </div>
          ))}
        </dl>
      )}

      <details className="fellow-details-disclosure">
        <summary>원본 JSON 보기</summary>
        <pre className="fellow-code" style={{ marginTop: "var(--hkui-sys-space-xs)" }}>
          {JSON.stringify(attributes, null, 2)}
        </pre>
      </details>
    </div>
  );
}

interface StructuredAttributesEditorProps {
  jsonText: string;
  onJsonChange: (nextJson: string) => void;
  rows?: number;
  entityKeyRegex?: RegExp;
}

/**
 * 폼 편집(기본)과 JSON 직접 편집(보조)을 전환하는 지식베이스 속성 편집기.
 * 단순 문자열·목록·불리언 필드를 코드 없이 수정할 수 있습니다.
 */
export function StructuredAttributesEditor({
  jsonText,
  onJsonChange,
  rows = 10,
}: StructuredAttributesEditorProps) {
  const [mode, setMode] = useState<"form" | "json">("form");
  const [addingField, setAddingField] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newVal, setNewVal] = useState("");

  let parsedObj: Record<string, unknown> | null = null;
  try {
    const candidate = JSON.parse(jsonText) as unknown;
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      parsedObj = candidate as Record<string, unknown>;
    }
  } catch {
    parsedObj = null;
  }

  const updateKey = (key: string, nextValue: unknown) => {
    if (!parsedObj) return;
    const next = { ...parsedObj, [key]: nextValue };
    onJsonChange(JSON.stringify(next, null, 2));
  };

  const removeKey = (key: string) => {
    if (!parsedObj) return;
    const next = { ...parsedObj };
    delete next[key];
    onJsonChange(JSON.stringify(next, null, 2));
  };

  const handleAddField = () => {
    const cleanKey = newKey.trim();
    if (!cleanKey || !parsedObj) return;
    const next = { ...parsedObj, [cleanKey]: newVal.trim() };
    onJsonChange(JSON.stringify(next, null, 2));
    setNewKey("");
    setNewVal("");
    setAddingField(false);
  };

  const effectiveMode = parsedObj ? mode : "json";

  return (
    <div className="fellow-stack-s">
      <div className="fellow-row-between">
        <span className="fellow-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
          상세 내용
        </span>
        <SegmentedControl
          label="속성 편집 방식"
          size="s"
          fit="content"
          value={effectiveMode}
          onValueChange={(next) => setMode(next as "form" | "json")}
          options={[
            { value: "form", label: "간편 입력", disabled: !parsedObj },
            { value: "json", label: "JSON" },
          ]}
        />
      </div>

      {effectiveMode === "form" && parsedObj ? (
        <div className="fellow-stack-s">
          {Object.entries(parsedObj).map(([key, value]) => {
            const label = labelForKey(key);

            if (typeof value === "boolean") {
              return (
                <div key={key} className="fellow-row-between fellow-attr-bool-row">
                  <label className="fellow-switch-label">
                    <Switch
                      size="s"
                      checked={value}
                      onChange={(e) => updateKey(key, e.target.checked)}
                    />
                    <span>{label}</span>
                  </label>
                  <Button
                    type="button"
                    variant="plain"
                    size="s"
                    className="fellow-attr-del-btn"
                    aria-label={`${label} 항목 삭제`}
                    onClick={() => removeKey(key)}
                  >
                    <Icon name="trash" size={14} />
                  </Button>
                </div>
              );
            }

            if (
              Array.isArray(value) &&
              value.every((item) => typeof item === "string" || typeof item === "number")
            ) {
              return (
                <div key={key} className="fellow-attr-field-row">
                  <Field label={label} description="쉼표(,)로 여러 값을 구분합니다">
                    <TextField
                      variant="filled"
                      size="m"
                      value={value.map(String).join(", ")}
                      onChange={(e) =>
                        updateKey(
                          key,
                          e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        )
                      }
                    />
                  </Field>
                  <Button
                    type="button"
                    variant="plain"
                    size="m"
                    className="fellow-attr-del-btn"
                    aria-label={`${label} 항목 삭제`}
                    onClick={() => removeKey(key)}
                  >
                    <Icon name="trash" size={14} />
                  </Button>
                </div>
              );
            }

            if (typeof value === "string" || typeof value === "number" || value === null) {
              const text = value === null ? "" : String(value);
              const multiline = text.includes("\n") || text.length > 80 || key === "rule" || key === "meaning" || key === "description";
              return (
                <div key={key} className="fellow-attr-field-row">
                  <Field label={label}>
                    {multiline ? (
                      <Textarea
                        variant="filled"
                        rows={3}
                        size="m"
                        value={text}
                        onChange={(e) => updateKey(key, e.target.value)}
                      />
                    ) : (
                      <TextField
                        variant="filled"
                        size="m"
                        value={text}
                        onChange={(e) =>
                          updateKey(
                            key,
                            typeof value === "number" && e.target.value !== "" && !Number.isNaN(Number(e.target.value))
                              ? Number(e.target.value)
                              : e.target.value,
                          )
                        }
                      />
                    )}
                  </Field>
                  <Button
                    type="button"
                    variant="plain"
                    size="m"
                    className="fellow-attr-del-btn"
                    aria-label={`${label} 항목 삭제`}
                    onClick={() => removeKey(key)}
                  >
                    <Icon name="trash" size={14} />
                  </Button>
                </div>
              );
            }

            return (
              <div key={key} className="fellow-attr-field-row">
                <Field label={label}>
                  <Textarea
                    variant="filled"
                    rows={3}
                    size="s"
                    className="fellow-mono"
                    value={JSON.stringify(value, null, 2)}
                    onChange={(e) => {
                      try {
                        updateKey(key, JSON.parse(e.target.value));
                      } catch {
                        // 중첩 JSON 입력 중에는 JSON 탭에서 편집할 수 있도록 유지
                      }
                    }}
                  />
                </Field>
                <Button
                  type="button"
                  variant="plain"
                  size="m"
                  className="fellow-attr-del-btn"
                  aria-label={`${label} 항목 삭제`}
                  onClick={() => removeKey(key)}
                >
                  <Icon name="trash" size={14} />
                </Button>
              </div>
            );
          })}

          {addingField ? (
            <div className="fellow-attr-add-panel">
              <div style={{ flex: "1 1 130px" }}>
                <TextField
                  variant="filled"
                  size="s"
                  aria-label="새 속성 이름"
                  placeholder="항목 이름 (예: notes)"
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                />
              </div>
              <div style={{ flex: "2 1 190px" }}>
                <TextField
                  variant="filled"
                  size="s"
                  aria-label="새 속성 값"
                  placeholder="내용 입력"
                  value={newVal}
                  onChange={(e) => setNewVal(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddField();
                    }
                  }}
                />
              </div>
              <Button
                type="button"
                variant="filled"
                color="brand"
                size="s"
                disabled={!newKey.trim()}
                onClick={handleAddField}
              >
                추가
              </Button>
              <Button
                type="button"
                variant="plain"
                size="s"
                onClick={() => {
                  setAddingField(false);
                  setNewKey("");
                  setNewVal("");
                }}
              >
                취소
              </Button>
            </div>
          ) : (
            <div>
              <Button
                type="button"
                variant="plain"
                size="xs"
                start={<Icon name="plus" size={14} />}
                onClick={() => setAddingField(true)}
              >
                속성 추가
              </Button>
            </div>
          )}
        </div>
      ) : (
        <Textarea
          variant="filled"
          rows={rows}
          resize="vertical"
          aria-label="속성 JSON"
          value={jsonText}
          onChange={(e) => onJsonChange(e.target.value)}
          className="fellow-mono"
        />
      )}
    </div>
  );
}

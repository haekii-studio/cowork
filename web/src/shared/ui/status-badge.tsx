import { Badge } from "@haekii-studio/ui-react";
import type {
  CatalogItemType,
  CatalogRuntime,
  CatalogVisibility,
  ContextDriftStatus,
  OntologyDomainGroup,
  OntologyStatus,
} from "@/shared/api/types";

export const ONTOLOGY_STATUS_LABELS: Record<OntologyStatus, string> = {
  verified: "승인됨",
  inferred: "자동 추출",
  "needs-review": "검토 필요",
};

export const DOMAIN_GROUP_LABELS: Record<OntologyDomainGroup, string> = {
  products: "제품",
  domains: "도메인",
  accounts: "계정",
  secrets: "보안 키",
  policies: "정책",
  roles: "역할",
  glossary: "용어",
  hr: "인사",
};

export const CATALOG_TYPE_LABELS: Record<CatalogItemType, string> = {
  guide: "가이드",
  skill: "스킬",
  mcp: "MCP",
  bundle: "번들",
};

export const CATALOG_RUNTIME_LABELS: Record<CatalogRuntime, string> = {
  workspace: "코딩 에이전트",
  assistant: "AI 비서",
  universal: "공통",
};

export function OntologyStatusBadge({ status }: { status: OntologyStatus }) {
  if (status === "verified") {
    return (
      <Badge color="success" variant="filled-outlined" size="s">
        {ONTOLOGY_STATUS_LABELS.verified}
      </Badge>
    );
  }
  if (status === "inferred") {
    return (
      <Badge color="warning" variant="filled-outlined" size="s">
        {ONTOLOGY_STATUS_LABELS.inferred}
      </Badge>
    );
  }
  return (
    <Badge color="danger" variant="filled-outlined" size="s">
      {ONTOLOGY_STATUS_LABELS["needs-review"]}
    </Badge>
  );
}

export function VisibilityBadge({
  visibility,
}: {
  visibility: CatalogVisibility | "private" | "internal";
}) {
  if (visibility === "public") {
    return (
      <Badge color="brand" variant="outlined" size="s">
        외부 공개
      </Badge>
    );
  }
  if (visibility === "internal") {
    return (
      <Badge color="neutral" variant="filled" size="s">
        내부 전용
      </Badge>
    );
  }
  return (
    <Badge color="neutral" variant="filled" size="s">
      사내 전용
    </Badge>
  );
}

export function CatalogTypeBadge({ itemType }: { itemType: CatalogItemType }) {
  const color =
    itemType === "guide"
      ? "neutral"
      : itemType === "skill"
        ? "brand"
        : itemType === "mcp"
          ? "success"
          : "warning";
  return (
    <Badge color={color} variant="filled" size="s" shape="rounded">
      {CATALOG_TYPE_LABELS[itemType]}
    </Badge>
  );
}

export function RuntimeBadge({ runtime }: { runtime: CatalogRuntime }) {
  if (runtime === "assistant") {
    return (
      <Badge color="success" variant="filled-outlined" size="xs">
        {CATALOG_RUNTIME_LABELS.assistant}
      </Badge>
    );
  }
  if (runtime === "universal") {
    return (
      <Badge color="brand" variant="filled-outlined" size="xs">
        {CATALOG_RUNTIME_LABELS.universal}
      </Badge>
    );
  }
  return (
    <Badge color="neutral" variant="outlined" size="xs">
      {CATALOG_RUNTIME_LABELS.workspace}
    </Badge>
  );
}

export function DriftStatusBadge({ status }: { status: ContextDriftStatus }) {
  switch (status) {
    case "up_to_date":
      return (
        <Badge color="success" variant="filled-outlined" size="xs">
          최신
        </Badge>
      );
    case "outdated":
      return (
        <Badge color="warning" variant="filled-outlined" size="xs">
          업데이트 가능
        </Badge>
      );
    case "drifted":
      return (
        <Badge color="danger" variant="filled-outlined" size="xs">
          로컬 수정됨
        </Badge>
      );
    case "frozen":
      return (
        <Badge color="neutral" variant="filled" size="xs">
          프리징
        </Badge>
      );
  }
}

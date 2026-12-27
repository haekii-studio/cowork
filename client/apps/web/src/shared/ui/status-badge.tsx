import type { ReactNode } from "react";
import { Badge } from "@haekii-studio/ui-react";
import type {
  CatalogItemType,
  CatalogRuntime,
  CatalogVisibility,
  ContextDriftStatus,
  OntologyDomainGroup,
  OntologyStatus,
} from "@/shared/api/types";
import type { IconName } from "@/shared/config/icons";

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

export type TableIconTone = "neutral" | "brand" | "success" | "warning" | "danger";

export const DOMAIN_GROUP_META: Record<
  OntologyDomainGroup,
  { icon: IconName; tone: TableIconTone }
> = {
  products: { icon: "grid", tone: "warning" },
  domains: { icon: "link", tone: "brand" },
  accounts: { icon: "user", tone: "neutral" },
  secrets: { icon: "lock", tone: "danger" },
  policies: { icon: "shield", tone: "brand" },
  roles: { icon: "users", tone: "success" },
  glossary: { icon: "document", tone: "neutral" },
  hr: { icon: "calendar", tone: "success" },
};

export const CATALOG_TYPE_LABELS: Record<CatalogItemType, string> = {
  app: "인앱",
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

/** Mercury 결 표와 목록에서 쓰는 부드러운 채움 알약 + 상태 점 배지 */
export function StatusDotBadge({
  color,
  children,
}: {
  color: TableIconTone;
  children: ReactNode;
}) {
  return (
    <Badge color={color} variant="filled" size="m">
      <span className="cowork-status-dot" aria-hidden="true" />
      {children}
    </Badge>
  );
}

export function OntologyStatusBadge({ status }: { status: OntologyStatus }) {
  if (status === "verified") {
    return <StatusDotBadge color="success">{ONTOLOGY_STATUS_LABELS.verified}</StatusDotBadge>;
  }
  if (status === "inferred") {
    return <StatusDotBadge color="brand">{ONTOLOGY_STATUS_LABELS.inferred}</StatusDotBadge>;
  }
  return <StatusDotBadge color="warning">{ONTOLOGY_STATUS_LABELS["needs-review"]}</StatusDotBadge>;
}

export function VisibilityBadge({
  visibility,
}: {
  visibility: CatalogVisibility | "private" | "internal";
}) {
  if (visibility === "public") {
    return (
      <Badge color="brand" variant="filled" size="s">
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
    itemType === "app"
      ? "brand"
      : itemType === "guide"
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
      <Badge color="success" variant="filled" size="xs">
        {CATALOG_RUNTIME_LABELS.assistant}
      </Badge>
    );
  }
  if (runtime === "universal") {
    return (
      <Badge color="brand" variant="filled" size="xs">
        {CATALOG_RUNTIME_LABELS.universal}
      </Badge>
    );
  }
  return (
    <Badge color="neutral" variant="filled" size="xs">
      {CATALOG_RUNTIME_LABELS.workspace}
    </Badge>
  );
}

export function DriftStatusBadge({ status }: { status: ContextDriftStatus }) {
  switch (status) {
    case "up_to_date":
      return <StatusDotBadge color="success">최신</StatusDotBadge>;
    case "outdated":
      return <StatusDotBadge color="warning">업데이트 가능</StatusDotBadge>;
    case "drifted":
      return <StatusDotBadge color="danger">로컬 수정됨</StatusDotBadge>;
    case "frozen":
      return <StatusDotBadge color="neutral">프리징</StatusDotBadge>;
  }
}

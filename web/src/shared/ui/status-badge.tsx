import { Badge } from "@haekii-studio/ui-react";
import type { CatalogItemType, CatalogVisibility, OntologyStatus } from "@/shared/api/types";

export function OntologyStatusBadge({ status }: { status: OntologyStatus }) {
  if (status === "verified") {
    return (
      <Badge color="success" variant="filled-outlined" size="s">
        verified
      </Badge>
    );
  }
  if (status === "inferred") {
    return (
      <Badge color="warning" variant="filled-outlined" size="s">
        inferred
      </Badge>
    );
  }
  return (
    <Badge color="danger" variant="filled-outlined" size="s">
      needs-review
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
        public
      </Badge>
    );
  }
  return (
    <Badge color="neutral" variant="filled" size="s">
      {visibility}
    </Badge>
  );
}

export function CatalogTypeBadge({ itemType }: { itemType: CatalogItemType }) {
  const color = itemType === "skill" ? "brand" : itemType === "mcp" ? "success" : "warning";
  return (
    <Badge color={color} variant="filled" size="s" shape="rounded">
      {itemType.toUpperCase()}
    </Badge>
  );
}

import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { PublicBrandingView } from "@/shared/api/types";
import { FellowBrandMark } from "@/shared/ui/shell-icons";

interface BrandMarkProps {
  branding: Pick<PublicBrandingView, "name" | "logoUrl" | "hasCustomLogo">;
  size?: "s" | "m" | "l";
}

export function BrandMark({ branding, size = "s" }: BrandMarkProps) {
  return (
    <span
      className="fellow-brand-mark"
      data-size={size}
      data-custom={branding.hasCustomLogo ? "" : undefined}
      aria-hidden="true"
    >
      {branding.hasCustomLogo ? (
        <img
          src={resolveHostAssetUrl(branding.logoUrl)}
          alt={`${branding.name} 로고`}
          className="fellow-brand-mark-img"
        />
      ) : (
        <FellowBrandMark size="full" className="fellow-brand-mark-img text-normal" />
      )}
    </span>
  );
}

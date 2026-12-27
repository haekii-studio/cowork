import { Inject, Injectable } from "@nestjs/common";
import type { AuthPrincipal } from "../../identity";
import type { BrandingFacade, PublicBrandingView } from "../branding.facade";
import { BrandingService } from "./branding.service";

@Injectable()
export class BrandingFacadeImpl implements BrandingFacade {
  constructor(@Inject(BrandingService) private readonly service: BrandingService) {}

  getPublicBranding(): Promise<PublicBrandingView> {
    return this.service.getPublicBranding();
  }

  updateBranding(
    principal: AuthPrincipal,
    input: { name?: string; tagline?: string; themeColor?: string },
  ): Promise<PublicBrandingView> {
    return this.service.updateBranding(principal, input);
  }

  renderSpaHtml(templateHtml: string): Promise<string> {
    return this.service.renderSpaHtml(templateHtml);
  }
}

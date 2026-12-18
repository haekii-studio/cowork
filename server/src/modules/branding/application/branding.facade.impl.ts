import { Inject, Injectable } from "@nestjs/common";
import type { BrandingFacade, PublicBrandingView } from "../branding.facade";
import { BrandingService } from "./branding.service";

@Injectable()
export class BrandingFacadeImpl implements BrandingFacade {
  constructor(@Inject(BrandingService) private readonly service: BrandingService) {}

  getPublicBranding(): Promise<PublicBrandingView> {
    return this.service.getPublicBranding();
  }

  renderSpaHtml(templateHtml: string): Promise<string> {
    return this.service.renderSpaHtml(templateHtml);
  }
}

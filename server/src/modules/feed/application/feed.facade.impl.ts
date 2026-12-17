import { Inject, Injectable } from "@nestjs/common";
import type { FeedFacade, PublishSystemPostCommand } from "../feed.facade";
import { FeedService } from "./feed.service";

@Injectable()
export class FeedFacadeImpl implements FeedFacade {
  constructor(@Inject(FeedService) private readonly service: FeedService) {}

  publishSystemPost(command: PublishSystemPostCommand): Promise<{ id: string }> {
    return this.service.publishSystemPost(command);
  }
}

import { z } from "zod";
import { createZodDto } from "../../../shared/web/zod-validation";

export class ListAuditLogsQuery extends createZodDto(
  z.object({
    action: z.string().trim().max(120).optional(),
    appSlug: z.string().trim().max(80).optional(),
    actorUserId: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  }),
) {}

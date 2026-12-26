import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class CreateRoomMemoryRequest extends createZodDto(
  z.object({
    category: z.enum(["preference", "fact", "workflow", "project"]).default("fact"),
    content: z.string().trim().min(1).max(1200),
    importance: z.coerce.number().int().min(1).max(5).default(3),
  }),
) {}

import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class CreateGroupRequest extends createZodDto(
  z.object({
    slug: z.string().trim().min(2).max(48),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).optional(),
  }),
) {}

export class UpdateGroupRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(300).optional(),
  }),
) {}

export class ReplaceGroupMembersRequest extends createZodDto(
  z.object({
    userIds: z.array(z.string().uuid()).max(500),
  }),
) {}

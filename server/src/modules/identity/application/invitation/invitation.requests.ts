import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";
import { newPasswordSchema } from "../password.schema";

export class CreateInvitationRequest extends createZodDto(
  z.object({
    email: z.string().trim().email(),
    role: z.enum(["admin", "member"]).default("member"),
    roleIds: z.array(z.string().uuid()).max(30).optional(),
    teamId: z.string().uuid().nullable().optional(),
    expiresInDays: z.coerce.number().int().min(1).max(30).default(7),
  }),
) {}

export class AcceptInvitationRequest extends createZodDto(
  z.object({
    displayName: z.string().trim().min(1).max(80),
    password: newPasswordSchema,
  }),
) {}

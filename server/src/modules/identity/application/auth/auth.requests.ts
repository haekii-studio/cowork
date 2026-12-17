import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class LoginRequest extends createZodDto(
  z.object({
    email: z.string().trim().email(),
    password: z.string().min(1),
  }),
) {}

export class CreateUserRequest extends createZodDto(
  z.object({
    email: z.string().trim().email(),
    displayName: z.string().trim().min(1).max(80),
    password: z.string().min(8).max(128),
    role: z.enum(["admin", "member"]).default("member"),
  }),
) {}

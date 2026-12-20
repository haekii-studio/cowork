import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class LoginRequest extends createZodDto(
  z.object({
    email: z.string().trim().email(),
    password: z.string().min(1),
  }),
) {}

export class VerifyMfaLoginRequest extends createZodDto(
  z.object({
    mfaToken: z.string().trim().min(16).max(512),
    code: z.string().trim().regex(/^\d{6}$/, "6자리 숫자 인증 코드를 입력하세요."),
  }),
) {}

export class ResendMfaCodeRequest extends createZodDto(
  z.object({
    mfaToken: z.string().trim().min(16).max(512),
  }),
) {}

export class CreateUserRequest extends createZodDto(
  z.object({
    email: z.string().trim().email(),
    displayName: z.string().trim().min(1).max(80),
    password: z.string().min(12).max(128),
    role: z.enum(["admin", "member"]).default("member"),
  }),
) {}

export class UpdateUserStatusRequest extends createZodDto(
  z.object({
    isActive: z.boolean(),
  }),
) {}

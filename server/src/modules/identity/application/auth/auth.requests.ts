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
    password: z.string().min(8).max(128).optional(),
    role: z.enum(["admin", "member"]).default("member"),
  }),
) {}

export class UpdateUserStatusRequest extends createZodDto(
  z.object({
    isActive: z.boolean(),
  }),
) {}

export class RequestEmailOtpRequest extends createZodDto(
  z.object({
    email: z.string().trim().email(),
  }),
) {}

export class VerifyEmailOtpRequest extends createZodDto(
  z.object({
    email: z.string().trim().email(),
    code: z.string().trim().regex(/^\d{6}$/, "6자리 숫자 인증 코드를 입력하세요."),
  }),
) {}

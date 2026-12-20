import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class UpdateSmtpSettingsRequest extends createZodDto(
  z.object({
    enabled: z.boolean(),
    requireEmailMfa: z.boolean().default(false),
    host: z.string().trim().max(255).nullable().optional(),
    port: z.coerce.number().int().min(1).max(65535).nullable().optional(),
    secure: z.boolean().default(true),
    username: z.string().trim().max(255).nullable().optional(),
    /** null이면 저장된 비밀번호 삭제, undefined/빈 문자열이면 기존 비밀번호 유지 */
    password: z.string().max(500).nullable().optional(),
    fromAddress: z.string().trim().email().nullable().optional(),
  }),
) {}

export class SendTestMailRequest extends createZodDto(
  z.object({
    to: z.string().trim().email(),
  }),
) {}

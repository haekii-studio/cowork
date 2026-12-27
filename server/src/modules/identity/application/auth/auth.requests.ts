import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class InitialSetupRequest extends createZodDto(
  z.object({
    displayName: z.string().trim().min(1, "이름을 입력해 주세요.").max(80),
    email: z.string().trim().email("올바른 이메일 주소를 입력해 주세요."),
    password: z.string().min(12, "비밀번호는 12자 이상이어야 해요.").max(128),
    tokenMode: z.enum(["cookie", "bearer"]).optional(),
  }),
) {}

export class LoginRequest extends createZodDto(
  z.object({
    email: z.string().trim().email(),
    password: z.string().min(1),
    tokenMode: z.enum(["cookie", "bearer"]).optional(),
  }),
) {}

export class VerifyMfaLoginRequest extends createZodDto(
  z.object({
    mfaToken: z.string().trim().min(16).max(512),
    code: z.string().trim().regex(/^\d{6}$/, "6자리 숫자 인증 코드를 입력하세요."),
    tokenMode: z.enum(["cookie", "bearer"]).optional(),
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
    title: z.string().trim().max(80).optional(),
    password: z.string().min(12).max(128),
    role: z.enum(["owner", "admin", "member"]).default("member"),
    roleIds: z.array(z.string().uuid()).max(30).optional(),
    monthlyTokenLimit: z.coerce.number().int().min(0).max(10_000_000_000).nullable().optional(),
    quotaEnforceHardBlock: z.boolean().optional(),
  }),
) {}

export class UpdateMyProfileRequest extends createZodDto(
  z.object({
    displayName: z.string().trim().min(1).max(80).optional(),
    title: z.string().trim().max(80).optional(),
    phone: z.string().trim().max(40).optional(),
    birthDate: z.string().trim().max(20).optional(),
    note: z.string().trim().max(1000).optional(),
  }),
) {}

export class UpdateMemberRequest extends createZodDto(
  z.object({
    displayName: z.string().trim().min(1).max(80).optional(),
    title: z.string().trim().max(80).optional(),
    phone: z.string().trim().max(40).optional(),
    birthDate: z.string().trim().max(20).optional(),
    note: z.string().trim().max(1000).optional(),
    monthlyTokenLimit: z.coerce.number().int().min(0).max(10_000_000_000).nullable().optional(),
    quotaEnforceHardBlock: z.boolean().optional(),
  }),
) {}

export class ReplaceUserRolesRequest extends createZodDto(
  z.object({
    roleIds: z.array(z.string().uuid()).max(50),
  }),
) {}

export class ReplaceUserTeamsRequest extends createZodDto(
  z.object({
    teamIds: z.array(z.string().uuid()).max(50),
    primaryTeamId: z.string().uuid().nullable().optional(),
  }),
) {}

export class UpdateUserStatusRequest extends createZodDto(
  z.object({
    isActive: z.boolean(),
  }),
) {}

export class ResolveDeviceLimitRequest extends createZodDto(
  z.object({
    challengeToken: z.string().trim().min(16).max(2048),
    revokeSessionId: z.string().trim().uuid("해제할 기기 세션 ID가 올바르지 않습니다."),
    tokenMode: z.enum(["cookie", "bearer"]).optional(),
  }),
) {}

export class RenameSessionRequest extends createZodDto(
  z.object({
    deviceName: z.string().trim().min(1, "기기 이름을 입력하세요.").max(80),
  }),
) {}

export class ChangePasswordRequest extends createZodDto(
  z.object({
    currentPassword: z.string().min(1, "현재 비밀번호를 입력하세요."),
    newPassword: z.string().min(12, "새 비밀번호는 12자 이상이어야 합니다.").max(128),
  }),
) {}

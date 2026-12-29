import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";
import { ALL_PERMISSION_KEYS } from "../../domain/role/permission-key";

const permissionKeySchema = z.enum(ALL_PERMISSION_KEYS as [string, ...string[]]);

export class CreateRoleRequest extends createZodDto(
  z.object({
    slug: z.string().trim().min(2).max(48),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).optional(),
    position: z.coerce.number().int().min(0).max(9999).optional(),
    permissions: z.array(permissionKeySchema).max(32).default([]),
  }),
) {}

export class UpdateRoleRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(300).optional(),
    position: z.coerce.number().int().min(0).max(9999).optional(),
    permissions: z.array(permissionKeySchema).max(32).optional(),
  }),
) {}

export class ReplaceRoleMembersRequest extends createZodDto(
  z.object({
    userIds: z.array(z.string().uuid()).max(500),
  }),
) {}

export class TransferOwnershipRequest extends createZodDto(
  z.object({
    targetUserId: z.string().uuid(),
    previousOwnerNextRoleId: z.string().uuid().optional(),
  }),
) {}

export class DeleteRoleQuery extends createZodDto(
  z.object({
    fallbackRoleId: z.string().uuid().optional(),
  }),
) {}

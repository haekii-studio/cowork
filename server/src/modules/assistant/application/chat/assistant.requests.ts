import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const memoryCategorySchema = z.enum(["preference", "fact", "workflow", "project"]);
const equipmentTypeSchema = z.enum(["skill", "mcp", "app", "guide", "bundle"]);
const permissionModeSchema = z.enum(["read_only", "ask_write", "auto_allow"]);
const botScopeSchema = z.enum(["personal", "org"]);

const avatarUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (val) =>
      /^\/api\/v1\/media\/avatars\/[0-9a-f-]{36}(\?variant=(thumb_400|display_1280)\.webp)?$/i.test(
        val,
      ) ||
      /^\/api\/v1\/(catalog|feed)\/media\/[0-9a-f-]+\.(png|jpg|webp|gif)$/i.test(val) ||
      /^https?:\/\/\S+$/i.test(val),
    "올바른 아바타 이미지 경로 또는 URL이어야 합니다.",
  );

const engineSchema = z.enum(["builtin", "claude_code", "codex", "custom_acp"]);
const thinkingLevelSchema = z.enum(["꺼짐", "낮음", "보통", "높음"]);
const invokeScopeSchema = z.enum(["전체", "지정 팀", "초대 방"]);
const coreConnectionsSchema = z.object({
  knowledge: z.boolean().optional(),
  feed: z.boolean().optional(),
  memory: z.boolean().optional(),
});

const routineSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(100),
  prompt: z.string().trim().min(1).max(2000),
  schedule: z.string().trim().max(80).default("수동 실행"),
  postToFeed: z.boolean().default(false),
  enabled: z.boolean().default(true),
  lastRunAt: z.string().nullable().optional().default(null),
});

export class UpdateAssistantProfileRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(240).optional(),
    avatarShape: z.string().trim().min(1).max(40).optional(),
    avatarColor: z.string().trim().min(1).max(40).optional(),
    avatarStyle: z.enum(["3d", "2d", "pixel"]).optional(),
    avatarUrl: avatarUrlSchema.nullable().optional(),
    avatarDominantColor: z.string().trim().max(16).nullable().optional(),
    handle: z.string().trim().max(64).nullable().optional(),
    engine: engineSchema.optional(),
    acpEndpoint: z.string().trim().max(512).optional(),
    thinkingLevel: thinkingLevelSchema.optional(),
    invokeScope: invokeScopeSchema.optional(),
    coreConnections: coreConnectionsSchema.optional(),
    disabledEquipmentKeys: z.array(z.string().trim().min(1).max(160)).max(100).optional(),
    routines: z.array(routineSchema).max(12).optional(),
    systemInstructions: z.string().trim().max(4000).optional(),
    preferredProviderId: z.string().uuid().nullable().optional(),
    preferredModel: z.string().trim().max(120).nullable().optional(),
  }),
) {}

export class CreateBotRequest extends createZodDto(
  z.object({
    scope: botScopeSchema.default("personal"),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(240).default(""),
    avatarShape: z.string().trim().min(1).max(40).optional(),
    avatarColor: z.string().trim().min(1).max(40).optional(),
    avatarStyle: z.enum(["3d", "2d", "pixel"]).optional(),
    avatarUrl: avatarUrlSchema.nullable().optional(),
    avatarDominantColor: z.string().trim().max(16).nullable().optional(),
    handle: z.string().trim().max(64).nullable().optional(),
    engine: engineSchema.optional(),
    acpEndpoint: z.string().trim().max(512).optional(),
    thinkingLevel: thinkingLevelSchema.optional(),
    invokeScope: invokeScopeSchema.optional(),
    coreConnections: coreConnectionsSchema.optional(),
    disabledEquipmentKeys: z.array(z.string().trim().min(1).max(160)).max(100).optional(),
    systemInstructions: z.string().trim().max(4000).default(""),
    preferredProviderId: z.string().uuid().nullable().optional(),
    preferredModel: z.string().trim().max(120).nullable().optional(),
    routines: z.array(routineSchema).max(12).optional(),
  }),
) {}

export class EquipCatalogItemRequest extends createZodDto(
  z.object({
    itemType: equipmentTypeSchema,
    slug: z.string().trim().min(1).max(120),
    permissionMode: permissionModeSchema.optional(),
  }),
) {}

export class CreateMemoryRequest extends createZodDto(
  z.object({
    category: memoryCategorySchema.default("preference"),
    content: z.string().trim().min(1).max(1200),
    importance: z.coerce.number().int().min(1).max(5).default(3),
  }),
) {}

export class ListThreadsQuery extends createZodDto(
  z.object({
    botId: z.string().uuid().optional(),
  }),
) {}

export class CreateThreadRequest extends createZodDto(
  z.object({
    title: z.string().trim().max(120).optional(),
    profileId: z.string().uuid().optional(),
  }),
) {}

export class SendMessageRequest extends createZodDto(
  z.object({
    content: z.string().trim().min(1).max(12000),
  }),
) {}

export class DecideApprovalRequest extends createZodDto(
  z.object({
    decision: z.enum(["approve", "reject"]),
    reason: z.string().trim().max(400).optional(),
  }),
) {}

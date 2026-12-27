import { z } from "zod";
import { createZodDto } from "../../../shared/web/zod-validation";

export class CreateRoomRequest extends createZodDto(
  z.object({
    kind: z.enum(["dm", "group", "bot_dm"]),
    roomType: z.enum(["channel_public", "channel_private", "group"]).optional(),
    targetUserId: z.string().uuid().optional(),
    targetBotId: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(300).optional(),
    memberUserIds: z.array(z.string().uuid()).max(50).optional(),
    memberBotIds: z.array(z.string().uuid()).max(10).optional(),
  }),
) {}

export class UpdateRoomRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(300).optional(),
    roomType: z.enum(["channel_public", "channel_private", "group"]).optional(),
    pinned: z.boolean().optional(),
    muted: z.boolean().optional(),
    notifyMode: z.enum(["all", "mentions", "mute"]).optional(),
    hidden: z.boolean().optional(),
    archived: z.boolean().optional(),
    defaultBotIds: z.array(z.string().uuid()).max(20).optional(),
    overrideModel: z.string().trim().max(120).nullable().optional(),
    overrideThinking: z.enum(["꺼짐", "낮음", "보통", "높음"]).nullable().optional(),
    approvalPolicy: z.enum(["ask_all", "read_auto", "trusted_read"]).optional(),
    retentionDays: z.coerce.number().int().min(0).max(3650).optional(),
  }),
) {}

export class AddRoomMembersRequest extends createZodDto(
  z.object({
    userIds: z.array(z.string().uuid()).max(30).default([]),
    botIds: z.array(z.string().uuid()).max(10).default([]),
  }),
) {}

export class MarkRoomReadRequest extends createZodDto(
  z.object({
    seq: z.coerce.number().int().min(0).optional(),
  }),
) {}

export class ListMessagesQuery extends createZodDto(
  z.object({
    beforeSeq: z.coerce.number().int().min(1).optional(),
    afterSeq: z.coerce.number().int().min(0).optional(),
    q: z.string().trim().max(120).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }),
) {}

export class SendMessageRequest extends createZodDto(
  z.object({
    clientMsgId: z.string().trim().min(1).max(100).optional(),
    bodyText: z.string().max(16_000).default(""),
    bodyDoc: z.record(z.string(), z.unknown()).nullable().optional(),
    replyToMessageId: z.string().uuid().nullable().optional(),
    attachmentIds: z.array(z.string().uuid()).max(10).default([]),
    mentions: z
      .array(
        z.object({
          kind: z.enum(["user", "bot", "entity"]),
          id: z.string().trim().min(1).max(160),
          label: z.string().trim().min(1).max(120),
        }),
      )
      .max(30)
      .default([]),
  }),
) {}

export class EditMessageRequest extends createZodDto(
  z.object({
    bodyText: z.string().max(16_000),
    bodyDoc: z.record(z.string(), z.unknown()).nullable().optional(),
    mentions: z
      .array(
        z.object({
          kind: z.enum(["user", "bot", "entity"]),
          id: z.string().trim().min(1).max(160),
          label: z.string().trim().min(1).max(120),
        }),
      )
      .max(30)
      .optional(),
  }),
) {}

export class ToggleReactionRequest extends createZodDto(
  z.object({
    emoji: z.string().trim().min(1).max(32),
  }),
) {}

export class UploadAttachmentRequest extends createZodDto(
  z.object({
    fileName: z.string().trim().min(1).max(220),
    mimeType: z.string().trim().min(1).max(140).default("application/octet-stream"),
    contentBase64: z.string().min(1),
    width: z.coerce.number().int().min(1).max(16_000).nullable().optional(),
    height: z.coerce.number().int().min(1).max(16_000).nullable().optional(),
  }),
) {}

export class ListRoomAttachmentsQuery extends createZodDto(
  z.object({
    limit: z.coerce.number().int().min(1).max(100).default(40),
  }),
) {}

export class DownloadAttachmentQuery extends createZodDto(
  z.object({
    variant: z.enum(["thumb_400.webp", "display_1280.webp"]).optional(),
  }),
) {}

export class DecideChatApprovalRequest extends createZodDto(
  z.object({
    decision: z.enum(["approve", "reject"]),
    reason: z.string().trim().max(300).optional(),
  }),
) {}

export class CreateBotScheduleRequest extends createZodDto(
  z.object({
    botId: z.string().uuid().optional(),
    title: z.string().trim().min(1).max(100),
    prompt: z.string().trim().min(1).max(2000),
    scheduleKind: z.enum(["once", "cron"]),
    cronExpr: z.string().trim().max(80).nullable().optional(),
    runAt: z.string().datetime({ offset: true }).nullable().optional(),
    timezone: z.string().trim().min(1).max(64).default("Asia/Seoul"),
    enabled: z.boolean().default(true),
    notifyOnComplete: z.boolean().default(true),
  }),
) {}

export class UpdateBotScheduleRequest extends createZodDto(
  z.object({
    title: z.string().trim().min(1).max(100).optional(),
    prompt: z.string().trim().min(1).max(2000).optional(),
    cronExpr: z.string().trim().max(80).nullable().optional(),
    runAt: z.string().datetime({ offset: true }).nullable().optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    enabled: z.boolean().optional(),
    notifyOnComplete: z.boolean().optional(),
  }),
) {}

export class SyncLocalRunRequest extends createZodDto(
  z.object({
    clientRunId: z.string().trim().min(1).max(100),
    providerKind: z.enum(["claude", "codex", "antigravity"]),
    providerLabel: z.string().trim().min(1).max(80),
    modelId: z.string().trim().min(1).max(160),
    promptText: z.string().trim().min(1).max(16_000),
    replyText: z.string().trim().min(1).max(16_000),
    replyToMessageId: z.string().uuid().nullable().optional(),
    toolCalls: z
      .array(
        z.object({
          callId: z.string().min(1).max(160),
          toolName: z.string().min(1).max(160),
          status: z.enum(["running", "completed", "failed"]),
          summary: z.string().max(400).optional(),
          inputPreview: z.string().max(1_000).optional(),
          outputPreview: z.string().max(1_000).optional(),
        }),
      )
      .max(50)
      .default([]),
  }),
) {}

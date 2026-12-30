import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const statusPresetSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(40),
  clearLabel: z.string().trim().min(1).max(24),
});

const allowedToolGrantSchema = z.object({
  id: z.string().trim().min(1).max(64),
  toolName: z.string().trim().min(1).max(80),
  scopeLabel: z.string().trim().min(1).max(80),
  grantedDate: z.string().trim().min(1).max(32),
});

export class UpdateMyPreferencesRequest extends createZodDto(
  z.object({
    bio: z.string().max(300).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    statusPresets: z.array(statusPresetSchema).max(12).optional(),
    notificationPrefs: z
      .object({
        globalLevel: z.enum(["all", "mentions", "off"]).optional(),
        dndEnabled: z.boolean().optional(),
        dndStart: z.string().trim().max(16).optional(),
        dndEnd: z.string().trim().max(16).optional(),
        dndWeekends: z.boolean().optional(),
        pushEnabled: z.boolean().optional(),
        emailDigestEnabled: z.boolean().optional(),
        approvalPriorityEnabled: z.boolean().optional(),
        soundEnabled: z.boolean().optional(),
        keywords: z.array(z.string().trim().min(1).max(32)).max(30).optional(),
        mobilePushDelaySeconds: z
          .union([z.literal(0), z.literal(15), z.literal(30), z.literal(60)])
          .optional(),
      })
      .optional(),
    chatPrefs: z
      .object({
        sendKey: z.enum(["enter", "ctrl_enter"]).optional(),
        density: z.enum(["comfortable", "compact"]).optional(),
        clockFormat: z.enum(["24h", "12h"]).optional(),
        linkPreviews: z.boolean().optional(),
        codeWrap: z.boolean().optional(),
        expandThinking: z.boolean().optional(),
        showToolPayload: z.boolean().optional(),
        showModelMeta: z.boolean().optional(),
        allowedTools: z.array(allowedToolGrantSchema).max(100).optional(),
      })
      .optional(),
    presenceStatus: z.enum(["online", "away", "dnd", "offline"]).optional(),
    statusMessage: z.string().max(120).optional(),
    statusClearLabel: z.string().trim().max(32).optional(),
  }),
) {}

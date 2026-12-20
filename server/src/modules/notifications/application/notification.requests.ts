import { z } from "zod";
import { createZodDto } from "../../../shared/web/zod-validation";

export class ListNotificationsQuery extends createZodDto(
  z.object({
    unreadOnly: z
      .enum(["true", "false"])
      .optional()
      .transform((v) => v === "true"),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  }),
) {}

export class SendFoundationNotificationRequest extends createZodDto(
  z
    .object({
      userIds: z.array(z.string().uuid()).max(200).optional(),
      groupIds: z.array(z.string().uuid()).max(50).optional(),
      title: z.string().trim().min(1).max(200),
      body: z.string().trim().max(2000).optional(),
      deepLinkPath: z.string().trim().max(500).nullable().optional(),
    })
    .refine(
      (data) => (data.userIds?.length ?? 0) + (data.groupIds?.length ?? 0) > 0,
      "userIds 또는 groupIds 중 최소 하나는 비어 있지 않아야 합니다.",
    ),
) {}

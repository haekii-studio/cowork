import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class UpsertPushSubscriptionRequest extends createZodDto(
  z
    .object({
      provider: z.enum(["web_push", "fcm", "apns"]).default("web_push"),
      endpoint: z.string().trim().min(1).max(2048),
      p256dh: z.string().trim().max(512).nullable().optional(),
      auth: z.string().trim().max(512).nullable().optional(),
      deviceLabel: z.string().trim().max(120).optional(),
    })
    .superRefine((data, ctx) => {
      if (data.provider === "web_push") {
        if (!data.p256dh || data.p256dh.length === 0) {
          ctx.addIssue({
            code: "custom",
            path: ["p256dh"],
            message: "Web Push 구독에는 p256dh 키가 필수입니다.",
          });
        }
        if (!data.auth || data.auth.length === 0) {
          ctx.addIssue({
            code: "custom",
            path: ["auth"],
            message: "Web Push 구독에는 auth 키가 필수입니다.",
          });
        }
      }
    }),
) {}

export class UnsubscribePushRequest extends createZodDto(
  z.object({
    endpoint: z.string().trim().min(1).max(2048),
  }),
) {}

export class SendTestPushRequest extends createZodDto(
  z
    .object({
      subscriptionId: z.string().uuid().optional(),
    })
    .default({}),
) {}

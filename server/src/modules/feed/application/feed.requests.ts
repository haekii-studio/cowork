import { z } from "zod";
import { createZodDto } from "../../../shared/web/zod-validation";

const postKindSchema = z.enum(["post", "agent_report", "announcement", "approval_notice"]);
const visibilitySchema = z.enum(["org", "project", "admin_only"]);
const reactionEmojiSchema = z.enum(["thumbs_up", "heart", "sparkles", "rocket", "eyes"]);

const mediaAttachmentSchema = z.object({
  url: z.string().trim().min(1).max(2048),
  alt: z.string().trim().max(180).default(""),
  mimeType: z.string().trim().max(80).optional(),
});

const linkPreviewSchema = z.object({
  url: z.string().url().max(2048),
  title: z.string().trim().max(300),
  description: z.string().trim().max(600).default(""),
  imageUrl: z.string().url().max(2048).nullable().default(null),
  siteName: z.string().trim().max(120).nullable().default(null),
  hostname: z.string().trim().min(1).max(255),
});

export class ListFeedQuery extends createZodDto(
  z.object({
    q: z.string().trim().max(200).optional(),
    kind: postKindSchema.optional(),
    visibility: visibilitySchema.optional(),
    projectId: z.string().uuid().optional(),
    cursor: z.string().trim().optional(),
    size: z.coerce.number().int().min(1).max(50).default(20),
  }),
) {}

export class CreateFeedPostRequest extends createZodDto(
  z.object({
    title: z.string().trim().max(160).optional(),
    body: z.string().trim().min(1).max(8000),
    postKind: z.enum(["post", "announcement"]).default("post"),
    visibility: visibilitySchema.default("org"),
    projectId: z.string().uuid().nullable().optional(),
    media: z.array(mediaAttachmentSchema).max(4).optional(),
    linkPreviews: z.array(linkPreviewSchema).max(3).optional(),
    entityRefs: z.array(z.string().trim().min(3).max(120)).max(12).optional(),
    tags: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
    pinned: z.boolean().optional(),
  }),
) {}

export class ToggleReactionRequest extends createZodDto(
  z.object({
    emoji: reactionEmojiSchema,
  }),
) {}

export class PinFeedPostRequest extends createZodDto(
  z.object({
    pinned: z.boolean(),
  }),
) {}

export class FetchLinkPreviewRequest extends createZodDto(
  z.object({
    url: z.string().trim().url().max(2048),
  }),
) {}

export class UploadMediaRequest extends createZodDto(
  z.object({
    mimeType: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif"]),
    dataBase64: z.string().min(16).max(6_000_000),
  }),
) {}

import { describe, expect, it, vi } from "vitest";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import { User } from "../src/modules/identity/domain/user/user";
import { AvatarMediaService } from "../src/modules/storage/application/avatar-media.service";
import type { MediaBlobIngestor } from "../src/modules/storage/application/media-blob-ingestor";
import type { StorageBlobRepository } from "../src/modules/storage/domain/storage-blob.repository";
import type { TxManager } from "../src/shared/persistence/tx-manager";

describe("아바타 미디어 업로드 및 프로필/에이전트 도메인", () => {
  const now = new Date("2026-12-27T08:00:00.000Z");

  it("User.updateProfile이 Bite Crew 아바타 · 배경색 · 표현 스타일 · 업로드 URL/지배적 색을 저장하고 초기화한다", () => {
    const user = User.create({
      id: "11111111-1111-4111-8111-111111111111",
      email: "user@example.org",
      displayName: "테스트 사용자",
      passwordHash: "hash",
      role: "member",
      now,
    });

    expect(user.avatarStyle).toBe("3d");
    expect(user.avatarMember).toBeNull();
    expect(user.avatarUrl).toBeNull();

    user.updateProfile(
      {
        avatarMember: "onigiri",
        avatarStyle: "2d",
        avatarBgColor: "#7c5ce7",
        avatarUrl: "/api/v1/media/avatars/22222222-2222-4222-8222-222222222222",
        avatarDominantColor: "#A1B2C3",
      },
      now,
    );

    expect(user.avatarMember).toBe("onigiri");
    expect(user.avatarStyle).toBe("2d");
    expect(user.avatarBgColor).toBe("#7C5CE7");
    expect(user.avatarUrl).toBe("/api/v1/media/avatars/22222222-2222-4222-8222-222222222222");
    expect(user.avatarDominantColor).toBe("#a1b2c3");

    user.updateProfile(
      {
        avatarUrl: null,
        avatarDominantColor: null,
        avatarStyle: "3d",
      },
      now,
    );
    expect(user.avatarUrl).toBeNull();
    expect(user.avatarDominantColor).toBeNull();
    expect(user.avatarStyle).toBe("3d");
  });

  it("AssistantProfile이 Glyph Crew 기본값과 avatarStyle · avatarDominantColor를 관리한다", () => {
    const bot = AssistantProfile.createBot({
      id: "33333333-3333-4333-8333-333333333333",
      scope: "org",
      ownerUserId: "11111111-1111-4111-8111-111111111111",
      name: "도움봇",
      now,
    });

    expect(bot.avatarShape).toBe("asterisk");
    expect(bot.avatarColor).toBe("#7C5CE7");
    expect(bot.avatarStyle).toBe("3d");
    expect(bot.avatarDominantColor).toBeNull();

    bot.update(
      {
        avatarShape: "plus",
        avatarColor: "#0D9488",
        avatarStyle: "2d",
        avatarUrl: "/api/v1/media/avatars/44444444-4444-4444-8444-444444444444",
        avatarDominantColor: "#445566",
        now,
      },
    );

    expect(bot.avatarShape).toBe("plus");
    expect(bot.avatarColor).toBe("#0D9488");
    expect(bot.avatarStyle).toBe("2d");
    expect(bot.avatarDominantColor).toBe("#445566");
  });

  it("AvatarMediaService가 ownerType='avatar'를 검증해 비아바타 블롭 열람을 차단하고 지배적 색상을 반환한다", async () => {
    const blobId = "55555555-5555-4555-8555-555555555555";
    const ingest = vi.fn().mockResolvedValue({
      blobId,
      storageDriver: "local_cas",
      storageKey: "abc",
      checksumSha256: "abc",
      mimeType: "image/png",
      sizeBytes: 12,
      width: 64,
      height: 64,
      dominantColor: "#224466",
      variants: ["thumb_400.webp"],
    });
    const readContent = vi.fn().mockResolvedValue({
      buffer: Buffer.from("webp"),
      mimeType: "image/webp",
      etag: '"v1"',
      isVariant: true,
    });
    const hasActiveAttachmentForOwnerType = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const tx = {
      inReadTx: <T>(fn: () => Promise<T>) => fn(),
      inWriteTx: <T>(fn: () => Promise<T>) => fn(),
    } as unknown as TxManager;

    const service = new AvatarMediaService(
      { ingest, readContent } as unknown as MediaBlobIngestor,
      { hasActiveAttachmentForOwnerType } as unknown as StorageBlobRepository,
      tx,
    );

    const uploaded = await service.uploadAvatar(
      {
        userId: "11111111-1111-4111-8111-111111111111",
        email: "user@example.org",
        displayName: "사용자",
        role: "member",
        authType: "session",
        scopes: [],
        allowedProjectIds: null,
      },
      {
        fileName: "avatar.png",
        mimeType: "image/png",
        contentBase64: Buffer.from("fake-png-bytes").toString("base64"),
      },
    );

    expect(uploaded.url).toBe(`/api/v1/media/avatars/${blobId}`);
    expect(uploaded.thumbnailUrl).toBe(`/api/v1/media/avatars/${blobId}?variant=thumb_400.webp`);
    expect(uploaded.dominantColor).toBe("#224466");
    expect(ingest).toHaveBeenCalledWith(
      expect.objectContaining({
        owner: expect.objectContaining({ ownerType: "avatar" }),
      }),
    );

    await expect(service.readAvatar(blobId)).rejects.toThrow();
    const ok = await service.readAvatar(blobId, "thumb_400.webp");
    expect(ok.mimeType).toBe("image/webp");
    expect(hasActiveAttachmentForOwnerType).toHaveBeenCalledWith(blobId, "avatar");
  });
});

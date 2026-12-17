import { describe, expect, it } from "vitest";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { FeedPost } from "../src/modules/feed/domain/feed-post";

describe("feed 도메인 엔티티 (FeedPost)", () => {
  const now = new Date("2026-12-17T08:00:00Z");

  it("게시물 생성 시 필드·엔티티 참조·태그·미디어를 정규화한다", () => {
    const post = FeedPost.create({
      id: "00000000-0000-4000-8000-000000000101",
      authorType: "agent",
      authorUserId: null,
      authorName: "  온톨로지 감시 에이전트  ",
      authorHandle: "  @ontology-guardian  ",
      authorAvatarStyle: "pastel",
      authorBadge: "  스케줄러  ",
      postKind: "agent_report",
      visibility: "org",
      title: "  일일 점검 보고  ",
      body: "  모든 온톨로지 엔티티가 정상입니다.  ",
      media: [
        { url: "/api/v1/feed/media/a.png", alt: "  점검 요약  ", mimeType: "image/png" },
      ],
      entityRefs: ["PRODUCT.SAMPLE-APP", "invalid.key", "product.sample-app", "infra.domain.example"],
      tags: ["Daily", "daily", "", "governance"],
      now,
    });

    expect(post.authorName).toBe("온톨로지 감시 에이전트");
    expect(post.authorHandle).toBe("@ontology-guardian");
    expect(post.authorBadge).toBe("스케줄러");
    expect(post.title).toBe("일일 점검 보고");
    expect(post.body).toBe("모든 온톨로지 엔티티가 정상입니다.");
    expect(post.entityRefs).toEqual(["product.sample-app", "infra.domain.example"]);
    expect(post.tags).toEqual(["daily", "governance"]);
    expect(post.projectId).toBeNull();
    expect(post.pinned).toBe(false);
  });

  it("프로젝트 한정 게시물에 projectId가 없으면 도메인 규칙 위반이 발생한다", () => {
    expect(() =>
      FeedPost.create({
        id: "00000000-0000-4000-8000-000000000102",
        authorType: "user",
        authorUserId: "00000000-0000-4000-8000-000000000201",
        authorName: "테스터",
        authorHandle: "tester@example.org",
        postKind: "post",
        visibility: "project",
        projectId: null,
        body: "프로젝트 소식입니다.",
        now,
      }),
    ).toThrow(DomainRuleViolation);
  });

  it("허용되지 않은 미디어 URL 스킴은 거부한다", () => {
    expect(() =>
      FeedPost.create({
        id: "00000000-0000-4000-8000-000000000103",
        authorType: "user",
        authorUserId: "00000000-0000-4000-8000-000000000201",
        authorName: "테스터",
        authorHandle: "tester@example.org",
        postKind: "post",
        visibility: "org",
        body: "첨부 확인",
        media: [{ url: "javascript:alert(1)", alt: "bad" }],
        now,
      }),
    ).toThrow(DomainRuleViolation);
  });

  it("역할과 허용 프로젝트 집합에 따라 게시물 열람 가능 여부를 판정한다", () => {
    const projectId = "00000000-0000-4000-8000-000000000301";
    const orgPost = FeedPost.create({
      id: "00000000-0000-4000-8000-000000000104",
      authorType: "user",
      authorUserId: "00000000-0000-4000-8000-000000000201",
      authorName: "작성자",
      authorHandle: "user@example.org",
      postKind: "post",
      visibility: "org",
      body: "전사 공유",
      now,
    });
    const projectPost = FeedPost.create({
      id: "00000000-0000-4000-8000-000000000105",
      authorType: "user",
      authorUserId: "00000000-0000-4000-8000-000000000201",
      authorName: "작성자",
      authorHandle: "user@example.org",
      postKind: "post",
      visibility: "project",
      projectId,
      body: "프로젝트 전용",
      now,
    });
    const adminPost = FeedPost.create({
      id: "00000000-0000-4000-8000-000000000106",
      authorType: "user",
      authorUserId: "00000000-0000-4000-8000-000000000201",
      authorName: "관리자",
      authorHandle: "admin@example.org",
      postKind: "announcement",
      visibility: "admin_only",
      body: "운영자 전용",
      now,
    });

    expect(orgPost.canBeViewedBy("member", new Set())).toBe(true);
    expect(projectPost.canBeViewedBy("member", new Set())).toBe(false);
    expect(projectPost.canBeViewedBy("member", new Set([projectId]))).toBe(true);
    expect(projectPost.canBeViewedBy("admin", new Set())).toBe(true);
    expect(adminPost.canBeViewedBy("member", new Set([projectId]))).toBe(false);
    expect(adminPost.canBeViewedBy("admin", new Set())).toBe(true);
    expect(adminPost.canBeViewedBy("owner", new Set())).toBe(true);

    const later = new Date("2026-12-17T09:00:00Z");
    orgPost.setPinned(true, later);
    expect(orgPost.pinned).toBe(true);
    expect(orgPost.updatedAt).toEqual(later);

    orgPost.softDelete(later);
    expect(orgPost.canBeViewedBy("owner", new Set())).toBe(false);
  });
});

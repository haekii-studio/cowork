import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { FixedClock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { AssistantToolRegistry } from "../src/modules/assistant/assistant-tool.registry";
import { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import type { AssistantRepository } from "../src/modules/assistant/domain/assistant.repository";
import { AssistantApproval } from "../src/modules/assistant/domain/thread/assistant-approval";
import type { CalendarFacade } from "../src/modules/calendar";
import type { CatalogFacade } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import { type AuthPrincipal } from "../src/modules/identity";
import { Project } from "../src/modules/identity/domain/project/project";
import type { ProjectRepository } from "../src/modules/identity/domain/project/project.repository";
import { OAuthGrant } from "../src/modules/identity/domain/oauth/oauth-grant";
import { ProjectService } from "../src/modules/identity/application/project/project.service";
import type { IdentityQuery } from "../src/modules/identity/application/identity.query";
import { McpGuardService } from "../src/modules/mcp/application/mcp-guard.service";
import type { McpAuditRepository } from "../src/modules/mcp/application/mcp-audit.repository";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import type { MessagingQuery } from "../src/modules/messaging/application/messaging.query";
import { MessagingAssistantToolProvider } from "../src/modules/messaging/application/runtime/messaging-assistant-tool.provider";
import type { NotificationsFacade } from "../src/modules/notifications";
import type { OntologyFacade } from "../src/modules/ontology";

const NOW = new Date("2026-12-31T05:00:00.000Z");

const fakeTx: TxManager = {
  inReadTx: async (fn) => fn(),
  inWriteTx: async (fn) => fn(),
  current: () => ({}) as never,
};

describe("ADR-0023: 비비밀 프로젝트 폴더 표식 및 프로젝트·OAuth 권한 검증", () => {
  function setupProjectService() {
    const projects = new Map<string, Project>();
    const members = new Map<string, Set<string>>();

    const privateProj = Project.create({
      id: "11111111-1111-4111-8111-111111111111",
      slug: "secret-proj",
      name: "Secret Project",
      repoSlug: "org/secret",
      ontologyProductKey: null,
      visibility: "private",
      now: NOW,
    });
    const publicProj = Project.create({
      id: "22222222-2222-4222-8222-222222222222",
      slug: "open-proj",
      name: "Open Project",
      repoSlug: "org/open",
      ontologyProductKey: null,
      visibility: "internal",
      now: NOW,
    });
    projects.set(privateProj.id, privateProj);
    projects.set(publicProj.id, publicProj);
    members.set(privateProj.id, new Set(["owner-1"]));

    const projectRepo: ProjectRepository = {
      findById: async (id) => projects.get(id) ?? null,
      findBySlug: async (slug) =>
        Array.from(projects.values()).find((p) => p.slug === slug) ?? null,
      save: async (project) => {
        projects.set(project.id, project);
      },
      addMember: async (projectId, userId) => {
        const set = members.get(projectId) ?? new Set<string>();
        set.add(userId);
        members.set(projectId, set);
      },
      hasMember: async (projectId, userId) => members.get(projectId)?.has(userId) ?? false,
      countMembers: async (projectId) => members.get(projectId)?.size ?? 0,
      listMemberProjectIds: async (userId) =>
        Array.from(members.entries())
          .filter(([, set]) => set.has(userId))
          .map(([id]) => id),
      listProjectIdsWithMembers: async () =>
        Array.from(members.entries())
          .filter(([, set]) => set.size > 0)
          .map(([id]) => id),
    };

    const identityQuery = {
      listProjects: async () =>
        Array.from(projects.values()).map((p) => ({
          id: p.id,
          publicId: p.publicId,
          slug: p.slug,
          name: p.name,
          repoSlug: p.repoSlug,
          ontologyProductKey: p.ontologyProductKey,
          visibility: p.visibility,
          isActive: p.isActive,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        })),
    } as unknown as IdentityQuery;

    return {
      service: new ProjectService(projectRepo, identityQuery, fakeTx, new FixedClock(NOW)),
      privateProj,
      publicProj,
    };
  }

  it("member는 비소속 private 프로젝트가 list/get/snippets에서 제외·차단되고 스니펫에 비밀 markerToken이 없다", async () => {
    const { service } = setupProjectService();
    const member: AuthPrincipal = {
      userId: "member-1",
      email: "m@example.com",
      displayName: "Member",
      role: "member",
      authType: "session",
      scopes: ["mcp:read"],
      allowedProjectIds: null,
    };

    const list = await service.listProjects(member);
    expect(list.map((p) => p.slug)).toEqual(["open-proj"]);
    await expect(service.getProjectBySlug(member, "secret-proj")).rejects.toThrow();
    await expect(service.getSnippets(member, "secret-proj")).rejects.toThrow();

    const snippets = await service.getSnippets(member, "open-proj");
    expect(snippets.markerJson).toEqual({ schemaVersion: 1, project: "open-proj" });
    expect("markerToken" in snippets.markerJson).toBe(false);
  });

  it("projects:write 없는 OAuth 토큰은 fellow_init_project 신규 등록이 차단된다", async () => {
    const { service } = setupProjectService();
    const oauthReadOnly: AuthPrincipal = {
      userId: "owner-1",
      email: "o@example.com",
      displayName: "Owner",
      role: "owner",
      authType: "oauth",
      scopes: ["mcp:read", "ontology:read"],
      allowedProjectIds: null,
    };

    await expect(
      service.ensureProjectForOnboarding({
        principal: oauthReadOnly,
        slug: "brand-new",
        name: "Brand New",
      }),
    ).rejects.toThrow("projects:write");
  });

  it("OAuth grant의 allowedProjectIds가 McpGuardService로 그대로 전달된다", async () => {
    const allowedId = "11111111-1111-4111-8111-111111111111";
    const grant = OAuthGrant.create({
      id: "g-1",
      userId: "u-1",
      clientId: "c-1",
      approvedScopes: ["mcp:read"],
      allowedProjectIds: [allowedId],
      now: NOW,
    });
    expect(grant.allowedProjectIds).toEqual([allowedId]);
    expect(grant.hasSameAllowedProjects([allowedId])).toBe(true);
    expect(grant.hasSameAllowedProjects(null)).toBe(false);

    let capturedAllowed: ReadonlyArray<string> | null | undefined;
    const identity = {
      authenticatePat: async () => null,
      verifyOAuthAccessToken: async () => ({
        tokenId: "t-1",
        grantId: "g-1",
        clientId: "c-1",
        appSlug: "mcp",
        userId: "u-1",
        email: "u@example.com",
        displayName: "User",
        title: "",
        role: "member" as const,
        roleIds: [],
        roles: [],
        permissions: [],
        primaryTeamId: null,
        primaryTeamSlug: null,
        teamIds: [],
        groups: [],
        scopes: ["mcp:read" as const],
        allowedProjectIds: [allowedId],
      }),
      resolveAuthorizedProject: async ({ principal, projectSlug, guardMode }: {
        principal: AuthPrincipal;
        projectSlug: string;
        guardMode?: "project_query" | "marker_verified";
      }) => {
        capturedAllowed = principal.allowedProjectIds;
        return {
          project: {
            id: allowedId,
            slug: projectSlug,
            name: "Allowed",
            repoSlug: null,
            ontologyProductKey: null,
            visibility: "private" as const,
            isActive: true,
          },
          guardMode: guardMode ?? "project_query",
        };
      },
    };
    const auditRepo: McpAuditRepository = {
      record: async () => undefined,
      listRecent: async () => [],
    };
    const guard = new McpGuardService(
      identity as never,
      auditRepo,
      fakeTx,
      new FixedClock(NOW),
    );
    const ctx = await guard.authenticateAndBindRequest({
      authHeader: "Bearer oauth_tok",
      queryProjectSlug: "secret-proj",
    });
    expect(ctx.principal.allowedProjectIds).toEqual([allowedId]);
    expect(capturedAllowed).toEqual([allowedId]);
  });
});

describe("이슈 A: AssistantToolRegistry SPI 및 캘린더·알림·메시징 도구 연동", () => {
  const principal: AuthPrincipal = {
    userId: "user-1",
    email: "dev@example.com",
    displayName: "Dev",
    role: "member",
    authType: "session",
    scopes: [],
    allowedProjectIds: null,
  };

  it("캘린더·알림 도구와 AssistantToolRegistry SPI(메시징 channel_list + 승인 실행 위임)를 조립한다", async () => {
    const savedApprovals: AssistantApproval[] = [];
    const calendar: CalendarFacade = {
      listExternalCalendarCount: async () => 0,
      listCalendars: async () => ({
        items: [
          {
            id: "cal-1",
            layerKey: "personal:user-1",
            scopeType: "personal",
            name: "내 캘린더",
            description: "",
            colorToken: "primary",
            ownerUserId: "user-1",
            teamId: null,
            sourceAppSlug: null,
            isDefault: true,
            isReadOnly: false,
            visible: true,
            canWrite: true,
            createdAt: NOW.toISOString(),
          },
        ],
      }),
      listEvents: async () => ({ items: [] }),
      createEvent: vi.fn(async (_principal, body) => ({
        occurrenceId: "occ-1",
        eventId: "ev-1",
        calendarId: body.calendarId,
        calendarName: "내 캘린더",
        scopeType: "personal" as const,
        colorToken: "primary" as const,
        title: body.title,
        description: body.description ?? "",
        location: body.location ?? "",
        startsAt: body.startsAt,
        endsAt: body.endsAt,
        allDay: Boolean(body.allDay),
        timezone: "Asia/Seoul",
        rrule: null,
        isRecurring: false,
        visibility: "default" as const,
        sourceAppSlug: null,
        externalId: null,
        deepLinkPath: null,
        isReadOnly: false,
        canEdit: true,
        createdBy: "user-1",
        attendees: [],
        targetUserIds: [],
        overlayUserId: null,
        overlayUserName: null,
      })),
    };

    const notifications: NotificationsFacade = {
      send: async () => ({ recipientCount: 0, notificationIds: [] }),
      dispatchChatPush: async () => ({ attempted: 0, delivered: 0, expired: 0, failed: 0 }),
      listForUser: async () => ({
        unreadCount: 1,
        items: [
          {
            id: "notif-1",
            appSlug: null,
            title: "새 알림",
            body: "확인하세요",
            deepLinkPath: null,
            readAt: null,
            createdAt: NOW.toISOString(),
          },
        ],
      }),
      markRead: vi.fn(async (_p, id) => ({
        id,
        appSlug: null,
        title: "새 알림",
        body: "확인하세요",
        deepLinkPath: null,
        readAt: NOW.toISOString(),
        createdAt: NOW.toISOString(),
      })),
      markAllRead: vi.fn(async () => ({ markedCount: 1 })),
    };

    const groupRoom = ChatRoom.createGroup({
      id: "room-1",
      name: "일반",
      description: "팀 채널",
      roomType: "channel_public",
      createdByUserId: "user-1",
      now: NOW,
    });
    const messagingQuery = {
      listRoomsForUser: async () => [
        {
          room: groupRoom,
          membership: ChatRoomMember.createUser({
            id: "mem-1",
            roomId: groupRoom.id,
            userId: "user-1",
            role: "owner",
            now: NOW,
          }),
          activeMembers: [],
        },
      ],
    } as unknown as MessagingQuery;

    const registry = new AssistantToolRegistry();
    registry.register(new MessagingAssistantToolProvider(messagingQuery, fakeTx));
    registry.register({
      id: "custom-spi",
      buildTools: () => [
        {
          name: "custom_ping",
          description: "테스트용 SPI 도구",
          source: "core",
          inputJsonSchema: { type: "object", properties: {} },
          execute: async () => ({ ok: true }),
        },
      ],
      executeApprovedTool: async ({ toolName }) =>
        toolName === "custom_approved" ? { summary: "커스텀 승인 실행 완료" } : null,
    });

    const repo = {
      saveApproval: async (approval: AssistantApproval) => {
        savedApprovals.push(approval);
      },
    } as unknown as AssistantRepository;

    const builder = new AssistantToolBuilder(
      {} as OntologyFacade,
      {} as CatalogFacade,
      {} as FeedFacade,
      repo,
      fakeTx,
      new FixedClock(NOW),
      undefined,
      undefined,
      undefined,
      calendar,
      notifications,
      registry,
    );

    const tools = builder.buildCoreTools({
      principal,
      threadId: "thread-1",
      includeWriteApprovalTools: true,
      onApprovalCreated: () => undefined,
    });
    const names = tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "calendar_list",
        "calendar_list_events",
        "calendar_create_event",
        "notifications_list",
        "notifications_mark_read",
        "channel_list",
        "custom_ping",
      ]),
    );

    // channel_list 실행 확인
    const channelListResult = await tools.find((t) => t.name === "channel_list")!.execute({});
    expect(channelListResult).toEqual([
      expect.objectContaining({ id: "room-1", name: "일반" }),
    ]);

    // calendar_create_event 승인 카드 생성 → 승인 실행
    const proposeRes = (await tools.find((t) => t.name === "calendar_create_event")!.execute({
      title: "주간 싱크",
      startsAt: "2026-12-31T10:00:00+09:00",
      endsAt: "2026-12-31T11:00:00+09:00",
    })) as { __fellowApprovalRequired: boolean; approvalId: string };
    expect(proposeRes.__fellowApprovalRequired).toBe(true);
    expect(savedApprovals).toHaveLength(1);
    expect(savedApprovals[0]!.summary).toBe("2026.12.31 (목) 10:00 ~ 11:00");
    expect(savedApprovals[0]!.summary).not.toContain("T");

    const execSummary = await builder.executeApprovedTool(principal, savedApprovals[0]!);
    expect(execSummary).toContain("주간 싱크");
    expect(calendar.createEvent).toHaveBeenCalledTimes(1);

    // SPI 승인 실행 위임
    const spiSummary = await builder.executeApprovedToolByName(
      principal,
      "custom_approved",
      {},
    );
    expect(spiSummary).toBe("커스텀 승인 실행 완료");

    // 알림 읽음 처리
    await tools.find((t) => t.name === "notifications_mark_read")!.execute({ all: true });
    expect(notifications.markAllRead).toHaveBeenCalledTimes(1);
  });
});

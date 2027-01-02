import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getEnv } from "../src/shared/config/env";
import { FixedClock } from "../src/shared/domain/clock";
import { BusinessException } from "../src/shared/error/business-exception";
import { CommonErrorCode } from "../src/shared/error/error-code";
import type { MailSenderPort } from "../src/shared/mail/mail-sender.port";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import * as secretBox from "../src/shared/security/secret-box";
import { RateLimitGuard } from "../src/shared/web";
import type { AssistantFacade, BotSummary } from "../src/modules/assistant";
import { AssistantService } from "../src/modules/assistant/application/chat/assistant.service";
import type { AssistantQuery } from "../src/modules/assistant/application/assistant.query";
import type { AssistantRepository } from "../src/modules/assistant/domain/assistant.repository";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import { SmtpSettingsService } from "../src/modules/branding/application/smtp/smtp.service";
import { WorkspaceSmtpSettings } from "../src/modules/branding/domain/smtp-settings";
import type { SmtpSettingsRepository } from "../src/modules/branding/domain/smtp-settings.repository";
import type { AuthPrincipal, IdentityFacade } from "../src/modules/identity";
import type { IdentityQuery } from "../src/modules/identity/application/identity.query";
import { OAuthService } from "../src/modules/identity/application/oauth/oauth.service";
import { RoleService } from "../src/modules/identity/application/role/role.service";
import { TeamService } from "../src/modules/identity/application/team/team.service";
import { PatService } from "../src/modules/identity/application/token/pat.service";
import { OAuthClient } from "../src/modules/identity/domain/oauth/oauth-client";
import { OAuthGrant } from "../src/modules/identity/domain/oauth/oauth-grant";
import type { OAuthRepository } from "../src/modules/identity/domain/oauth/oauth.repository";
import { DEFAULT_MEMBER_PERMISSIONS, SYSTEM_ROLE_IDS } from "../src/modules/identity/domain/role/permission-key";
import { Role } from "../src/modules/identity/domain/role/role";
import type { RoleRepository } from "../src/modules/identity/domain/role/role.repository";
import { Team } from "../src/modules/identity/domain/team/team";
import type { TeamRepository } from "../src/modules/identity/domain/team/team.repository";
import type { PatRepository } from "../src/modules/identity/domain/token/pat.repository";
import { PersonalAccessToken } from "../src/modules/identity/domain/token/personal-access-token";
import { User } from "../src/modules/identity/domain/user/user";
import type { UserRepository } from "../src/modules/identity/domain/user/user.repository";
import { InMemoryWsTicketStore } from "../src/modules/identity/infrastructure/in-memory-ws-ticket.store";
import { RoomsService } from "../src/modules/messaging/application/rooms/rooms.service";
import { BotTurnOrchestrator } from "../src/modules/messaging/application/runtime/bot-turn.orchestrator";
import { MessagingPresenter } from "../src/modules/messaging/application/runtime/messaging-presenter";
import type { MessagingQuery } from "../src/modules/messaging/application/messaging.query";
import type { ChatApprovalRepository } from "../src/modules/messaging/domain/approval/chat-approval.repository";
import { ChatBotRun } from "../src/modules/messaging/domain/message/chat-bot-run";
import type { ChatMessageRepository } from "../src/modules/messaging/domain/message/chat-message.repository";
import type { RealtimeBrokerPort } from "../src/modules/messaging/domain/ports/realtime-broker.port";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import type { ChatRoomRepository } from "../src/modules/messaging/domain/room/chat-room.repository";
import type { BotScheduleRepository } from "../src/modules/messaging/domain/schedule/bot-schedule.repository";
import { DrizzleChatMessageRepository } from "../src/modules/messaging/infrastructure/drizzle-chat-message.repository";
import type { CatalogFacade } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import type { NotificationsFacade } from "../src/modules/notifications";
import type { OntologyFacade } from "../src/modules/ontology";

const BASE_TIME = new Date("2026-12-27T01:00:00.000Z");

const ownerPrincipal: AuthPrincipal = {
  userId: "00000000-0000-4000-8000-000000000001",
  email: "owner@example.org",
  displayName: "소유자",
  role: "owner",
  authType: "session",
  scopes: [],
  allowedProjectIds: null,
};

function makeTx(): TxManager {
  return {
    inReadTx: (fn) => fn(),
    inWriteTx: (fn) => fn(),
    current: () => ({}) as never,
  };
}

describe("Wave 1 백엔드 감사 보강 회귀 테스트", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalDisableRateLimit = process.env.FELLOW_DISABLE_RATE_LIMIT;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalDisableRateLimit === undefined) {
      delete process.env.FELLOW_DISABLE_RATE_LIMIT;
    } else {
      process.env.FELLOW_DISABLE_RATE_LIMIT = originalDisableRateLimit;
    }
  });

  describe("SMTP passwordHint 저장 및 1회 백필", () => {
    it("비밀번호 저장 시 마스킹 힌트를 기록하고 이후 조회에서 복호화하지 않는다", async () => {
      let stored: WorkspaceSmtpSettings | null = null;
      const saveSpy = vi.fn(async (settings: WorkspaceSmtpSettings) => {
        stored = WorkspaceSmtpSettings.reconstitute({
          id: settings.id,
          enabled: settings.enabled,
          requireEmailMfa: settings.requireEmailMfa,
          host: settings.host,
          port: settings.port,
          secure: settings.secure,
          username: settings.username,
          passwordEncrypted: settings.passwordEncrypted,
          passwordHint: settings.passwordHint,
          fromAddress: settings.fromAddress,
          updatedByUserId: settings.updatedByUserId,
          updatedAt: settings.updatedAt,
        });
      });
      const readStored = (): WorkspaceSmtpSettings | null => stored;
      const repo: SmtpSettingsRepository = {
        findSingleton: async () => stored,
        save: saveSpy,
      };
      const service = new SmtpSettingsService(
        makeTx(),
        new FixedClock(BASE_TIME),
        repo,
        { send: async () => ({ delivered: true }) } as unknown as MailSenderPort,
      );
      const decryptSpy = vi.spyOn(secretBox, "decryptSecret");

      const updated = await service.updateSettings(ownerPrincipal, {
        enabled: true,
        requireEmailMfa: false,
        host: "smtp.example.org",
        port: 587,
        secure: false,
        username: "mailer",
        password: "super-secret-smtp-password",
        fromAddress: "noreply@example.org",
      });
      expect(updated.hasPassword).toBe(true);
      expect(updated.passwordHint).toBe("supe...word");
      expect(saveSpy).toHaveBeenCalledTimes(1);

      const loaded = await service.getSettings();
      expect(loaded.passwordHint).toBe("supe...word");
      expect(decryptSpy).not.toHaveBeenCalled();

      const cleared = await service.updateSettings(ownerPrincipal, {
        enabled: false,
        requireEmailMfa: false,
        host: "smtp.example.org",
        port: 587,
        secure: false,
        username: "mailer",
        password: null,
        fromAddress: "noreply@example.org",
      });
      expect(cleared.hasPassword).toBe(false);
      expect(cleared.passwordHint).toBeNull();
      expect(readStored()?.passwordHint).toBe("");
    });

    it("레거시 암호문(passwordHint='')은 최초 1회만 복호화·저장하고 재조회 시 생략한다", async () => {
      const env = getEnv();
      const encrypted = secretBox.encryptSecret(
        "legacy-smtp-secret-9999",
        env.FELLOW_SECRET_KEY ?? env.SESSION_SECRET,
      );
      let stored = WorkspaceSmtpSettings.reconstitute({
        id: WorkspaceSmtpSettings.SINGLETON_ID,
        enabled: true,
        requireEmailMfa: false,
        host: "smtp.example.org",
        port: 587,
        secure: false,
        username: "mailer",
        passwordEncrypted: encrypted,
        passwordHint: "",
        fromAddress: "noreply@example.org",
        updatedByUserId: ownerPrincipal.userId,
        updatedAt: BASE_TIME,
      });
      const saveSpy = vi.fn(async (settings: WorkspaceSmtpSettings) => {
        stored = settings;
      });
      const repo: SmtpSettingsRepository = {
        findSingleton: async () => stored,
        save: saveSpy,
      };
      const service = new SmtpSettingsService(
        makeTx(),
        new FixedClock(BASE_TIME),
        repo,
        { send: async () => ({ delivered: true }) } as unknown as MailSenderPort,
      );
      const decryptSpy = vi.spyOn(secretBox, "decryptSecret");

      const first = await service.getSettings();
      expect(first.passwordHint).toBe("lega...9999");
      expect(decryptSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(stored.passwordHint).toBe("lega...9999");

      const second = await service.getSettings();
      expect(second.passwordHint).toBe("lega...9999");
      expect(decryptSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("ChatBotRun billingSource 연결", () => {
    it("ChatBotRun 기본값('org')과 완료 시 개인 과금 전환('personal')을 저장한다", async () => {
      const savedValues: Array<Record<string, unknown>> = [];
      const updatedSets: Array<Record<string, unknown>> = [];
      const tx: TxManager = {
        inReadTx: (fn) => fn(),
        inWriteTx: (fn) => fn(),
        current: () =>
          ({
            insert: () => ({
              values: (val: Record<string, unknown>) => {
                savedValues.push(val);
                return {
                  onConflictDoUpdate: (cfg: { set: Record<string, unknown> }) => {
                    updatedSets.push(cfg.set);
                    return Promise.resolve();
                  },
                };
              },
            }),
          }) as never,
      };

      const repo = new DrizzleChatMessageRepository(tx);
      const run = ChatBotRun.start({
        id: "run-1",
        roomId: "room-1",
        botId: "bot-1",
        triggerType: "dm",
        now: BASE_TIME,
      });
      expect(run.billingSource).toBe("org");

      run.complete({
        responseMessageId: "msg-1",
        modelUsed: "openai/gpt-4o-mini",
        billingSource: "personal",
        inputTokens: 10,
        outputTokens: 20,
        estimatedCostUsd: 0.001,
        now: BASE_TIME,
      });
      expect(run.billingSource).toBe("personal");

      await repo.saveBotRun(run);
      expect(savedValues[0]?.billingSource).toBe("personal");
      expect(updatedSets[0]?.billingSource).toBe("personal");
    });

    it("BotTurnOrchestrator가 시작·완료 시 billingSource를 saveBotRun에 전달한다", async () => {
      const snapshots: string[] = [];
      const room = ChatRoom.createBotDm({
        id: "room-1",
        userId: ownerPrincipal.userId,
        botId: "bot-1",
        botName: "테스트 봇",
        now: BASE_TIME,
      });
      const roomRepo = {
        findById: async () => room,
        listActiveUserIdsInRoom: async () => [ownerPrincipal.userId],
        allocateNextSeq: async () => 1,
        saveRoom: async () => undefined,
      } as unknown as ChatRoomRepository;
      const messageRepo = {
        saveBotRun: async (run: ChatBotRun) => {
          snapshots.push(`${run.status}:${run.billingSource}`);
        },
        listRecentForBotContext: async () => [],
        saveMessage: async () => undefined,
      } as unknown as ChatMessageRepository;
      const botSummary: BotSummary = {
        id: "bot-1",
        scope: "personal",
        ownerUserId: ownerPrincipal.userId,
        name: "테스트 봇",
        description: "",
        avatarShape: "cat",
        avatarColor: "emerald",
        avatarUrl: null,
        handle: "@bot",
        engine: "builtin",
        acpEndpoint: "",
        thinkingLevel: "보통",
        invokeScope: "전체",
        coreConnections: { knowledge: true, feed: true, memory: true },
        disabledEquipmentKeys: [],
        isDefault: true,
      };
      const assistant = {
        findReadableBot: async () => botSummary,
        runBotTurn: async () => ({
          text: "응답",
          toolCalls: [],
          modelUsed: "openai/gpt-4o-mini",
          billingSource: "personal" as const,
          inputTokens: 5,
          outputTokens: 6,
          estimatedCostUsd: 0,
        }),
      } as unknown as AssistantFacade;
      const presenter = {
        resolveActors: async () => ({ users: new Map(), bots: new Map([[botSummary.id, botSummary]]) }),
        toMessageViews: () => [{ id: "m-1" }],
      } as unknown as MessagingPresenter;
      const broker = {
        publishToUser: () => undefined,
        publishToUsers: () => undefined,
      } as unknown as RealtimeBrokerPort;

      const orchestrator = new BotTurnOrchestrator(
        roomRepo,
        messageRepo,
        {} as ChatApprovalRepository,
        {} as BotScheduleRepository,
        assistant,
        { send: async () => undefined } as unknown as NotificationsFacade,
        broker,
        presenter,
        makeTx(),
        new FixedClock(BASE_TIME),
      );

      await orchestrator.executeScheduledRun(
        {
          id: "sched-1",
          roomId: room.id,
          botId: botSummary.id,
          title: "점검",
          prompt: "브리핑",
          notifyOnComplete: false,
        } as never,
        {
          id: ownerPrincipal.userId,
          email: ownerPrincipal.email,
          displayName: ownerPrincipal.displayName,
          role: ownerPrincipal.role,
          title: "",
          isActive: true,
          presenceStatus: "online",
          statusMessage: "",
          statusClearLabel: "",
        },
      );

      expect(snapshots).toEqual(["running:org", "completed:personal"]);
    });
  });

  describe("RateLimitGuard", () => {
    function makeContext(ip: string, options: { bucket: string; max: number; windowMs: number }) {
      const headers = new Map<string, string>();
      const reflector = {
        getAllAndOverride: () => options,
      } as unknown as Reflector;
      const context = {
        switchToHttp: () => ({
          getRequest: () => ({ ip }),
          getResponse: () => ({
            header: (name: string, value: string) => {
              headers.set(name, value);
            },
          }),
        }),
        getHandler: () => ({}),
        getClass: () => class TestCtrl {},
      } as unknown as ExecutionContext;
      return { context, reflector, headers };
    }

    it("NODE_ENV=test 또는 FELLOW_DISABLE_RATE_LIMIT=true이면 제한을 비활성화한다", () => {
      const { context, reflector } = makeContext("10.0.0.1", {
        bucket: "auth:login",
        max: 1,
        windowMs: 60_000,
      });
      const guard = new RateLimitGuard(reflector, new FixedClock(BASE_TIME));

      process.env.NODE_ENV = "test";
      expect(guard.canActivate(context)).toBe(true);
      expect(guard.canActivate(context)).toBe(true);

      process.env.NODE_ENV = "production";
      process.env.FELLOW_DISABLE_RATE_LIMIT = "true";
      expect(guard.canActivate(context)).toBe(true);
      expect(guard.canActivate(context)).toBe(true);
    });

    it("활성화 시 IP·버킷별 요청 한도를 초과하면 429와 Retry-After를 반환하고 윈도우 후 초기화한다", () => {
      process.env.NODE_ENV = "production";
      delete process.env.FELLOW_DISABLE_RATE_LIMIT;

      let now = BASE_TIME;
      const clock = { now: () => now };
      const { context, reflector, headers } = makeContext("10.0.0.2", {
        bucket: "auth:login",
        max: 2,
        windowMs: 60_000,
      });
      const guard = new RateLimitGuard(reflector, clock);

      expect(guard.canActivate(context)).toBe(true);
      expect(guard.canActivate(context)).toBe(true);

      try {
        guard.canActivate(context);
        expect.fail("한도 초과 시 예외가 발생해야 합니다.");
      } catch (err) {
        expect(err).toBeInstanceOf(BusinessException);
        const biz = err as BusinessException;
        expect(biz.errorCode).toEqual(CommonErrorCode.RATE_LIMITED);
        expect(biz.errorCode.httpStatus).toBe(429);
        expect(headers.get("Retry-After")).toBe("60");
      }

      const { context: otherIpCtx } = makeContext("10.0.0.3", {
        bucket: "auth:login",
        max: 2,
        windowMs: 60_000,
      });
      expect(guard.canActivate(otherIpCtx)).toBe(true);

      now = new Date(BASE_TIME.getTime() + 60_001);
      expect(guard.canActivate(context)).toBe(true);
    });
  });

  describe("N+1 배치 조회 · 스로틀 · 티켓 정리", () => {
    it("AssistantService.listBots는 장비·기억 개수·카탈로그 조회를 배치/캐시한다", async () => {
      const bot1 = AssistantProfile.createBot({
        id: "bot-1",
        scope: "org",
        ownerUserId: ownerPrincipal.userId,
        name: "지원 봇",
        now: BASE_TIME,
      });
      const bot2 = AssistantProfile.createBot({
        id: "bot-2",
        scope: "org",
        ownerUserId: ownerPrincipal.userId,
        name: "조직 봇",
        now: BASE_TIME,
      });
      const listEquipmentsSpy = vi.fn(async () => []);
      const listEquipmentsBatchSpy = vi.fn(
        async () =>
          new Map([
            [
              bot1.id,
              [
                {
                  id: "eq-1",
                  profileId: bot1.id,
                  itemType: "skill" as const,
                  canonicalKey: "skill.shared",
                  enabled: true,
                  permissionMode: "ask_write" as const,
                  createdAt: BASE_TIME,
                  updatedAt: BASE_TIME,
                },
              ],
            ],
            [
              bot2.id,
              [
                {
                  id: "eq-2",
                  profileId: bot2.id,
                  itemType: "skill" as const,
                  canonicalKey: "skill.shared",
                  enabled: true,
                  permissionMode: "ask_write" as const,
                  createdAt: BASE_TIME,
                  updatedAt: BASE_TIME,
                },
              ],
            ],
          ]),
      );
      const listMemoriesSpy = vi.fn(async () => []);
      const countMemoriesSpy = vi.fn(
        async () =>
          new Map([
            [bot1.id, 7],
            [bot2.id, 3],
          ]),
      );
      const getSkillDetailSpy = vi.fn(async () => ({
        title: "공용 스킬",
        description: "설명",
        status: "verified",
        spec: {},
      }));

      const repo = {
        findPersonalProfileByOwner: async () => bot1,
        listAccessibleProfiles: async () => [bot1, bot2],
        countPendingApprovals: async () => 2,
        listEquipments: listEquipmentsSpy,
        listEquipmentsByProfileIds: listEquipmentsBatchSpy,
        listMemoriesByProfile: listMemoriesSpy,
        countMemoriesByProfiles: countMemoriesSpy,
      } as unknown as AssistantRepository;

      const service = new AssistantService(
        repo,
        {} as AssistantQuery,
        { listActive: async () => [] } as unknown as LlmProviderRepository,
        {} as never,
        {} as never,
        {} as never,
        {} as OntologyFacade,
        { getSkillDetail: getSkillDetailSpy } as unknown as CatalogFacade,
        {} as FeedFacade,
        makeTx(),
        new FixedClock(BASE_TIME),
      );

      const result = await service.listBots(ownerPrincipal);
      expect(result.map((r) => r.memoryCount)).toEqual([7, 3]);
      expect(listEquipmentsSpy).not.toHaveBeenCalled();
      expect(listMemoriesSpy).not.toHaveBeenCalled();
      expect(listEquipmentsBatchSpy).toHaveBeenCalledTimes(1);
      expect(countMemoriesSpy).toHaveBeenCalledTimes(1);
      expect(getSkillDetailSpy).toHaveBeenCalledTimes(1);
    });

    it("RoleService.replaceMembers/deleteRole는 배치 메서드를 사용한다", async () => {
      const ownerRole = Role.create({
        id: SYSTEM_ROLE_IDS.owner,
        slug: "owner",
        name: "소유자",
        isSystem: true,
        position: 0,
        permissions: [],
        now: BASE_TIME,
      });
      const memberRole = Role.create({
        id: SYSTEM_ROLE_IDS.member,
        slug: "member",
        name: "멤버",
        isSystem: true,
        position: 2,
        permissions: DEFAULT_MEMBER_PERMISSIONS,
        now: BASE_TIME,
      });
      const customRole = Role.create({
        id: "role-custom",
        slug: "editor",
        name: "편집자",
        isSystem: false,
        position: 5,
        permissions: ["knowledge.read"],
        now: BASE_TIME,
      });
      const users = new Map<string, User>([
        [
          "u-1",
          User.create({
            id: "u-1",
            email: "u1@example.org",
            displayName: "U1",
            passwordHash: "h",
            role: "member",
            now: BASE_TIME,
          }),
        ],
        [
          "u-2",
          User.create({
            id: "u-2",
            email: "u2@example.org",
            displayName: "U2",
            passwordHash: "h",
            role: "member",
            now: BASE_TIME,
          }),
        ],
      ]);
      const roleByUser = new Map<string, string[]>([
        ["u-1", [memberRole.id]],
        ["u-2", [memberRole.id]],
      ]);
      const roles = new Map([
        [ownerRole.id, ownerRole],
        [memberRole.id, memberRole],
        [customRole.id, customRole],
      ]);
      const replaceUserRolesSpy = vi.fn(async () => undefined);
      const replaceUsersRoleSpy = vi.fn(async (uids: ReadonlyArray<string>, roleId: string | null) => {
        for (const uid of uids) roleByUser.set(uid, roleId ? [roleId] : []);
      });
      const updatePrimarySpy = vi.fn(async () => undefined);
      const findByIdsSpy = vi.fn(async (ids: ReadonlyArray<string>) =>
        ids.map((id) => users.get(id)).filter((u): u is User => Boolean(u)),
      );

      const roleRepo = {
        findById: async (id: string) => roles.get(id) ?? null,
        listMemberIdsByRoleIds: async (rids: ReadonlyArray<string>) => {
          const out = new Map<string, string[]>();
          for (const rid of rids) {
            out.set(
              rid,
              [...roleByUser.entries()].filter(([, list]) => list.includes(rid)).map(([uid]) => uid),
            );
          }
          return out;
        },
        listRolesByUserIds: async (uids: ReadonlyArray<string>) => {
          const out = new Map<string, Role[]>();
          for (const uid of uids) {
            out.set(
              uid,
              (roleByUser.get(uid) ?? [])
                .map((rid) => roles.get(rid))
                .filter((r): r is Role => Boolean(r)),
            );
          }
          return out;
        },
        replaceUserRoles: replaceUserRolesSpy,
        replaceUsersRole: replaceUsersRoleSpy,
        save: async (role: Role) => {
          roles.set(role.id, role);
        },
      } as unknown as RoleRepository;
      const userRepo = {
        findByIds: findByIdsSpy,
        updatePrimaryRoleByIds: updatePrimarySpy,
      } as unknown as UserRepository;

      const service = new RoleService(roleRepo, userRepo, makeTx(), new FixedClock(BASE_TIME));
      await service.replaceMembers(customRole.id, ["u-1", "u-2"], ownerPrincipal);
      expect(replaceUserRolesSpy).not.toHaveBeenCalled();
      expect(replaceUsersRoleSpy).toHaveBeenCalledWith(["u-1", "u-2"], customRole.id);

      await service.deleteRole(customRole.id, ownerPrincipal, memberRole.id);
      expect(replaceUsersRoleSpy).toHaveBeenLastCalledWith(["u-1", "u-2"], memberRole.id);
      expect(updatePrimarySpy).toHaveBeenCalledWith(["u-1", "u-2"], "member", BASE_TIME);
    });

    it("TeamService는 createTeam/updateTeam/replaceMembers 후 단일 팀만 조회한다", async () => {
      const parentTeam = Team.create({
        id: "team-root",
        slug: "root",
        name: "루트 팀",
        now: BASE_TIME,
      });
      const teams = new Map<string, Team>([[parentTeam.id, parentTeam]]);
      const listMembersByTeamIdsSpy = vi.fn(async () => new Map());
      const teamRepo = {
        findBySlug: async () => null,
        findById: async (id: string) => teams.get(id) ?? null,
        listActive: async () => [...teams.values()],
        listMembersByTeamIds: listMembersByTeamIdsSpy,
        replaceMembers: async () => undefined,
        save: async (t: Team) => {
          teams.set(t.id, t);
        },
      } as unknown as TeamRepository;
      const identityQuery = {
        findUserSummariesByIds: async () => new Map(),
      } as unknown as IdentityQuery;

      const service = new TeamService(
        teamRepo,
        {} as RoleRepository,
        identityQuery,
        makeTx(),
        new FixedClock(BASE_TIME),
      );

      const created = await service.createTeam(
        { slug: "child", name: "하위 팀", parentId: parentTeam.id },
        ownerPrincipal,
      );
      expect(created.depth).toBe(1);
      expect(listMembersByTeamIdsSpy).toHaveBeenCalledWith([created.id]);

      await service.updateTeam(created.id, { name: "하위 팀 수정" }, ownerPrincipal);
      expect(listMembersByTeamIdsSpy).toHaveBeenLastCalledWith([created.id]);

      await service.replaceMembers(created.id, [], ownerPrincipal);
      expect(listMembersByTeamIdsSpy).toHaveBeenLastCalledWith([created.id]);
    });

    it("RoomsService는 addMembers/createGroupRoom에서 봇 조회와 멤버 저장을 배치 처리한다", async () => {
      const room = ChatRoom.createGroup({
        id: "room-g1",
        name: "협업방",
        roomType: "channel_public",
        createdByUserId: ownerPrincipal.userId,
        now: BASE_TIME,
      });
      const existingMember = ChatRoomMember.createUser({
        id: "mem-owner",
        roomId: room.id,
        userId: ownerPrincipal.userId,
        role: "owner",
        now: BASE_TIME,
      });
      const saveMemberSpy = vi.fn(async () => undefined);
      const saveMembersSpy = vi.fn(async (_members: ReadonlyArray<ChatRoomMember>) => undefined);
      const listAccessibleBotsSpy = vi.fn(async (): Promise<BotSummary[]> => [
        {
          id: "bot-1",
          scope: "org",
          ownerUserId: ownerPrincipal.userId,
          name: "요약봇",
          description: "",
          avatarShape: "shield",
          avatarColor: "cobalt",
          avatarUrl: null,
          handle: "@summary",
          engine: "builtin",
          acpEndpoint: "",
          thinkingLevel: "보통",
          invokeScope: "전체",
          coreConnections: { knowledge: true, feed: true, memory: true },
          disabledEquipmentKeys: [],
          isDefault: false,
        },
      ]);
      const findReadableBotSpy = vi.fn();
      const savedMessages: string[] = [];

      const roomRepo = {
        findById: async () => room,
        findActiveUserMember: async () => existingMember,
        listActiveMembers: async () => [existingMember],
        listActiveUserIdsInRoom: async () => [ownerPrincipal.userId],
        allocateNextSeq: async () => 1,
        saveRoom: async () => undefined,
        saveMember: saveMemberSpy,
        saveMembers: saveMembersSpy,
      } as unknown as ChatRoomRepository;
      const messageRepo = {
        saveMessage: async (msg: { bodyText: string }) => {
          savedMessages.push(msg.bodyText);
        },
      } as unknown as ChatMessageRepository;
      const identity = {
        listActiveUsers: async () => [
          {
            id: ownerPrincipal.userId,
            email: ownerPrincipal.email,
            displayName: ownerPrincipal.displayName,
            role: "owner",
          },
          {
            id: "u-new",
            email: "new@example.org",
            displayName: "새멤버",
            role: "member",
          },
        ],
      } as unknown as IdentityFacade;
      const assistant = {
        listAccessibleBots: listAccessibleBotsSpy,
        findReadableBot: findReadableBotSpy,
      } as unknown as AssistantFacade;
      const presenter = {
        resolveActors: async () => ({ users: new Map(), bots: new Map() }),
        toMessageViews: () => [{ id: "m-sys" }],
        toRoomSummaryView: () => ({ id: room.id, name: room.name }),
        toMemberViews: () => [],
      } as unknown as MessagingPresenter;

      const service = new RoomsService(
        roomRepo,
        messageRepo,
        { listByRoom: async () => [] } as unknown as ChatApprovalRepository,
        { countActiveSchedulesByRoom: async () => 0 } as unknown as MessagingQuery,
        identity,
        assistant,
        {
          publishToUser: () => undefined,
          publishToUsers: () => undefined,
        } as unknown as RealtimeBrokerPort,
        presenter,
        makeTx(),
        new FixedClock(BASE_TIME),
      );

      await service.addMembers(ownerPrincipal, room.id, {
        userIds: [ownerPrincipal.userId, "u-new"],
        botIds: ["bot-1"],
      });

      expect(findReadableBotSpy).not.toHaveBeenCalled();
      expect(listAccessibleBotsSpy).toHaveBeenCalledTimes(1);
      expect(saveMemberSpy).not.toHaveBeenCalled();
      expect(saveMembersSpy).toHaveBeenCalledTimes(1);
      expect(saveMembersSpy.mock.calls[0]?.[0]).toHaveLength(2);
      expect(savedMessages[0]).toContain("새멤버, @요약봇");
      expect(savedMessages[0]).not.toContain("소유자님이 소유자");
    });

    it("OAuthService.listMyGrants는 findClientsByClientIds로 1회 배치 조회한다", async () => {
      const grant1 = OAuthGrant.create({
        id: "g-1",
        userId: ownerPrincipal.userId,
        clientId: "c-1",
        approvedScopes: ["identity:read"],
        now: BASE_TIME,
      });
      const grant2 = OAuthGrant.create({
        id: "g-2",
        userId: ownerPrincipal.userId,
        clientId: "c-2",
        approvedScopes: ["mcp:read"],
        now: BASE_TIME,
      });
      const client1 = OAuthClient.create({
        id: "oc-1",
        clientId: "c-1",
        clientSecretHash: "hash1",
        appSlug: "app-one",
        name: "앱 하나",
        redirectUris: ["http://localhost:3000/cb"],
        allowedOrigins: ["http://localhost:3000"],
        allowedScopes: ["identity:read"],
        now: BASE_TIME,
      });
      const client2 = OAuthClient.create({
        id: "oc-2",
        clientId: "c-2",
        clientSecretHash: "hash2",
        appSlug: "app-two",
        name: "앱 둘",
        redirectUris: ["http://localhost:3000/cb"],
        allowedOrigins: ["http://localhost:3000"],
        allowedScopes: ["mcp:read"],
        now: BASE_TIME,
      });
      const findClientSpy = vi.fn();
      const findClientsSpy = vi.fn(async () => [client1, client2]);
      const oauthRepo = {
        listActiveGrantsByUserId: async () => [grant1, grant2],
        findClientByClientId: findClientSpy,
        findClientsByClientIds: findClientsSpy,
      } as unknown as OAuthRepository;

      const service = new OAuthService(
        oauthRepo,
        {} as UserRepository,
        {} as RoleRepository,
        {} as TeamRepository,
        makeTx(),
        new FixedClock(BASE_TIME),
      );

      const views = await service.listMyGrants(ownerPrincipal);
      expect(views.map((v) => v.appSlug)).toEqual(["app-one", "app-two"]);
      expect(findClientSpy).not.toHaveBeenCalled();
      expect(findClientsSpy).toHaveBeenCalledWith(["c-1", "c-2"]);
    });

    it("PatService.authenticatePat는 lastUsedAt 갱신을 5분 단위로 제한한다", async () => {
      const { rawToken, tokenHash, tokenPrefix } = PersonalAccessToken.generateRawToken();
      const user = User.create({
        id: ownerPrincipal.userId,
        email: ownerPrincipal.email,
        displayName: ownerPrincipal.displayName,
        passwordHash: "h",
        role: "owner",
        now: BASE_TIME,
      });
      let pat = PersonalAccessToken.create({
        id: "pat-1",
        userId: user.id,
        name: "CLI",
        tokenPrefix,
        tokenHash,
        scopes: ["mcp:read"],
        allowedProjectIds: null,
        expiresAt: null,
        now: BASE_TIME,
      });
      let now = BASE_TIME;
      const touchSpy = vi.fn(async (_id: string, usedAt: Date) => {
        pat = PersonalAccessToken.reconstitute({
          id: pat.id,
          userId: pat.userId,
          name: pat.name,
          tokenPrefix: pat.tokenPrefix,
          tokenHash: pat.tokenHash,
          scopes: [...pat.scopes],
          allowedProjectIds: null,
          expiresAt: null,
          lastUsedAt: usedAt,
          revokedAt: null,
          createdAt: pat.createdAt,
        });
      });

      const service = new PatService(
        {
          findByTokenHash: async () => pat,
          touchLastUsedAt: touchSpy,
        } as unknown as PatRepository,
        { findById: async () => user } as unknown as UserRepository,
        { listRolesByUserId: async () => [] } as unknown as RoleRepository,
        {} as IdentityQuery,
        makeTx(),
        { now: () => now },
      );

      await service.authenticatePat(rawToken);
      expect(touchSpy).toHaveBeenCalledTimes(1);

      now = new Date(BASE_TIME.getTime() + 4 * 60 * 1000);
      await service.authenticatePat(rawToken);
      expect(touchSpy).toHaveBeenCalledTimes(1);

      now = new Date(BASE_TIME.getTime() + 5 * 60 * 1000);
      await service.authenticatePat(rawToken);
      expect(touchSpy).toHaveBeenCalledTimes(2);
    });

    it("InMemoryWsTicketStore는 만료 항목 정리 후 다중 탭 동일 세션 티켓을 모두 폐기한다", () => {
      let now = BASE_TIME;
      const store = new InMemoryWsTicketStore({ now: () => now });
      store.onModuleInit();

      try {
        const expired = store.issue({
          userId: "u-1",
          authType: "session",
          sessionId: "s-old",
          patId: null,
        });
        now = new Date(BASE_TIME.getTime() + 31_000);
        const tab1 = store.issue({
          userId: "u-1",
          authType: "session",
          sessionId: "s-rev",
          patId: null,
        });
        const tab2 = store.issue({
          userId: "u-1",
          authType: "session",
          sessionId: "s-rev",
          patId: null,
        });
        const other = store.issue({
          userId: "u-1",
          authType: "session",
          sessionId: "s-keep",
          patId: null,
        });

        expect(store.consume(expired.ticket)).toBeNull();
        store.revokeBySession("u-1", "s-rev");
        expect(store.consume(tab1.ticket)).toBeNull();
        expect(store.consume(tab2.ticket)).toBeNull();
        expect(store.consume(other.ticket)?.sessionId).toBe("s-keep");
      } finally {
        store.onModuleDestroy();
      }
    });
  });
});

import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { withPublicIdRetry } from "../../../../shared/domain/public-id";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { ASSISTANT_FACADE_TOKEN, type AssistantFacade } from "../../../assistant";
import { BRANDING_FACADE_TOKEN, type BrandingFacade } from "../../../branding";
import { FEED_FACADE_TOKEN, type FeedFacade } from "../../../feed";
import { IDENTITY_FACADE_TOKEN, type AuthPrincipal, type IdentityFacade } from "../../../identity";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../../../ontology";
import type { ChatApproval } from "../../domain/approval/chat-approval";
import {
  CHAT_APPROVAL_REPOSITORY,
  type ChatApprovalRepository,
} from "../../domain/approval/chat-approval.repository";
import {
  REALTIME_BROKER_PORT,
  type RealtimeBrokerPort,
} from "../../domain/ports/realtime-broker.port";
import { ChatRoom } from "../../domain/room/chat-room";
import { ChatRoomMember } from "../../domain/room/chat-room-member";
import {
  CHAT_ROOM_REPOSITORY,
  type ChatRoomRepository,
} from "../../domain/room/chat-room.repository";
import { MessagingErrorCode } from "../messaging.error-code";
import type { DecideChatApprovalRequest } from "../messaging.requests";
import type { ChatApprovalView } from "../messaging.views";
import { MessagingPresenter } from "../runtime/messaging-presenter";

@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(CHAT_APPROVAL_REPOSITORY) private readonly approvalRepo: ChatApprovalRepository,
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(ONTOLOGY_FACADE_TOKEN) private readonly ontology: OntologyFacade,
    @Inject(FEED_FACADE_TOKEN) private readonly feed: FeedFacade,
    @Inject(REALTIME_BROKER_PORT) private readonly broker: RealtimeBrokerPort,
    @Inject(MessagingPresenter) private readonly presenter: MessagingPresenter,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Optional() @Inject(BRANDING_FACADE_TOKEN) private readonly branding?: BrandingFacade,
    @Optional() @Inject(ASSISTANT_FACADE_TOKEN) private readonly assistant?: AssistantFacade,
    @Optional() @Inject(IDENTITY_FACADE_TOKEN) private readonly identity?: IdentityFacade,
  ) {}

  async decideApproval(
    principal: AuthPrincipal,
    approvalId: string,
    body: DecideChatApprovalRequest,
  ): Promise<ChatApprovalView> {
    const approval = await this.tx.inReadTx(() => this.approvalRepo.findById(approvalId));
    if (!approval) {
      throw new BusinessException(MessagingErrorCode.APPROVAL_NOT_FOUND);
    }
    const membership = await this.tx.inReadTx(() =>
      this.roomRepo.findActiveUserMember(approval.roomId, principal.userId),
    );
    if (!membership || !approval.canBeDecidedBy(principal.userId)) {
      throw new BusinessException(MessagingErrorCode.APPROVAL_NOT_FOUND);
    }
    if (approval.status !== "pending") {
      throw new BusinessException(MessagingErrorCode.APPROVAL_ALREADY_DECIDED);
    }

    if (body.decision === "reject") {
      approval.markRejected(principal.userId, body.reason, this.clock.now());
    } else {
      try {
        const resultSummary = await this.executeApprovedAction(principal, approval);
        approval.markExecuted(principal.userId, resultSummary, this.clock.now());
      } catch (err) {
        const msg = err instanceof Error ? err.message : "승인 도구 실행 중 오류가 발생했습니다.";
        approval.markFailed(principal.userId, msg, this.clock.now());
      }
    }

    const memberUserIds = await this.tx.inWriteTx(async () => {
      await this.approvalRepo.save(approval);
      return this.roomRepo.listActiveUserIdsInRoom(approval.roomId);
    });

    const view = this.presenter.toApprovalView(approval);
    this.broker.publishToUsers(memberUserIds, {
      type: "approval.updated",
      roomId: approval.roomId,
      approval: view,
    });
    return view;
  }

  private async executeApprovedAction(
    principal: AuthPrincipal,
    approval: ChatApproval,
  ): Promise<string> {
    const args = approval.toolArgs;
    if (approval.toolName === "ontology_propose_change") {
      const entityKey = String(args.entityKey ?? "").trim();
      const reason = String(args.reason ?? "메시지 봇 승인 제안").trim();
      const attributesPatch =
        typeof args.attributesPatch === "object" && args.attributesPatch !== null
          ? (args.attributesPatch as Record<string, unknown>)
          : {};
      const res = await this.ontology.proposeChange({
        entityKey,
        attributesPatch,
        reason,
        actorId: principal.userId,
        directApply: false,
        sourceChannel: "assistant",
      });
      if (res.proposalId) {
        return `${res.entityKey} 변경 제안 등록 완료 (제안 ID: ${res.proposalId}, 원본 ${res.status} 유지)`;
      }
      return `${res.entityKey} 리비전 #${res.revisionNo} (${res.status}) 초안 등록 완료`;
    }

    if (approval.toolName === "feed_publish_post") {
      const title = String(args.title ?? "").trim();
      const body = String(args.body ?? "").trim();
      const entityRefs = Array.isArray(args.entityRefs)
        ? args.entityRefs.map((x) => String(x))
        : [];
      const tags = Array.isArray(args.tags) ? args.tags.map((x) => String(x)) : [];

      const res = await this.feed.publishSystemPost({
        authorType: "agent",
        authorName: `${principal.displayName}의 봇`,
        authorHandle: `@bot-${principal.email.split("@")[0] ?? "user"}`,
        authorAvatarStyle: "pastel",
        authorBadge: "봇 보고",
        postKind: "agent_report",
        visibility: "org",
        title,
        body,
        entityRefs,
        tags,
      });
      return `피드 게시 완료 (ID: ${res.id})`;
    }

    if (approval.toolName === "workspace_update_branding") {
      if (principal.role !== "owner" && principal.role !== "admin") {
        throw new Error("워크스페이스 브랜딩 변경은 관리자만 승인할 수 있습니다.");
      }
      if (!this.branding) {
        throw new Error("브랜딩 서비스를 사용할 수 없습니다.");
      }
      const updated = await this.branding.updateBranding(principal, {
        name: typeof args.name === "string" ? args.name : undefined,
        tagline: typeof args.tagline === "string" ? args.tagline : undefined,
      });
      return `워크스페이스 브랜딩 변경 완료 (${updated.name})`;
    }

    if (approval.toolName === "agent_update_profile") {
      if (principal.role !== "owner" && principal.role !== "admin") {
        throw new Error("에이전트 설정 변경은 관리자만 승인할 수 있습니다.");
      }
      if (!this.assistant) {
        throw new Error("에이전트 서비스를 사용할 수 없습니다.");
      }
      const botId = String(args.botId ?? "").trim();
      const updated = await this.assistant.updateBotProfile(
        {
          userId: principal.userId,
          email: principal.email,
          displayName: principal.displayName,
          role: principal.role,
        },
        botId,
        {
          name: typeof args.name === "string" ? args.name : undefined,
          description: typeof args.description === "string" ? args.description : undefined,
          systemInstructions:
            typeof args.systemInstructions === "string" ? args.systemInstructions : undefined,
          preferredModel:
            typeof args.preferredModel === "string" ? args.preferredModel : undefined,
        },
      );
      return `에이전트('${updated.name}') 설정 변경 완료`;
    }

    if (approval.toolName === "channel_create") {
      const name = String(args.name ?? "").trim();
      const description = typeof args.description === "string" ? args.description.trim() : "";
      const roomType =
        args.roomType === "channel_private" || args.roomType === "group"
          ? args.roomType
          : "channel_public";
      const inviteUserIds = Array.isArray(args.inviteUserIds)
        ? [...new Set(args.inviteUserIds.map((x) => String(x)).filter(Boolean))]
        : [];
      const inviteBotIds = Array.isArray(args.inviteBotIds)
        ? [...new Set(args.inviteBotIds.map((x) => String(x)).filter(Boolean))]
        : [];
      const validUsers =
        inviteUserIds.length > 0 && this.identity
          ? (await this.identity.listActiveUsers()).filter((u) => inviteUserIds.includes(u.id))
          : [];
      const validBots =
        inviteBotIds.length > 0 && this.assistant
          ? (await this.assistant.listAccessibleBots(principal.userId)).filter((b) =>
              inviteBotIds.includes(b.id),
            )
          : [];
      const now = this.clock.now();
      const { createdRoom, notifyUserIds } = await withPublicIdRetry((publicId) =>
        this.tx.inWriteTx(async () => {
          const room = ChatRoom.createGroup({
            id: crypto.randomUUID(),
            publicId,
            name,
            description,
            roomType,
            createdByUserId: principal.userId,
            now,
          });
          await this.roomRepo.saveRoom(room);
          const members: ChatRoomMember[] = [
            ChatRoomMember.createUser({
              id: crypto.randomUUID(),
              roomId: room.id,
              userId: principal.userId,
              role: "owner",
              now,
            }),
          ];
          const notify = new Set<string>([principal.userId]);
          for (const u of validUsers) {
            if (u.id === principal.userId) continue;
            members.push(
              ChatRoomMember.createUser({
                id: crypto.randomUUID(),
                roomId: room.id,
                userId: u.id,
                role: "member",
                now,
              }),
            );
            notify.add(u.id);
          }
          for (const b of validBots) {
            members.push(
              ChatRoomMember.createBot({
                id: crypto.randomUUID(),
                roomId: room.id,
                botId: b.id,
                now,
              }),
            );
          }
          await this.roomRepo.saveMembers(members);
          return { createdRoom: room, notifyUserIds: Array.from(notify) };
        }),
      );
      this.broker.publishToUsers(notifyUserIds, { type: "room.updated", roomId: createdRoom.id });
      return `채널 '#${createdRoom.name}' 생성 완료 (멤버 ${notifyUserIds.length}명 · 에이전트 ${validBots.length}개)`;
    }

    if (approval.toolName === "channel_invite_members") {
      const targetRoomId = String(args.roomId ?? approval.roomId).trim();
      const reqUserIds = Array.isArray(args.userIds)
        ? [...new Set(args.userIds.map((x) => String(x)).filter(Boolean))]
        : [];
      const reqBotIds = Array.isArray(args.botIds)
        ? [...new Set(args.botIds.map((x) => String(x)).filter(Boolean))]
        : [];
      const validUsers =
        reqUserIds.length > 0 && this.identity
          ? (await this.identity.listActiveUsers()).filter((u) => reqUserIds.includes(u.id))
          : [];
      const validBots =
        reqBotIds.length > 0 && this.assistant
          ? (await this.assistant.listAccessibleBots(principal.userId)).filter((b) =>
              reqBotIds.includes(b.id),
            )
          : [];
      const now = this.clock.now();
      const { resolvedRoomId, addedCount, notifyUserIds } = await this.tx.inWriteTx(async () => {
        const room = await this.roomRepo.findById(targetRoomId);
        const actorMember = room
          ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
          : null;
        if (!room || !actorMember || room.kind !== "group") {
          throw new Error("초대할 그룹 채널을 찾을 수 없거나 권한이 없습니다.");
        }
        const existing = await this.roomRepo.listActiveMembers(room.id);
        const existingUsers = new Set(existing.map((m) => m.userId).filter(Boolean));
        const existingBots = new Set(existing.map((m) => m.botId).filter(Boolean));
        const toInsert: ChatRoomMember[] = [];
        for (const u of validUsers) {
          if (existingUsers.has(u.id)) continue;
          toInsert.push(
            ChatRoomMember.createUser({
              id: crypto.randomUUID(),
              roomId: room.id,
              userId: u.id,
              role: "member",
              now,
            }),
          );
        }
        for (const b of validBots) {
          if (existingBots.has(b.id)) continue;
          toInsert.push(
            ChatRoomMember.createBot({
              id: crypto.randomUUID(),
              roomId: room.id,
              botId: b.id,
              now,
            }),
          );
        }
        if (toInsert.length > 0) {
          await this.roomRepo.saveMembers(toInsert);
        }
        const userIds = await this.roomRepo.listActiveUserIdsInRoom(room.id);
        return { resolvedRoomId: room.id, addedCount: toInsert.length, notifyUserIds: userIds };
      });
      this.broker.publishToUsers(notifyUserIds, { type: "room.updated", roomId: resolvedRoomId });
      return `채널에 ${addedCount}명의 멤버/에이전트 초대 완료`;
    }

    if (approval.toolName === "channel_update_info") {
      const targetRoomId = String(args.roomId ?? approval.roomId).trim();
      const now = this.clock.now();
      const { resolvedRoomId, updatedName, notifyUserIds } = await this.tx.inWriteTx(async () => {
        const room = await this.roomRepo.findById(targetRoomId);
        const actorMember = room
          ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
          : null;
        if (!room || !actorMember || room.kind !== "group") {
          throw new Error("대상 그룹 채널을 찾을 수 없습니다.");
        }
        const canEdit =
          actorMember.role === "owner" || principal.role === "owner" || principal.role === "admin";
        if (!canEdit) {
          throw new Error("채널 정보 변경은 방 소유자 또는 관리자만 승인할 수 있습니다.");
        }
        room.updateInfo({
          name: typeof args.name === "string" ? args.name : undefined,
          description: typeof args.description === "string" ? args.description : undefined,
          now,
        });
        await this.roomRepo.saveRoom(room);
        const userIds = await this.roomRepo.listActiveUserIdsInRoom(room.id);
        return { resolvedRoomId: room.id, updatedName: room.name, notifyUserIds: userIds };
      });
      this.broker.publishToUsers(notifyUserIds, { type: "room.updated", roomId: resolvedRoomId });
      return `채널 정보 변경 완료 (#${updatedName})`;
    }

    if (this.assistant?.executeApprovedCoreTool) {
      const delegated = await this.assistant.executeApprovedCoreTool(
        {
          userId: principal.userId,
          email: principal.email,
          displayName: principal.displayName,
          role: principal.role,
          permissions: principal.permissions,
        },
        approval.toolName,
        args,
      );
      if (delegated !== null) {
        return delegated;
      }
    }

    throw new Error(`지원하지 않는 승인 도구입니다: ${approval.toolName}`);
  }
}

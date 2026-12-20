import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { FEED_FACADE_TOKEN, type FeedFacade } from "../../../feed";
import type { AuthPrincipal } from "../../../identity";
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
      });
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

    throw new Error(`지원하지 않는 승인 도구입니다: ${approval.toolName}`);
  }
}

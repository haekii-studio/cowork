import { Inject, Injectable } from "@nestjs/common";
import { desc, eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { chatApprovals } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { ChatApproval } from "../domain/approval/chat-approval";
import type { ChatApprovalRepository } from "../domain/approval/chat-approval.repository";

@Injectable()
export class DrizzleChatApprovalRepository implements ChatApprovalRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(approvalId: string): Promise<ChatApproval | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatApprovals)
      .where(eq(chatApprovals.id, approvalId))
      .limit(1);
    const row = rows[0];
    return row ? ChatApproval.reconstitute(row) : null;
  }

  async listByRoom(roomId: string, limit = 50): Promise<ChatApproval[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatApprovals)
      .where(eq(chatApprovals.roomId, roomId))
      .orderBy(desc(chatApprovals.createdAt))
      .limit(limit);
    return rows.map((row) => ChatApproval.reconstitute(row));
  }

  async save(approval: ChatApproval): Promise<void> {
    await this.tx
      .current()
      .insert(chatApprovals)
      .values({
        id: approval.id,
        roomId: approval.roomId,
        messageId: approval.messageId,
        botId: approval.botId,
        requestedByUserId: approval.requestedByUserId,
        decidedByUserId: approval.decidedByUserId,
        toolName: approval.toolName,
        title: approval.title,
        summary: approval.summary,
        toolArgs: structuredClone(approval.toolArgs as Record<string, unknown>),
        status: approval.status,
        resultSummary: approval.resultSummary,
        decidedAt: approval.decidedAt,
        createdAt: approval.createdAt,
      })
      .onConflictDoUpdate({
        target: chatApprovals.id,
        set: {
          messageId: approval.messageId,
          decidedByUserId: approval.decidedByUserId,
          status: approval.status,
          resultSummary: approval.resultSummary,
          decidedAt: approval.decidedAt,
        },
      });
  }
}

import type { ChatApproval } from "./chat-approval";

export interface ChatApprovalRepository {
  findById(approvalId: string): Promise<ChatApproval | null>;
  listByRoom(roomId: string, limit?: number): Promise<ChatApproval[]>;
  save(approval: ChatApproval): Promise<void>;
}

export const CHAT_APPROVAL_REPOSITORY = Symbol("CHAT_APPROVAL_REPOSITORY");

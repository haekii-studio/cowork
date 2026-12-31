import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { kbProposals } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { KbProposal } from "../domain/proposal/kb-proposal";
import type { KbProposalRepository } from "../domain/proposal/kb-proposal.repository";

@Injectable()
export class DrizzleKbProposalRepository implements KbProposalRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<KbProposal | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(kbProposals)
      .where(eq(kbProposals.id, id))
      .limit(1);
    return rows[0] ? KbProposal.reconstitute(rows[0]) : null;
  }

  async save(proposal: KbProposal): Promise<void> {
    await this.tx
      .current()
      .insert(kbProposals)
      .values({
        id: proposal.id,
        entityKey: proposal.entityKey,
        domainGroup: proposal.domainGroup,
        kind: proposal.kind,
        status: proposal.status,
        beforeSnapshot: proposal.beforeSnapshot
          ? structuredClone(proposal.beforeSnapshot as Record<string, unknown>)
          : null,
        afterPatch: structuredClone(proposal.afterPatch as Record<string, unknown>),
        reason: proposal.reason,
        sourceChannel: proposal.sourceChannel,
        proposedBy: proposal.proposedBy,
        reviewedBy: proposal.reviewedBy,
        reviewNote: proposal.reviewNote,
        reviewedAt: proposal.reviewedAt,
        createdAt: proposal.createdAt,
        updatedAt: proposal.updatedAt,
      })
      .onConflictDoUpdate({
        target: kbProposals.id,
        set: {
          status: proposal.status,
          reviewedBy: proposal.reviewedBy,
          reviewNote: proposal.reviewNote,
          reviewedAt: proposal.reviewedAt,
          updatedAt: proposal.updatedAt,
        },
      });
  }
}

import type { KbProposal } from "./kb-proposal";

export interface KbProposalRepository {
  findById(id: string): Promise<KbProposal | null>;
  save(proposal: KbProposal): Promise<void>;
}

export const KB_PROPOSAL_REPOSITORY_TOKEN = Symbol("KB_PROPOSAL_REPOSITORY");

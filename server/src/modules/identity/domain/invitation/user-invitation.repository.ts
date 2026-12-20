import type { UserInvitation } from "./user-invitation";

export interface UserInvitationRepository {
  findById(id: string): Promise<UserInvitation | null>;
  findByTokenHash(tokenHash: string): Promise<UserInvitation | null>;
  findPendingByEmail(email: string): Promise<UserInvitation | null>;
  listAll(): Promise<UserInvitation[]>;
  save(invitation: UserInvitation): Promise<void>;
}

export const USER_INVITATION_REPOSITORY_TOKEN = Symbol("USER_INVITATION_REPOSITORY");

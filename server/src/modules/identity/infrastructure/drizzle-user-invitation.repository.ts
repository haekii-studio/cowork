import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { userInvitations } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { UserInvitation } from "../domain/invitation/user-invitation";
import type { UserInvitationRepository } from "../domain/invitation/user-invitation.repository";

@Injectable()
export class DrizzleUserInvitationRepository implements UserInvitationRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<UserInvitation | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(userInvitations)
      .where(eq(userInvitations.id, id))
      .limit(1);
    const row = rows[0];
    return row ? UserInvitation.reconstitute(row) : null;
  }

  async findByTokenHash(tokenHash: string): Promise<UserInvitation | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(userInvitations)
      .where(eq(userInvitations.tokenHash, tokenHash))
      .limit(1);
    const row = rows[0];
    return row ? UserInvitation.reconstitute(row) : null;
  }

  async findPendingByEmail(email: string): Promise<UserInvitation | null> {
    const normalized = email.trim().toLowerCase();
    const rows = await this.tx
      .current()
      .select()
      .from(userInvitations)
      .where(
        and(
          sql`lower(${userInvitations.email}) = ${normalized}`,
          isNull(userInvitations.acceptedAt),
          isNull(userInvitations.revokedAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? UserInvitation.reconstitute(row) : null;
  }

  async listAll(): Promise<UserInvitation[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(userInvitations)
      .orderBy(desc(userInvitations.createdAt))
      .limit(200);
    return rows.map((row) => UserInvitation.reconstitute(row));
  }

  async save(invitation: UserInvitation): Promise<void> {
    await this.tx
      .current()
      .insert(userInvitations)
      .values({
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        roleIds: [...invitation.roleIds],
        teamId: invitation.teamId,
        invitedBy: invitation.invitedBy,
        tokenHash: invitation.tokenHash,
        expiresAt: invitation.expiresAt,
        acceptedAt: invitation.acceptedAt,
        revokedAt: invitation.revokedAt,
        createdAt: invitation.createdAt,
      })
      .onConflictDoUpdate({
        target: userInvitations.id,
        set: {
          acceptedAt: invitation.acceptedAt,
          revokedAt: invitation.revokedAt,
        },
      });
  }
}

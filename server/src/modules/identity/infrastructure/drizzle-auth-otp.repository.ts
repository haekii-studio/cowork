import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { authOtps } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { AuthOtp, type AuthOtpPurpose } from "../domain/otp/auth-otp";
import type { AuthOtpRepository } from "../domain/otp/auth-otp.repository";

@Injectable()
export class DrizzleAuthOtpRepository implements AuthOtpRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findLatestActive(email: string, purpose: AuthOtpPurpose): Promise<AuthOtp | null> {
    const normalized = email.trim().toLowerCase();
    const rows = await this.tx
      .current()
      .select()
      .from(authOtps)
      .where(
        and(
          sql`lower(${authOtps.email}) = ${normalized}`,
          eq(authOtps.purpose, purpose),
          isNull(authOtps.usedAt),
        ),
      )
      .orderBy(desc(authOtps.createdAt))
      .limit(1);
    const row = rows[0];
    return row ? AuthOtp.reconstitute(row) : null;
  }

  async save(otp: AuthOtp): Promise<void> {
    await this.tx
      .current()
      .insert(authOtps)
      .values({
        id: otp.id,
        email: otp.email,
        codeHash: otp.codeHash,
        purpose: otp.purpose,
        attempts: otp.attempts,
        expiresAt: otp.expiresAt,
        usedAt: otp.usedAt,
        createdAt: otp.createdAt,
      })
      .onConflictDoUpdate({
        target: authOtps.id,
        set: {
          attempts: otp.attempts,
          usedAt: otp.usedAt,
        },
      });
  }
}

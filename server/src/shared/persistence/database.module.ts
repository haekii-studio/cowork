import { Global, Inject, Module, type OnModuleDestroy } from "@nestjs/common";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "../config/env";
import { CLOCK_TOKEN, SystemClock } from "../domain/clock";
import { MAIL_SENDER_TOKEN } from "../mail/mail-sender.port";
import { SmtpMailSender } from "../mail/smtp-mail.sender";
import { DRIZZLE_DB_TOKEN, PG_POOL_TOKEN, TX_MANAGER_TOKEN } from "./database.tokens";
import { schema } from "./schema";
import { DrizzleTxManager } from "./tx-manager";

@Global()
@Module({
  providers: [
    {
      provide: CLOCK_TOKEN,
      useClass: SystemClock,
    },
    {
      provide: PG_POOL_TOKEN,
      useFactory: () => {
        const env = getEnv();
        return new Pool({
          connectionString: env.DATABASE_URL,
          max: 20,
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 5_000,
        });
      },
    },
    {
      provide: DRIZZLE_DB_TOKEN,
      inject: [PG_POOL_TOKEN],
      useFactory: (pool: Pool) => drizzle(pool, { schema }),
    },
    {
      provide: TX_MANAGER_TOKEN,
      useClass: DrizzleTxManager,
    },
    {
      provide: MAIL_SENDER_TOKEN,
      useClass: SmtpMailSender,
    },
  ],
  exports: [CLOCK_TOKEN, PG_POOL_TOKEN, DRIZZLE_DB_TOKEN, TX_MANAGER_TOKEN, MAIL_SENDER_TOKEN],
})
export class DatabaseModule implements OnModuleDestroy {
  constructor(@Inject(PG_POOL_TOKEN) private readonly pool: Pool) {}

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}

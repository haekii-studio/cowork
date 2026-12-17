import { AsyncLocalStorage } from "node:async_hooks";
import { Inject, Injectable } from "@nestjs/common";
import { DRIZZLE_DB_TOKEN, type DbExecutor, type DrizzleDb, type DrizzleTx } from "./database.tokens";
import { rethrowPgIntegrityError } from "./pg-error";

export interface TxManager {
  inWriteTx<T>(fn: () => Promise<T>): Promise<T>;
  inReadTx<T>(fn: () => Promise<T>): Promise<T>;
  current(): DbExecutor;
}

/**
 * application Service가 쓰기·읽기 트랜잭션 경계를 명시적으로 선언할 수 있게 해주는 매니저입니다.
 */
@Injectable()
export class DrizzleTxManager implements TxManager {
  private readonly storage = new AsyncLocalStorage<DrizzleTx>();

  constructor(@Inject(DRIZZLE_DB_TOKEN) private readonly db: DrizzleDb) {}

  current(): DbExecutor {
    return this.storage.getStore() ?? this.db;
  }

  async inWriteTx<T>(fn: () => Promise<T>): Promise<T> {
    const existing = this.storage.getStore();
    if (existing) {
      return fn();
    }
    try {
      return await this.db.transaction(async (tx) => this.storage.run(tx, fn));
    } catch (err) {
      rethrowPgIntegrityError(err);
    }
  }

  async inReadTx<T>(fn: () => Promise<T>): Promise<T> {
    const existing = this.storage.getStore();
    if (existing) {
      return fn();
    }
    return this.db.transaction(async (tx) => this.storage.run(tx, fn), {
      accessMode: "read only",
    });
  }
}

import { AsyncLocalStorage } from "node:async_hooks";
import { Inject, Injectable } from "@nestjs/common";
import { DRIZZLE_DB_TOKEN, type DbExecutor, type DrizzleDb, type DrizzleTx } from "./database.tokens";
import { rethrowPgIntegrityError } from "./pg-error";

export interface TxManager {
  inWriteTx<T>(fn: () => Promise<T>): Promise<T>;
  inReadTx<T>(fn: () => Promise<T>): Promise<T>;
  current(): DbExecutor;
}

interface TxContext {
  tx: DrizzleTx;
  readOnly: boolean;
}

/**
 * application Service가 쓰기·읽기 트랜잭션 경계를 명시적으로 선언할 수 있게 해주는 매니저입니다.
 * 외부 I/O(LLM·HTTP·Git·파일 저장)는 반드시 이 트랜잭션 블록 바깥에서 수행합니다.
 */
@Injectable()
export class DrizzleTxManager implements TxManager {
  private readonly storage = new AsyncLocalStorage<TxContext>();

  constructor(@Inject(DRIZZLE_DB_TOKEN) private readonly db: DrizzleDb) {}

  current(): DbExecutor {
    return this.storage.getStore()?.tx ?? this.db;
  }

  async inWriteTx<T>(fn: () => Promise<T>): Promise<T> {
    const existing = this.storage.getStore();
    if (existing) {
      // 읽기 전용 트랜잭션 안에서 쓰기가 중첩 호출되면 PostgreSQL 오류 전에 즉시 차단한다.
      if (existing.readOnly) {
        throw new Error(
          "읽기 전용 트랜잭션(inReadTx) 내부에서 쓰기 트랜잭션(inWriteTx)을 호출할 수 없습니다.",
        );
      }
      return fn();
    }
    try {
      return await this.db.transaction(async (tx) =>
        this.storage.run({ tx, readOnly: false }, fn),
      );
    } catch (err) {
      rethrowPgIntegrityError(err);
    }
  }

  async inReadTx<T>(fn: () => Promise<T>): Promise<T> {
    const existing = this.storage.getStore();
    if (existing) {
      return fn();
    }
    return this.db.transaction(
      async (tx) => this.storage.run({ tx, readOnly: true }, fn),
      { accessMode: "read only" },
    );
  }
}

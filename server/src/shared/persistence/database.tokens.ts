import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { DenSchema } from "./schema";

export type DrizzleDb = NodePgDatabase<DenSchema>;
export type DrizzleTx = Parameters<Parameters<DrizzleDb["transaction"]>[0]>[0];
export type DbExecutor = DrizzleDb | DrizzleTx;

export const PG_POOL_TOKEN = Symbol("PG_POOL");
export const DRIZZLE_DB_TOKEN = Symbol("DRIZZLE_DB");
export const TX_MANAGER_TOKEN = Symbol("TX_MANAGER");

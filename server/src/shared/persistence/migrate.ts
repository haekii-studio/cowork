import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { getEnv } from "../config/env";

function resolveMigrationsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "drizzle"),
    path.resolve(__dirname, "../../../drizzle"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  throw new Error(`마이그레이션 디렉터리(drizzle/)를 찾을 수 없습니다: ${candidates.join(", ")}`);
}

export async function runMigrations(databaseUrl?: string): Promise<string[]> {
  const url = databaseUrl ?? getEnv().DATABASE_URL;
  const pool = new Pool({ connectionString: url });
  const migrationsDir = resolveMigrationsDir();
  const applied: string[] = [];

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS _den_migrations (
        filename text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort((a, b) => a.localeCompare(b));

    for (const filename of files) {
      const fullPath = path.join(migrationsDir, filename);
      const sqlText = fs.readFileSync(fullPath, "utf8").replace(/\r\n/g, "\n");
      const checksum = crypto.createHash("sha256").update(sqlText).digest("hex");

      const existing = await pool.query<{ checksum: string }>(
        "SELECT checksum FROM _den_migrations WHERE filename = $1",
        [filename],
      );

      const row = existing.rows[0];
      if (row) {
        if (row.checksum !== checksum) {
          throw new Error(
            `이미 적용된 마이그레이션 파일이 수정되었습니다: ${filename}. 새 버전 SQL 파일을 추가하세요.`,
          );
        }
        continue;
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(sqlText);
        await client.query(
          "INSERT INTO _den_migrations (filename, checksum) VALUES ($1, $2)",
          [filename, checksum],
        );
        await client.query("COMMIT");
        applied.push(filename);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end();
  }

  return applied;
}

if (require.main === module) {
  runMigrations()
    .then((applied) => {
      if (applied.length === 0) {
        console.log("[cowork:migrate] 적용할 새 마이그레이션이 없습니다.");
      } else {
        console.log(`[cowork:migrate] 적용 완료: ${applied.join(", ")}`);
      }
    })
    .catch((err: unknown) => {
      console.error("[cowork:migrate] 마이그레이션 실패:", err);
      process.exit(1);
    });
}

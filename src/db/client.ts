import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { env } from "../env";

const dbPath = env.DATABASE_PATH;
mkdirSync(dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.run("PRAGMA journal_mode = WAL");
db.run(`
  CREATE TABLE IF NOT EXISTS generations (
    id TEXT PRIMARY KEY,
    prompt_id TEXT,
    workflow TEXT NOT NULL,
    prompt TEXT NOT NULL,
    negative_prompt TEXT NOT NULL DEFAULT '',
    params TEXT NOT NULL,
    status TEXT NOT NULL,
    progress_value REAL NOT NULL DEFAULT 0,
    progress_max REAL NOT NULL DEFAULT 0,
    progress_node TEXT,
    seed INTEGER NOT NULL,
    images TEXT NOT NULL DEFAULT '[]',
    error TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT,
    updated_at TEXT NOT NULL
  )
`);
db.run("CREATE INDEX IF NOT EXISTS idx_generations_created_at ON generations (created_at DESC)");

const startupTime = new Date().toISOString();
db.query(
  `UPDATE generations
   SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
   WHERE status IN ('queued', 'running')`,
).run("Server restarted before generation finished", startupTime, startupTime);

export function closeDb(): void {
  db.close();
}

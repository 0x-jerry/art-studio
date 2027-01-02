import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { sanitizeTranscript } from "../chat/transcript";
import { env } from "../env";
import { closestSketchAspectRatio } from "../sketch/projects";

const dbPath = env.DATABASE_PATH;
mkdirSync(dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.run("PRAGMA journal_mode = WAL");
db.run("PRAGMA foreign_keys = ON");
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
db.run(`
  CREATE TABLE IF NOT EXISTS sketch_projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    workflow TEXT NOT NULL CHECK (workflow IN ('dreamlite2', 'dreamlite2-mobile')),
    aspect_ratio TEXT NOT NULL DEFAULT '1:1',
    width INTEGER NOT NULL DEFAULT 1024,
    height INTEGER NOT NULL DEFAULT 1024,
    seed INTEGER,
    strokes TEXT NOT NULL DEFAULT '[]',
    revision INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )
`);
function ensureSketchProjectColumns(): void {
  const columns = db.query("PRAGMA table_info(sketch_projects)").all() as { name: string }[];
  const names = new Set(columns.map((column) => column.name));
  if (!names.has("width")) {
    db.run("ALTER TABLE sketch_projects ADD COLUMN width INTEGER NOT NULL DEFAULT 1024");
  }
  if (!names.has("height")) {
    db.run("ALTER TABLE sketch_projects ADD COLUMN height INTEGER NOT NULL DEFAULT 1024");
  }
  if (!names.has("seed")) {
    db.run("ALTER TABLE sketch_projects ADD COLUMN seed INTEGER");
  }
  if (!names.has("aspect_ratio")) {
    db.run("ALTER TABLE sketch_projects ADD COLUMN aspect_ratio TEXT NOT NULL DEFAULT '1:1'");
    const rows = db.query("SELECT id, width, height FROM sketch_projects").all() as {
      id: string;
      width: number;
      height: number;
    }[];
    const update = db.query("UPDATE sketch_projects SET aspect_ratio = ? WHERE id = ?");
    for (const row of rows) {
      update.run(closestSketchAspectRatio(row.width, row.height), row.id);
    }
  }
}
ensureSketchProjectColumns();
db.run(
  "CREATE INDEX IF NOT EXISTS idx_sketch_projects_updated_at ON sketch_projects (updated_at DESC)",
);
db.run(`
  CREATE TABLE IF NOT EXISTS sketch_generations (
    id TEXT PRIMARY KEY,
    prompt_id TEXT,
    project_id TEXT NOT NULL,
    project_revision INTEGER NOT NULL,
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
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES sketch_projects(id) ON DELETE CASCADE
  )
`);
db.run(
  "CREATE INDEX IF NOT EXISTS idx_sketch_generations_created_at ON sketch_generations (created_at DESC)",
);
db.run(
  "CREATE INDEX IF NOT EXISTS idx_sketch_generations_project_created ON sketch_generations (project_id, created_at DESC)",
);

function createChatTables(): void {
  db.run(`
    CREATE TABLE IF NOT EXISTS chat_conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      conversation_id TEXT NOT NULL,
      id TEXT NOT NULL,
      position INTEGER NOT NULL,
      role TEXT NOT NULL,
      parts TEXT NOT NULL,
      status TEXT,
      error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (conversation_id, id),
      FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE
    )
  `);
  db.run(
    "CREATE INDEX IF NOT EXISTS idx_chat_conversations_updated_at ON chat_conversations (updated_at DESC)",
  );
  db.run(
    "CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation_position ON chat_messages (conversation_id, position)",
  );
}

type LegacyConversationRow = {
  id: string;
  title: string;
  messages: string;
  meta: string;
  created_at: number;
  updated_at: number;
};

function parseLegacyJson(value: string, fallback: unknown): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function migrateChatTablesIfNeeded(): void {
  const columns = db.query("PRAGMA table_info(chat_conversations)").all() as { name: string }[];
  const needsMigration = columns.some((column) => column.name === "messages" || column.name === "meta");
  if (!needsMigration) {
    createChatTables();
    return;
  }

  db.run("BEGIN");
  try {
    db.run("ALTER TABLE chat_conversations RENAME TO chat_conversations_legacy");
    createChatTables();
    const legacyRows = db
      .query("SELECT * FROM chat_conversations_legacy")
      .all() as LegacyConversationRow[];
    const insertConversation = db.query(
      "INSERT INTO chat_conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
    );
    const insertMessage = db.query(
      `INSERT OR REPLACE INTO chat_messages
        (conversation_id, id, position, role, parts, status, error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of legacyRows) {
      const transcript = sanitizeTranscript({
        messages: parseLegacyJson(row.messages, []),
        meta: parseLegacyJson(row.meta, {}),
      });
      if (transcript.messages.length === 0) continue;
      insertConversation.run(row.id, row.title, row.created_at, row.updated_at);
      for (const [index, message] of transcript.messages.entries()) {
        const meta = transcript.meta[message.id];
        insertMessage.run(
          row.id,
          message.id,
          index,
          message.role,
          JSON.stringify(message.parts),
          meta?.status ?? null,
          meta?.error ?? null,
          row.created_at,
          row.updated_at,
        );
      }
    }
    db.run("DROP TABLE chat_conversations_legacy");
    db.run("COMMIT");
  } catch (error) {
    db.run("ROLLBACK");
    throw error;
  }
}

migrateChatTablesIfNeeded();
db.run("UPDATE chat_messages SET status = 'stopped' WHERE status = 'streaming'");

const startupTime = new Date().toISOString();
for (const table of ["generations", "sketch_generations"] as const) {
  db.query(
    `UPDATE ${table}
     SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
     WHERE status IN ('queued', 'running')`,
  ).run("Server restarted before generation finished", startupTime, startupTime);
}

export function closeDb(): void {
  db.close();
}

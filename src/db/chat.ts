import type { UIMessage } from "ai";
import type { ChatConversation } from "../chat/conversations";
import { sanitizeTranscript, type ChatMessageMeta } from "../chat/transcript";
import { db } from "./client";

const MAX_LISTED_CONVERSATIONS = 100;

type ConversationRow = {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
};

type MessageRow = {
  conversation_id: string;
  id: string;
  position: number;
  role: string;
  parts: string;
  status: string | null;
  error: string | null;
  created_at: number;
  updated_at: number;
};

function parseJson(value: string, fallback: unknown): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function withTransaction<T>(run: () => T): T {
  db.run("BEGIN");
  try {
    const result = run();
    db.run("COMMIT");
    return result;
  } catch (error) {
    db.run("ROLLBACK");
    throw error;
  }
}

function toConversation(row: ConversationRow): ChatConversation | null {
  const messageRows = db
    .query(
      "SELECT * FROM chat_messages WHERE conversation_id = ? ORDER BY position ASC, id ASC",
    )
    .all(row.id) as MessageRow[];
  const messages: UIMessage[] = [];
  const meta: Record<string, ChatMessageMeta> = {};
  for (const messageRow of messageRows) {
    const parts = parseJson(messageRow.parts, null);
    if (!Array.isArray(parts)) continue;
    messages.push({
      id: messageRow.id,
      role: messageRow.role,
      parts,
    } as UIMessage);
    if (messageRow.status) {
      meta[messageRow.id] = {
        status: messageRow.status as ChatMessageMeta["status"],
        ...(messageRow.error ? { error: messageRow.error } : {}),
      };
    }
  }
  const transcript = sanitizeTranscript({ messages, meta }, { preserveStreaming: true });
  if (transcript.messages.length === 0) return null;
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...transcript,
  };
}

export function listChatConversations(limit = MAX_LISTED_CONVERSATIONS): ChatConversation[] {
  const rows = db
    .query("SELECT * FROM chat_conversations ORDER BY updated_at DESC LIMIT ?")
    .all(limit) as ConversationRow[];
  const conversations: ChatConversation[] = [];
  for (const row of rows) {
    const conversation = toConversation(row);
    if (conversation) conversations.push(conversation);
  }
  return conversations;
}

export function getChatConversation(id: string): ChatConversation | undefined {
  const row = db.query("SELECT * FROM chat_conversations WHERE id = ?").get(id) as
    | ConversationRow
    | null;
  return row ? (toConversation(row) ?? undefined) : undefined;
}

export function saveChatConversation(conversation: ChatConversation): ChatConversation {
  withTransaction(() => {
    db.query(
      `INSERT INTO chat_conversations (id, title, created_at, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         created_at = MIN(chat_conversations.created_at, excluded.created_at),
         updated_at = MAX(chat_conversations.updated_at, excluded.updated_at)`,
    ).run(conversation.id, conversation.title, conversation.createdAt, conversation.updatedAt);

    const existingRows = db
      .query("SELECT id FROM chat_messages WHERE conversation_id = ?")
      .all(conversation.id) as { id: string }[];
    const existingIds = new Set(existingRows.map((row) => row.id));
    const keepIds = new Set<string>();
    const upsert = db.query(
      `INSERT INTO chat_messages
        (conversation_id, id, position, role, parts, status, error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(conversation_id, id) DO UPDATE SET
         position = excluded.position,
         role = excluded.role,
         parts = excluded.parts,
         status = excluded.status,
         error = excluded.error,
         updated_at = excluded.updated_at`,
    );
    for (const [index, message] of conversation.messages.entries()) {
      keepIds.add(message.id);
      const meta = conversation.meta[message.id];
      upsert.run(
        conversation.id,
        message.id,
        index,
        message.role,
        JSON.stringify(message.parts),
        meta?.status ?? null,
        meta?.error ?? null,
        conversation.createdAt,
        conversation.updatedAt,
      );
    }
    const remove = db.query("DELETE FROM chat_messages WHERE conversation_id = ? AND id = ?");
    for (const id of existingIds) {
      if (!keepIds.has(id)) remove.run(conversation.id, id);
    }
  });
  return getChatConversation(conversation.id)!;
}

export function deleteChatConversation(id: string): boolean {
  return withTransaction(() => {
    db.query("DELETE FROM chat_messages WHERE conversation_id = ?").run(id);
    const result = db.query("DELETE FROM chat_conversations WHERE id = ?").run(id);
    return result.changes > 0;
  });
}

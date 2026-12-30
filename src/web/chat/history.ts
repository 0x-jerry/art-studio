import type { UIMessage } from "ai";
import { messageFileParts, messageText } from "./messages";
import { loadTranscript, sanitizeTranscript, type ChatMessageMeta, type ChatTranscript } from "./transcript";

const STORAGE_KEY = "artstudio-chat-history-v1";
const LEGACY_KEY = "artstudio-chat-v1";
const MAX_CONVERSATIONS = 30;
const MAX_TITLE_LENGTH = 60;

export const NEW_CHAT_TITLE = "New chat";

export type ChatConversation = ChatTranscript & {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
};

export type ChatHistory = {
  conversations: ChatConversation[];
  activeId: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function createConversationId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Fall back to a time-based id when crypto is unavailable.
  }
  return `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createConversation(now = Date.now()): ChatConversation {
  return {
    id: createConversationId(),
    title: NEW_CHAT_TITLE,
    createdAt: now,
    updatedAt: now,
    messages: [],
    meta: {},
  };
}

export function deriveConversationTitle(messages: UIMessage[]): string {
  const firstUser = messages.find((message) => message.role === "user");
  if (!firstUser) return NEW_CHAT_TITLE;
  const text = messageText(firstUser).replace(/\s+/g, " ").trim();
  if (text) {
    return text.length > MAX_TITLE_LENGTH ? `${text.slice(0, MAX_TITLE_LENGTH - 1)}…` : text;
  }
  const filename = messageFileParts(firstUser)[0]?.filename;
  if (filename) return filename.slice(0, MAX_TITLE_LENGTH);
  return "Image request";
}

function sanitizeConversation(raw: unknown): ChatConversation | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || raw.id.length === 0 || raw.id.length > 100) return null;
  const transcript = sanitizeTranscript(raw);
  if (transcript.messages.length === 0) return null;
  const title =
    typeof raw.title === "string" && raw.title.trim()
      ? raw.title.trim().slice(0, MAX_TITLE_LENGTH)
      : deriveConversationTitle(transcript.messages);
  const createdAt =
    typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();
  const updatedAt =
    typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
      ? raw.updatedAt
      : createdAt;
  return {
    id: raw.id,
    title,
    createdAt,
    updatedAt,
    ...transcript,
  };
}

function sortConversations(conversations: ChatConversation[]): ChatConversation[] {
  return [...conversations].sort((left, right) => right.updatedAt - left.updatedAt);
}

export function loadHistory(): ChatHistory {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return { conversations: [], activeId: null };
    const raw = storage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && Array.isArray(parsed.conversations)) {
        const seen = new Set<string>();
        const conversations: ChatConversation[] = [];
        for (const item of parsed.conversations) {
          const conversation = sanitizeConversation(item);
          if (!conversation || seen.has(conversation.id)) continue;
          seen.add(conversation.id);
          conversations.push(conversation);
        }
        if (conversations.length > 0) {
          const sorted = sortConversations(conversations).slice(0, MAX_CONVERSATIONS);
          const activeId =
            typeof parsed.activeId === "string" && sorted.some((item) => item.id === parsed.activeId)
              ? parsed.activeId
              : sorted[0].id;
          return { conversations: sorted, activeId };
        }
      }
    }
  } catch {
    // Fall through to legacy migration.
  }

  const legacy = loadTranscript();
  if (legacy.messages.length === 0) return { conversations: [], activeId: null };
  const now = Date.now();
  const conversation: ChatConversation = {
    id: createConversationId(),
    title: deriveConversationTitle(legacy.messages),
    createdAt: now,
    updatedAt: now,
    ...legacy,
  };
  return { conversations: [conversation], activeId: conversation.id };
}

export function normalizeChatMeta(
  meta: Record<string, ChatMessageMeta>,
): Record<string, ChatMessageMeta> {
  const normalized: Record<string, ChatMessageMeta> = {};
  for (const [id, entry] of Object.entries(meta)) {
    normalized[id] = {
      status: entry.status === "streaming" ? "stopped" : entry.status,
      ...(entry.error ? { error: entry.error } : {}),
    };
  }
  return normalized;
}

export function saveHistory(conversations: ChatConversation[], activeId: string | null): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    const stored = sortConversations(
      conversations.filter((conversation) => conversation.messages.length > 0),
    )
      .slice(0, MAX_CONVERSATIONS)
      .map((conversation) => ({
        id: conversation.id,
        title: conversation.title,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        messages: conversation.messages,
        meta: normalizeChatMeta(conversation.meta),
      }));
    const nextActiveId = stored.some((conversation) => conversation.id === activeId)
      ? activeId
      : (stored[0]?.id ?? null);
    storage.setItem(STORAGE_KEY, JSON.stringify({ conversations: stored, activeId: nextActiveId }));
    storage.removeItem(LEGACY_KEY);
  } catch {
    // Storage can be unavailable or full; the in-memory history still works.
  }
}

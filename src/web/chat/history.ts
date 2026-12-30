import {
  deriveConversationTitle,
  isValidConversationId,
  MAX_CONVERSATION_TITLE,
  NEW_CHAT_TITLE,
  type ChatConversation,
} from "../../chat/conversations";
import { sanitizeTranscript, type ChatMessageMeta } from "../../chat/transcript";
import { loadTranscript } from "./transcript";

export { deriveConversationTitle, NEW_CHAT_TITLE, type ChatConversation };

const LEGACY_HISTORY_KEY = "artstudio-chat-history-v1";
const LEGACY_TRANSCRIPT_KEY = "artstudio-chat-v1";
const MAX_LEGACY_CONVERSATIONS = 30;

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

function sanitizeLegacyConversation(raw: unknown): ChatConversation | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || !isValidConversationId(raw.id)) return null;
  const transcript = sanitizeTranscript(raw);
  if (transcript.messages.length === 0) return null;
  const title =
    typeof raw.title === "string" && raw.title.trim()
      ? raw.title.trim().slice(0, MAX_CONVERSATION_TITLE)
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

export function loadLegacyHistory(): ChatConversation[] {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return [];
    const raw = storage.getItem(LEGACY_HISTORY_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && Array.isArray(parsed.conversations)) {
        const seen = new Set<string>();
        const conversations: ChatConversation[] = [];
        for (const item of parsed.conversations) {
          const conversation = sanitizeLegacyConversation(item);
          if (!conversation || seen.has(conversation.id)) continue;
          seen.add(conversation.id);
          conversations.push(conversation);
        }
        if (conversations.length > 0) {
          return conversations
            .sort((left, right) => right.updatedAt - left.updatedAt)
            .slice(0, MAX_LEGACY_CONVERSATIONS);
        }
      }
    }
  } catch {
    // Fall through to the legacy single transcript.
  }

  const legacy = loadTranscript();
  if (legacy.messages.length === 0) return [];
  const now = Date.now();
  return [
    {
      id: createConversationId(),
      title: deriveConversationTitle(legacy.messages),
      createdAt: now,
      updatedAt: now,
      ...legacy,
    },
  ];
}

export function clearLegacyHistory(): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    storage.removeItem(LEGACY_HISTORY_KEY);
    storage.removeItem(LEGACY_TRANSCRIPT_KEY);
  } catch {
    // Ignore storage access failures.
  }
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

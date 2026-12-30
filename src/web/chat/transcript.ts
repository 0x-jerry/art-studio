import { attachmentIdFromUrl } from "../../chat/protocol";
import { sanitizeTranscript, type ChatTranscript } from "../../chat/transcript";

export type { ChatMessageMeta, ChatMessageStatus, ChatTranscript } from "../../chat/transcript";
export { sanitizeTranscript };

const STORAGE_KEY = "artstudio-chat-v1";
const MAX_MESSAGES = 50;

function emptyTranscript(): ChatTranscript {
  return { messages: [], meta: {} };
}

export function loadTranscript(): ChatTranscript {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return emptyTranscript();
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyTranscript();
    return sanitizeTranscript(JSON.parse(raw));
  } catch {
    return emptyTranscript();
  }
}

export function saveTranscript(transcript: ChatTranscript): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    const messages = transcript.messages.slice(-MAX_MESSAGES);
    const ids = new Set(messages.map((message) => message.id));
    const meta: Record<string, ChatTranscript["meta"][string]> = {};
    for (const [id, entry] of Object.entries(transcript.meta)) {
      if (!ids.has(id)) continue;
      meta[id] = {
        status: entry.status,
        ...(entry.error ? { error: entry.error } : {}),
      };
    }
    storage.setItem(STORAGE_KEY, JSON.stringify({ messages, meta }));
  } catch {
    // Storage can be unavailable or full; the in-memory transcript still works.
  }
}

export function attachmentIdFromUrlForDisplay(url: string): string | null {
  return attachmentIdFromUrl(url);
}

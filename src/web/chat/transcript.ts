import type { UIMessage } from "ai";
import { ALLOWED_CHAT_IMAGE_TYPES, isSafeAttachmentId, isSafeGenerationId } from "../../chat/protocol";
import { isSafeAttachmentUrl } from "./messages";

const STORAGE_KEY = "artstudio-chat-v1";
const MAX_MESSAGES = 50;

export type ChatMessageStatus = "streaming" | "complete" | "stopped" | "error";
export type ChatMessageMeta = { status: ChatMessageStatus; error?: string };
export type ChatTranscript = {
  messages: UIMessage[];
  meta: Record<string, ChatMessageMeta>;
};

function emptyTranscript(): ChatTranscript {
  return { messages: [], meta: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeToolOutput(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw) || typeof raw.ok !== "boolean") return null;
  if (raw.ok) {
    if (typeof raw.generation_id !== "string" || !isSafeGenerationId(raw.generation_id)) return null;
    return {
      ok: true,
      generation_id: raw.generation_id,
      ...(typeof raw.status === "string" ? { status: raw.status.slice(0, 40) } : {}),
      ...(typeof raw.workflow === "string" ? { workflow: raw.workflow.slice(0, 100) } : {}),
      ...(typeof raw.seed === "number" && Number.isFinite(raw.seed) ? { seed: raw.seed } : {}),
      ...(typeof raw.message === "string" ? { message: raw.message.slice(0, 500) } : {}),
    };
  }
  if (typeof raw.error !== "string" || raw.error.length === 0) return null;
  return { ok: false, error: raw.error.slice(0, 2000) };
}

function sanitizePart(raw: unknown, role: "user" | "assistant"): UIMessage["parts"][number] | null {
  if (!isRecord(raw) || typeof raw.type !== "string") return null;
  if (raw.type === "text") {
    if (typeof raw.text !== "string" || raw.text.length > 8000) return null;
    return { type: "text", text: raw.text };
  }
  if (raw.type === "file") {
    if (role !== "user") return null;
    if (typeof raw.mediaType !== "string" || !ALLOWED_CHAT_IMAGE_TYPES.has(raw.mediaType)) return null;
    if (typeof raw.url !== "string" || !isSafeAttachmentUrl(raw.url)) return null;
    const filename =
      typeof raw.filename === "string" && raw.filename.length > 0
        ? raw.filename.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 200)
        : undefined;
    return {
      type: "file",
      mediaType: raw.mediaType,
      url: raw.url,
      ...(filename ? { filename } : {}),
    };
  }
  if (raw.type === "step-start") {
    return role === "assistant" ? { type: "step-start" } : null;
  }
  if (raw.type === "tool-generate_image") {
    if (role !== "assistant") return null;
    if (typeof raw.toolCallId !== "string" || raw.toolCallId.length === 0) return null;
    if (raw.state === "output-error") {
      if (typeof raw.errorText !== "string") return null;
      return {
        type: "tool-generate_image",
        toolCallId: raw.toolCallId,
        state: "output-error",
        input: isRecord(raw.input) ? raw.input : {},
        errorText: raw.errorText.slice(0, 2000),
      } as UIMessage["parts"][number];
    }
    if (raw.state !== "input-available" && raw.state !== "output-available") return null;
    const input = isRecord(raw.input) ? raw.input : {};
    if (raw.state === "input-available") {
      return {
        type: "tool-generate_image",
        toolCallId: raw.toolCallId,
        state: "input-available",
        input,
      } as UIMessage["parts"][number];
    }
    const output = sanitizeToolOutput(raw.output);
    if (!output) return null;
    return {
      type: "tool-generate_image",
      toolCallId: raw.toolCallId,
      state: "output-available",
      input,
      output,
    } as UIMessage["parts"][number];
  }
  return null;
}

function sanitizeMessage(raw: unknown): UIMessage | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || raw.id.length === 0 || raw.id.length > 100) return null;
  if (raw.role !== "user" && raw.role !== "assistant") return null;
  if (!Array.isArray(raw.parts)) return null;
  const parts: UIMessage["parts"] = [];
  for (const part of raw.parts) {
    const sanitized = sanitizePart(part, raw.role);
    if (sanitized) parts.push(sanitized);
  }
  if (parts.length === 0) return null;
  return { id: raw.id, role: raw.role, parts };
}

function sanitizeMeta(raw: unknown, messages: UIMessage[]): Record<string, ChatMessageMeta> {
  const result: Record<string, ChatMessageMeta> = {};
  if (!isRecord(raw)) return result;
  const ids = new Set(messages.map((message) => message.id));
  for (const message of messages) {
    const entry = raw[message.id];
    if (!isRecord(entry)) continue;
    if (entry.status !== "streaming" && entry.status !== "complete" && entry.status !== "stopped" && entry.status !== "error") {
      continue;
    }
    const status = entry.status === "streaming" ? "stopped" : entry.status;
    result[message.id] = {
      status,
      ...(typeof entry.error === "string" && entry.error.length > 0
        ? { error: entry.error.slice(0, 2000) }
        : {}),
    };
  }
  for (const id of ids) {
    if (!result[id] && isRecord(raw[id]) && raw[id].status === "complete") {
      result[id] = { status: "complete" };
    }
  }
  return result;
}

export function sanitizeTranscript(raw: unknown): ChatTranscript {
  if (!isRecord(raw) || !Array.isArray(raw.messages)) return emptyTranscript();
  const messages: UIMessage[] = [];
  for (const item of raw.messages) {
    const message = sanitizeMessage(item);
    if (message) messages.push(message);
  }
  const capped = messages.slice(-MAX_MESSAGES);
  return { messages: capped, meta: sanitizeMeta(raw.meta, capped) };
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
    const meta: Record<string, ChatMessageMeta> = {};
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
  if (!isSafeAttachmentUrl(url)) return null;
  return isSafeAttachmentId(url.slice("/api/chat/images/".length))
    ? url.slice("/api/chat/images/".length)
    : null;
}

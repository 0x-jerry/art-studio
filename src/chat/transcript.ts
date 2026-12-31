import type { UIMessage } from "ai";
import { sanitizeMaskProviderMetadata } from "./maskAttachment";
import {
  ALLOWED_CHAT_IMAGE_TYPES,
  MAX_REASONING_CHARS,
  attachmentIdFromUrl,
  isSafeGenerationId,
} from "./protocol";

export const MAX_TRANSCRIPT_MESSAGES = 50;

export type ChatMessageStatus = "streaming" | "complete" | "stopped" | "error";
export type ChatMessageMeta = { status: ChatMessageStatus; error?: string };
export type ChatTranscript = {
  messages: UIMessage[];
  meta: Record<string, ChatMessageMeta>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isSafeAttachmentUrl(url: string): boolean {
  return attachmentIdFromUrl(url) !== null;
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
      ...(typeof raw.image_index === "number" && Number.isInteger(raw.image_index)
        ? { image_index: raw.image_index }
        : {}),
      ...(typeof raw.filename === "string" ? { filename: raw.filename.slice(0, 200) } : {}),
      ...(typeof raw.mime === "string" ? { mime: raw.mime.slice(0, 100) } : {}),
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
    const metadata = sanitizeMaskProviderMetadata(raw.providerMetadata);
    if (!metadata.valid) return null;
    if (metadata.providerMetadata && raw.mediaType !== "image/png") return null;
    const filename =
      typeof raw.filename === "string" && raw.filename.length > 0
        ? raw.filename.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 200)
        : undefined;
    return {
      type: "file",
      mediaType: raw.mediaType,
      url: raw.url,
      ...(filename ? { filename } : {}),
      ...(metadata.providerMetadata ? { providerMetadata: metadata.providerMetadata } : {}),
    };
  }
  if (raw.type === "step-start") {
    return role === "assistant" ? { type: "step-start" } : null;
  }
  if (raw.type === "reasoning") {
    if (role !== "assistant" || typeof raw.text !== "string") return null;
    const id =
      typeof raw.id === "string" && raw.id.length > 0 && raw.id.length <= 100 ? raw.id : undefined;
    return {
      type: "reasoning",
      ...(id ? { id } : {}),
      text: raw.text.slice(0, MAX_REASONING_CHARS),
    };
  }
  if (raw.type === "tool-generate_image" || raw.type === "tool-read_image") {
    const toolType = raw.type;
    if (role !== "assistant") return null;
    if (typeof raw.toolCallId !== "string" || raw.toolCallId.length === 0) return null;
    if (raw.state === "input-streaming") {
      return {
        type: toolType,
        toolCallId: raw.toolCallId,
        state: "input-streaming",
        input: isRecord(raw.input) ? raw.input : {},
      } as UIMessage["parts"][number];
    }
    if (raw.state === "output-error") {
      if (typeof raw.errorText !== "string") return null;
      return {
        type: toolType,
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
        type: toolType,
        toolCallId: raw.toolCallId,
        state: "input-available",
        input,
      } as UIMessage["parts"][number];
    }
    const output = sanitizeToolOutput(raw.output);
    if (!output) return null;
    return {
      type: toolType,
      toolCallId: raw.toolCallId,
      state: "output-available",
      input,
      output,
      ...(raw.preliminary === true ? { preliminary: true } : {}),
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

function sanitizeMeta(
  raw: unknown,
  messages: UIMessage[],
  preserveStreaming: boolean,
): Record<string, ChatMessageMeta> {
  const result: Record<string, ChatMessageMeta> = {};
  if (!isRecord(raw)) return result;
  for (const message of messages) {
    const entry = raw[message.id];
    if (!isRecord(entry)) continue;
    if (
      entry.status !== "streaming" &&
      entry.status !== "complete" &&
      entry.status !== "stopped" &&
      entry.status !== "error"
    ) {
      continue;
    }
    const status =
      entry.status === "streaming" && !preserveStreaming ? "stopped" : entry.status;
    result[message.id] = {
      status,
      ...(typeof entry.error === "string" && entry.error.length > 0
        ? { error: entry.error.slice(0, 2000) }
        : {}),
    };
  }
  return result;
}

export function sanitizeTranscript(
  raw: unknown,
  options: { preserveStreaming?: boolean } = {},
): ChatTranscript {
  if (!isRecord(raw) || !Array.isArray(raw.messages)) {
    return { messages: [], meta: {} };
  }
  const messages: UIMessage[] = [];
  for (const item of raw.messages) {
    const message = sanitizeMessage(item);
    if (message) messages.push(message);
  }
  const capped = messages.slice(-MAX_TRANSCRIPT_MESSAGES);
  return { messages: capped, meta: sanitizeMeta(raw.meta, capped, options.preserveStreaming ?? false) };
}

import type { UIMessage } from "ai";
import { sanitizeMaskProviderMetadata } from "./maskAttachment";

export const MAX_CHAT_MESSAGES = 40;
export const MAX_MESSAGE_CHARS = 8_000;
export const MAX_REQUEST_CHARS = 40_000;
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;
export const MAX_UNIQUE_ATTACHMENTS = 8;
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const MAX_TURN_ATTACHMENT_BYTES = 30 * 1024 * 1024;
export const MAX_COMPLETION_STEPS = 4;
export const MAX_GENERATIONS_PER_TURN = 4;
export const MAX_TOOL_BATCH_SIZE = 4;
export const MAX_REASONING_CHARS = 20_000;
export const REASONING_EFFORTS = ["none", "low", "medium", "high"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return typeof value === "string" && (REASONING_EFFORTS as readonly string[]).includes(value);
}

export const ALLOWED_CHAT_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/bmp",
]);

export type ChatAttachmentRef = {
  id: string;
  url: string;
  mime: string;
  size: number;
  name: string;
};

export class ChatValidationError extends Error {}

const ATTACHMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif|bmp)$/;
const GENERATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSafeAttachmentId(id: string): boolean {
  return ATTACHMENT_ID.test(id);
}

export function isSafeGenerationId(id: string): boolean {
  return GENERATION_ID.test(id);
}

export function attachmentUrl(id: string): string {
  return `/api/chat/images/${id}`;
}

export function attachmentIdFromUrl(url: string): string | null {
  const prefix = "/api/chat/images/";
  if (!url.startsWith(prefix)) return null;
  const id = url.slice(prefix.length);
  return isSafeAttachmentId(id) ? id : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
    throw new ChatValidationError(`${field} must be a non-empty string up to ${maxLength} characters`);
  }
  return value;
}

function sanitizeToolInput(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) return {};
  const result: Record<string, unknown> = {};
  const readText = (key: string, maxLength: number) => {
    const value = raw[key];
    if (value === undefined) return;
    if (typeof value !== "string" || value.length > maxLength) {
      throw new ChatValidationError(`tool input ${key} must be a string up to ${maxLength} characters`);
    }
    result[key] = value;
  };
  readText("prompt", 10_000);
  readText("workflow", 100);
  readText("negative_prompt", 4_000);
  readText("generation_id", 100);
  readText("mask_image_id", 200);
  const numericFields = [
    "width",
    "height",
    "steps",
    "seed",
    "batch_size",
    "cfg",
    "resolution",
    "denoise",
    "steppe_scale",
  ];
  for (const key of numericFields) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new ChatValidationError(`tool input ${key} must be a finite number`);
    }
    result[key] = value;
  }
  if (raw.image_index !== undefined) {
    if (
      typeof raw.image_index !== "number" ||
      !Number.isInteger(raw.image_index) ||
      raw.image_index < 0 ||
      raw.image_index > 100
    ) {
      throw new ChatValidationError("tool input image_index must be an integer from 0 to 100");
    }
    result.image_index = raw.image_index;
  }
  if (raw.input_image_ids !== undefined) {
    if (
      !Array.isArray(raw.input_image_ids) ||
      raw.input_image_ids.length > 4 ||
      !raw.input_image_ids.every((id) => typeof id === "string" && id.length <= 200)
    ) {
      throw new ChatValidationError("tool input input_image_ids must be an array of up to 4 ids");
    }
    result.input_image_ids = raw.input_image_ids;
  }
  return result;
}

function sanitizeToolOutput(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw) || typeof raw.ok !== "boolean") {
    throw new ChatValidationError("tool output must be an object with an ok boolean");
  }
  if (raw.ok) {
    if (typeof raw.generation_id !== "string" || !isSafeGenerationId(raw.generation_id)) {
      throw new ChatValidationError("successful tool output must include a valid generation_id");
    }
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
  if (typeof raw.error !== "string" || raw.error.length === 0) {
    throw new ChatValidationError("failed tool output must include an error");
  }
  return { ok: false, error: raw.error.slice(0, 2000) };
}

function sanitizePart(
  raw: unknown,
  role: "user" | "assistant",
  messageIndex: number,
  partIndex: number,
): { part: UIMessage["parts"][number]; textChars: number; fileId: string | null; isMask: boolean } {
  const field = `messages[${messageIndex}].parts[${partIndex}]`;
  if (!isRecord(raw) || typeof raw.type !== "string") {
    throw new ChatValidationError(`${field} must be an object with a type`);
  }

  if (raw.type === "text") {
    if (typeof raw.text !== "string" || raw.text.length > MAX_MESSAGE_CHARS) {
      throw new ChatValidationError(`${field}.text must be a string up to ${MAX_MESSAGE_CHARS} characters`);
    }
    return { part: { type: "text", text: raw.text }, textChars: raw.text.length, fileId: null, isMask: false };
  }

  if (raw.type === "file") {
    if (role !== "user") {
      throw new ChatValidationError(`${field}: file parts are only allowed on user messages`);
    }
    if (typeof raw.mediaType !== "string" || !ALLOWED_CHAT_IMAGE_TYPES.has(raw.mediaType)) {
      throw new ChatValidationError(`${field}.mediaType must be a supported image type`);
    }
    if (typeof raw.url !== "string") {
      throw new ChatValidationError(`${field}.url must be a string`);
    }
    const fileId = attachmentIdFromUrl(raw.url);
    if (!fileId) {
      throw new ChatValidationError(`${field}.url must reference a local chat image`);
    }
    const metadata = sanitizeMaskProviderMetadata(raw.providerMetadata);
    if (!metadata.valid) {
      throw new ChatValidationError(`${field}.providerMetadata is invalid`);
    }
    if (metadata.providerMetadata && raw.mediaType !== "image/png") {
      throw new ChatValidationError(`${field}: only PNG images can be marked as a mask`);
    }
    const filename =
      typeof raw.filename === "string" && raw.filename.length > 0
        ? raw.filename.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 200)
        : undefined;
    return {
      part: {
        type: "file",
        mediaType: raw.mediaType,
        url: raw.url,
        ...(filename ? { filename } : {}),
        ...(metadata.providerMetadata ? { providerMetadata: metadata.providerMetadata } : {}),
      },
      textChars: 0,
      fileId,
      isMask: Boolean(metadata.providerMetadata),
    };
  }

  if (raw.type === "step-start") {
    if (role !== "assistant") {
      throw new ChatValidationError(`${field}: step-start is only allowed on assistant messages`);
    }
    return { part: { type: "step-start" }, textChars: 0, fileId: null, isMask: false };
  }

  if (raw.type === "reasoning") {
    if (role !== "assistant") {
      throw new ChatValidationError(`${field}: reasoning is only allowed on assistant messages`);
    }
    if (typeof raw.text !== "string" || raw.text.length > MAX_REASONING_CHARS) {
      throw new ChatValidationError(
        `${field}.text must be a string up to ${MAX_REASONING_CHARS} characters`,
      );
    }
    const id =
      typeof raw.id === "string" && raw.id.length > 0 && raw.id.length <= 100 ? raw.id : undefined;
    return {
      part: { type: "reasoning", ...(id ? { id } : {}), text: raw.text },
      textChars: 0,
      fileId: null,
      isMask: false,
    };
  }

  if (raw.type === "tool-generate_image" || raw.type === "tool-read_image") {
    const toolType = raw.type;
    if (role !== "assistant") {
      throw new ChatValidationError(`${field}: tool parts are only allowed on assistant messages`);
    }
    const toolCallId = readString(raw.toolCallId, `${field}.toolCallId`, 200);
    if (
      raw.state !== "input-streaming" &&
      raw.state !== "input-available" &&
      raw.state !== "output-available" &&
      raw.state !== "output-error"
    ) {
      throw new ChatValidationError(`${field}.state is not a completed tool state`);
    }
    const input = sanitizeToolInput(raw.input);
    if (raw.state === "input-streaming") {
      return {
        part: {
          type: toolType,
          toolCallId,
          state: "input-streaming",
          input,
        } as UIMessage["parts"][number],
        textChars: 0,
        fileId: null,
        isMask: false,
      };
    }
    if (raw.state === "output-error") {
      const errorText = readString(raw.errorText, `${field}.errorText`, 2000);
      return {
        part: {
          type: toolType,
          toolCallId,
          state: "output-error",
          input,
          errorText,
        } as UIMessage["parts"][number],
        textChars: 0,
        fileId: null,
        isMask: false,
      };
    }
    if (raw.state === "input-available") {
      return {
        part: {
          type: toolType,
          toolCallId,
          state: "input-available",
          input,
        } as UIMessage["parts"][number],
        textChars: 0,
        fileId: null,
        isMask: false,
      };
    }
    return {
      part: {
        type: toolType,
        toolCallId,
        state: "output-available",
        input,
        output: sanitizeToolOutput(raw.output),
        ...(raw.preliminary === true ? { preliminary: true } : {}),
      } as UIMessage["parts"][number],
      textChars: 0,
      fileId: null,
      isMask: false,
    };
  }

  throw new ChatValidationError(`${field}.type is not supported`);
}

export function parseChatRequest(body: unknown): { messages: UIMessage[] } {
  if (!isRecord(body) || !Array.isArray(body.messages)) {
    throw new ChatValidationError("Request body must be an object with a messages array");
  }
  if (body.messages.length === 0 || body.messages.length > MAX_CHAT_MESSAGES) {
    throw new ChatValidationError(`messages must contain 1-${MAX_CHAT_MESSAGES} entries`);
  }

  const messages: UIMessage[] = [];
  const attachmentIds = new Set<string>();
  let totalChars = 0;

  for (let index = 0; index < body.messages.length; index++) {
    const raw = body.messages[index];
    if (!isRecord(raw)) {
      throw new ChatValidationError(`messages[${index}] must be an object`);
    }
    const id = readString(raw.id, `messages[${index}].id`, 100);
    if (raw.role !== "user" && raw.role !== "assistant") {
      throw new ChatValidationError(`messages[${index}].role must be user or assistant`);
    }
    if (!Array.isArray(raw.parts)) {
      throw new ChatValidationError(`messages[${index}].parts must be an array`);
    }
    if (raw.parts.length === 0) {
      throw new ChatValidationError(`messages[${index}].parts must not be empty`);
    }

    let messageChars = 0;
    let fileCount = 0;
    let maskCount = 0;
    const parts: UIMessage["parts"] = [];
    for (let partIndex = 0; partIndex < raw.parts.length; partIndex++) {
      const result = sanitizePart(raw.parts[partIndex], raw.role, index, partIndex);
      messageChars += result.textChars;
      if (result.fileId) {
        fileCount++;
        attachmentIds.add(result.fileId);
      }
      if (result.isMask) maskCount++;
      parts.push(result.part);
    }

    if (messageChars > MAX_MESSAGE_CHARS) {
      throw new ChatValidationError(`messages[${index}] exceeds ${MAX_MESSAGE_CHARS} characters`);
    }
    if (raw.role === "user") {
      if (maskCount > 1) {
        throw new ChatValidationError(`messages[${index}] may contain at most one mask attachment`);
      }
      if (fileCount > MAX_ATTACHMENTS_PER_MESSAGE) {
        throw new ChatValidationError(
          `messages[${index}] may contain at most ${MAX_ATTACHMENTS_PER_MESSAGE} attachments`,
        );
      }
      const text = parts
        .filter((part): part is { type: "text"; text: string } => part.type === "text")
        .map((part) => part.text)
        .join("");
      if (fileCount === 0 && text.trim().length === 0) {
        throw new ChatValidationError(`messages[${index}] must contain text or an attachment`);
      }
    }
    totalChars += messageChars;
    if (totalChars > MAX_REQUEST_CHARS) {
      throw new ChatValidationError(`Request exceeds ${MAX_REQUEST_CHARS} characters`);
    }
    messages.push({ id, role: raw.role, parts });
  }

  if (attachmentIds.size > MAX_UNIQUE_ATTACHMENTS) {
    throw new ChatValidationError(`Request may reference at most ${MAX_UNIQUE_ATTACHMENTS} attachments`);
  }
  if (messages[messages.length - 1].role !== "user") {
    throw new ChatValidationError("The last message must be a user message");
  }

  return { messages };
}

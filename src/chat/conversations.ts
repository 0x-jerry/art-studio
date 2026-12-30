import type { UIMessage } from "ai";
import { ChatValidationError } from "./protocol";
import { sanitizeTranscript, type ChatTranscript } from "./transcript";

export const MAX_CONVERSATION_TITLE = 60;
export const NEW_CHAT_TITLE = "New chat";

export type ChatConversation = ChatTranscript & {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  streaming?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function messageText(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => (part as { text: string }).text)
    .join("");
}

function firstAttachmentName(message: UIMessage): string | null {
  for (const part of message.parts) {
    if (part.type !== "file") continue;
    const filename = (part as { filename?: unknown }).filename;
    if (typeof filename === "string" && filename.trim()) return filename.trim();
  }
  return null;
}

export function deriveConversationTitle(messages: UIMessage[]): string {
  const firstUser = messages.find((message) => message.role === "user");
  if (!firstUser) return NEW_CHAT_TITLE;
  const text = messageText(firstUser).replace(/\s+/g, " ").trim();
  if (text) {
    return text.length > MAX_CONVERSATION_TITLE
      ? `${text.slice(0, MAX_CONVERSATION_TITLE - 1)}…`
      : text;
  }
  const filename = firstAttachmentName(firstUser);
  if (filename) return filename.slice(0, MAX_CONVERSATION_TITLE);
  return "Image request";
}

export function isValidConversationId(id: string): boolean {
  return /^[A-Za-z0-9._-]{1,100}$/.test(id);
}

export function parseConversationInput(id: string, body: unknown): ChatConversation {
  if (!isValidConversationId(id)) {
    throw new ChatValidationError("Invalid conversation id");
  }
  if (!isRecord(body)) {
    throw new ChatValidationError("Request body must be an object");
  }
  if (!Array.isArray(body.messages)) {
    throw new ChatValidationError("messages must be an array");
  }
  if (body.meta !== undefined && !isRecord(body.meta)) {
    throw new ChatValidationError("meta must be an object");
  }
  const transcript = sanitizeTranscript({ messages: body.messages, meta: body.meta });
  if (transcript.messages.length === 0) {
    throw new ChatValidationError("Conversation must contain at least one valid message");
  }
  const title =
    typeof body.title === "string" && body.title.trim()
      ? body.title.trim().slice(0, MAX_CONVERSATION_TITLE)
      : deriveConversationTitle(transcript.messages);
  const createdAt =
    typeof body.createdAt === "number" && Number.isFinite(body.createdAt) && body.createdAt >= 0
      ? body.createdAt
      : Date.now();
  const updatedAt =
    typeof body.updatedAt === "number" && Number.isFinite(body.updatedAt) && body.updatedAt >= 0
      ? body.updatedAt
      : createdAt;
  return {
    id,
    title,
    createdAt,
    updatedAt,
    ...transcript,
  };
}

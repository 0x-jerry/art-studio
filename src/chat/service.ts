import { convertToModelMessages, type UIMessage } from "ai";
import {
  getChatConversation,
  listChatConversations,
  saveChatConversation,
} from "../db";
import { ChatAttachmentError, resolveChatImage } from "./attachments";
import { getLlmConfig, llmConfigStatus } from "./config";
import { isValidConversationId, type ChatConversation } from "./conversations";
import { createGenerationLimiter, createImageTool, type ImageToolAttachment } from "./imageTool";
import { createReadImageTool } from "./readImageTool";
import {
  ChatValidationError,
  MAX_TURN_ATTACHMENT_BYTES,
  MAX_UNIQUE_ATTACHMENTS,
  attachmentIdFromUrl,
  parseChatRequest,
} from "./protocol";
import { createChatTurnManager } from "./turns";
import type { PreparedChatTurn } from "./agent";

export class ChatHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function chatConfig() {
  return llmConfigStatus();
}

function addAttachmentText(parts: UIMessage["parts"], ids: string[]) {
  if (ids.length === 0) return;
  parts.push({
    type: "text",
    text: ids.map((id) => `[Attached image id: ${id}]`).join("\n"),
  });
}

export async function prepareChatTurn(body: unknown): Promise<PreparedChatTurn> {
  const { messages } = parseChatRequest(body);
  const config = getLlmConfig();
  if (!config) {
    throw new ChatHttpError(503, "Chat is not configured. Open Model settings on the Chat page.");
  }

  const attachments = new Map<string, ImageToolAttachment>();
  let totalBytes = 0;
  const latestUserIndex = messages.length - 1;

  for (let messageIndex = messages.length - 1; messageIndex >= 0; messageIndex--) {
    const message = messages[messageIndex];
    if (message.role !== "user") continue;
    for (const part of message.parts) {
      if (part.type !== "file") continue;
      const id = attachmentIdFromUrl(part.url);
      if (!id || attachments.has(id)) continue;
      if (attachments.size >= MAX_UNIQUE_ATTACHMENTS) continue;
      try {
        const resolved = await resolveChatImage(id);
        if (totalBytes + resolved.size > MAX_TURN_ATTACHMENT_BYTES) {
          if (messageIndex === latestUserIndex) {
            throw new ChatHttpError(400, "Attachments exceed the 30 MB turn limit");
          }
          continue;
        }
        totalBytes += resolved.size;
        attachments.set(id, {
          dataUrl: resolved.dataUrl,
          mime: resolved.mime,
          size: resolved.size,
        });
      } catch (error) {
        if (error instanceof ChatHttpError) throw error;
        if (messageIndex === latestUserIndex) {
          if (error instanceof ChatAttachmentError && error.status === 413) {
            throw new ChatHttpError(413, error.message);
          }
          throw new ChatHttpError(400, "Attachment not found or unreadable");
        }
      }
    }
  }

  const modelMessagesInput: Array<Omit<UIMessage, "id">> = [];
  for (const message of messages) {
    const parts: UIMessage["parts"] = [];
    const includedIds: string[] = [];
    for (const part of message.parts) {
      if (part.type === "text") {
        parts.push(part);
      } else if (part.type === "file") {
        const id = attachmentIdFromUrl(part.url);
        const attachment = id ? attachments.get(id) : undefined;
        if (attachment) {
          parts.push({ ...part, url: attachment.dataUrl });
          includedIds.push(id!);
        }
      } else if (
        (part.type === "tool-generate_image" || part.type === "tool-read_image") &&
        (part.state === "output-available" || part.state === "output-error") &&
        (part as { preliminary?: boolean }).preliminary !== true
      ) {
        parts.push(part);
      }
    }
    if (message.role === "user") addAttachmentText(parts, includedIds);
    if (parts.length > 0) {
      modelMessagesInput.push({ role: message.role, parts });
    }
  }

  const tools = {
    generate_image: createImageTool({
      attachments,
      limiter: createGenerationLimiter(),
    }),
    read_image: createReadImageTool(),
  };
  const modelMessages = await convertToModelMessages(modelMessagesInput, {
    tools,
    ignoreIncompleteToolCalls: true,
  });

  return { config, messages, modelMessages, tools };
}

const turns = createChatTurnManager({
  getConversation: getChatConversation,
  saveConversation: saveChatConversation,
});

export function listChatConversationViews(): ChatConversation[] {
  return listChatConversations().map((conversation) => turns.overlay(conversation));
}

export function getChatConversationView(id: string): ChatConversation | undefined {
  const active = turns.getActiveView(id);
  if (active) return active;
  const stored = getChatConversation(id);
  return stored ? turns.overlay(stored) : undefined;
}

export function isChatTurnActive(id: string): boolean {
  return turns.isActive(id);
}

export function stopChatTurn(id: string): boolean {
  return turns.stop(id);
}

export function discardChatTurn(id: string): void {
  turns.discard(id);
}

export async function startChatTurn(body: unknown): Promise<ChatConversation> {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    typeof (body as { conversationId?: unknown }).conversationId !== "string" ||
    !isValidConversationId((body as { conversationId: string }).conversationId)
  ) {
    throw new ChatValidationError("conversationId is required");
  }
  const conversationId = (body as { conversationId: string }).conversationId;
  const prepared = await prepareChatTurn(body);
  return turns.start(conversationId, prepared);
}

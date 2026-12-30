import type { UIMessage } from "ai";
import type { ChatConversation } from "../../chat/conversations";
import type {
  ChatAttachmentRef,
  ChatConfig,
  ChatConfigInput,
  ChatModelListInput,
  Generation,
} from "../types";

async function readError(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return typeof data?.error === "string" ? data.error : fallback;
}

export async function fetchChatConfig(): Promise<ChatConfig> {
  const response = await fetch("/api/chat/config", { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response, "Failed to load chat configuration"));
  return (await response.json()) as ChatConfig;
}

export async function saveChatConfig(input: ChatConfigInput): Promise<ChatConfig> {
  const response = await fetch("/api/chat/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(await readError(response, "Failed to save chat configuration"));
  return (await response.json()) as ChatConfig;
}

export async function fetchChatModels(input: ChatModelListInput): Promise<string[]> {
  const response = await fetch("/api/chat/models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(await readError(response, "Failed to load model list"));
  const data = (await response.json()) as { models?: unknown };
  return Array.isArray(data.models)
    ? data.models.filter((model): model is string => typeof model === "string")
    : [];
}

export async function fetchChatConversations(): Promise<ChatConversation[]> {
  const response = await fetch("/api/chat/conversations", { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response, "Failed to load chat history"));
  const data = (await response.json()) as { conversations?: unknown };
  return Array.isArray(data.conversations) ? (data.conversations as ChatConversation[]) : [];
}

export async function fetchChatConversation(id: string): Promise<ChatConversation | null> {
  const response = await fetch(`/api/chat/conversations/${encodeURIComponent(id)}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(await readError(response, "Failed to load chat history"));
  const data = (await response.json()) as { conversation?: ChatConversation };
  return data.conversation ?? null;
}

export async function startChatTurn(
  conversationId: string,
  messages: UIMessage[],
): Promise<ChatConversation> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId, messages }),
  });
  if (!response.ok) throw new Error(await readError(response, "Failed to start chat"));
  const data = (await response.json()) as { conversation?: ChatConversation };
  if (!data.conversation) throw new Error("Chat request failed");
  return data.conversation;
}

export async function stopChatTurn(conversationId: string): Promise<boolean> {
  const response = await fetch(
    `/api/chat/conversations/${encodeURIComponent(conversationId)}/stop`,
    { method: "POST" },
  );
  if (!response.ok) throw new Error(await readError(response, "Failed to stop response"));
  const data = (await response.json()) as { stopped?: unknown };
  return data.stopped === true;
}

export async function saveChatConversation(
  conversation: ChatConversation,
  keepalive = false,
): Promise<void> {
  const response = await fetch(
    `/api/chat/conversations/${encodeURIComponent(conversation.id)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: conversation.title,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        messages: conversation.messages,
        meta: conversation.meta,
      }),
      keepalive,
    },
  );
  if (!response.ok) throw new Error(await readError(response, "Failed to save chat history"));
}

export async function deleteChatConversation(id: string): Promise<void> {
  const response = await fetch(`/api/chat/conversations/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(await readError(response, "Failed to delete chat history"));
  }
}

export async function uploadChatImages(files: File[], signal?: AbortSignal): Promise<ChatAttachmentRef[]> {
  const form = new FormData();
  for (const file of files) form.append("images", file);
  const response = await fetch("/api/chat/images", {
    method: "POST",
    body: form,
    signal,
  });
  if (!response.ok) throw new Error(await readError(response, "Failed to upload images"));
  const data = (await response.json()) as { images?: ChatAttachmentRef[] };
  return Array.isArray(data.images) ? data.images : [];
}

export async function fetchGeneration(id: string): Promise<Generation | null> {
  const response = await fetch(`/api/generations/${encodeURIComponent(id)}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(await readError(response, "Failed to load generation"));
  return (await response.json()) as Generation;
}

import type { ChatAttachmentRef, ChatConfig, Generation } from "../types";

async function readError(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return typeof data?.error === "string" ? data.error : fallback;
}

export async function fetchChatConfig(): Promise<ChatConfig> {
  const response = await fetch("/api/chat/config", { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response, "Failed to load chat configuration"));
  return (await response.json()) as ChatConfig;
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

import type { ChatAttachmentRef } from "../types";
import { uploadChatImages } from "./api";

export type ChatHandoffState = { chatAttachments?: ChatAttachmentRef[] };

export async function uploadImageForChat(file: File): Promise<ChatAttachmentRef[]> {
  const refs = await uploadChatImages([file]);
  if (refs.length === 0) throw new Error("Failed to upload image to chat");
  return refs;
}

export async function fetchImageFile(url: string, filename: string): Promise<File> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("Failed to load image");
  const blob = await response.blob();
  return new File([blob], filename, { type: blob.type || "image/png" });
}

export function fetchOutputImageFile(url: string, filename: string): Promise<File> {
  return fetchImageFile(`${url}${url.includes("?") ? "&" : "?"}original=1`, filename);
}

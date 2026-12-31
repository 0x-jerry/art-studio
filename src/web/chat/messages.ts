import type { UIMessage } from "ai";
import { hasMaskRole } from "../../chat/maskAttachment";
import { attachmentIdFromUrl, isSafeGenerationId } from "../../chat/protocol";

export type ChatFilePart = {
  type: "file";
  url: string;
  mediaType: string;
  filename?: string;
  providerMetadata?: unknown;
};

export type GenerateImageToolPart = {
  type: "tool-generate_image";
  toolCallId: string;
  state: "input-streaming" | "input-available" | "approval-requested" | "approval-responded" | "output-available" | "output-error" | "output-denied";
  input?: unknown;
  output?: unknown;
  errorText?: string;
  preliminary?: boolean;
};

export type ReadImageToolPart = Omit<GenerateImageToolPart, "type"> & {
  type: "tool-read_image";
};

export function isSafeAttachmentUrl(url: string): boolean {
  return attachmentIdFromUrl(url) !== null;
}

export function messageText(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => (part as { text: string }).text)
    .join("");
}

export function messageFileParts(message: UIMessage): ChatFilePart[] {
  return message.parts.filter((part) => part.type === "file") as ChatFilePart[];
}

export function isMaskFilePart(part: ChatFilePart): boolean {
  return hasMaskRole(part);
}

export function sourceImageFileParts(message: UIMessage): ChatFilePart[] {
  return messageFileParts(message).filter((part) => !isMaskFilePart(part));
}

export function isGenerateImageToolPart(part: UIMessage["parts"][number]): part is UIMessage["parts"][number] & GenerateImageToolPart {
  return part.type === "tool-generate_image";
}

export function isReadImageToolPart(part: UIMessage["parts"][number]): part is UIMessage["parts"][number] & ReadImageToolPart {
  return part.type === "tool-read_image";
}

export function toolOutputGenerationId(part: GenerateImageToolPart | ReadImageToolPart): string | null {
  if (part.state !== "output-available") return null;
  const output = part.output;
  if (!output || typeof output !== "object" || Array.isArray(output)) return null;
  const record = output as Record<string, unknown>;
  if (record.ok !== true || typeof record.generation_id !== "string") return null;
  return isSafeGenerationId(record.generation_id) ? record.generation_id : null;
}

export function toolOutputError(part: GenerateImageToolPart | ReadImageToolPart): string | null {
  if (part.state === "output-error") return part.errorText ?? "Tool failed";
  if (part.state !== "output-available") return null;
  const output = part.output;
  if (!output || typeof output !== "object" || Array.isArray(output)) return null;
  const record = output as Record<string, unknown>;
  if (record.ok === false && typeof record.error === "string") return record.error;
  return null;
}

export function generationIdsFromMessages(messages: UIMessage[]): string[] {
  const ids = new Set<string>();
  for (const message of messages) {
    for (const part of message.parts) {
      if (!isGenerateImageToolPart(part) && !isReadImageToolPart(part)) continue;
      const id = toolOutputGenerationId(part);
      if (id) ids.add(id);
    }
  }
  return Array.from(ids);
}

export function lastTurnHasQueuedGeneration(messages: UIMessage[]): boolean {
  let lastUserIndex = -1;
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index].role === "user") {
      lastUserIndex = index;
      break;
    }
  }
  for (let index = lastUserIndex + 1; index < messages.length; index++) {
    const message = messages[index];
    if (message.role !== "assistant") continue;
    if (
      message.parts.some((part) => {
        if (!isGenerateImageToolPart(part)) return false;
        return toolOutputGenerationId(part) !== null;
      })
    ) {
      return true;
    }
  }
  return false;
}

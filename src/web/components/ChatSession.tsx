import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DefaultChatTransport } from "ai";
import { useChat } from "@ai-sdk/react";
import { ALLOWED_CHAT_IMAGE_TYPES } from "../../chat/protocol";
import { uploadChatImages } from "../chat/api";
import type { ChatConversation } from "../chat/history";
import { generationIdsFromMessages, lastTurnHasQueuedGeneration } from "../chat/messages";
import type { ChatMessageMeta, ChatTranscript } from "../chat/transcript";
import { fallbackWorkflowName, isVideoFile } from "../generation";
import { useChatGenerations } from "../hooks/useChatGenerations";
import type { ChatAttachmentRef, Workflow } from "../types";
import { ChatComposer } from "./ChatComposer";
import { ChatMessageList } from "./ChatMessageList";
import { Lightbox, type LightboxItem } from "./Lightbox";

export interface ChatSessionProps {
  conversation: ChatConversation;
  workflowMap: Map<string, Workflow>;
  configDisabled: boolean;
  onTranscriptChange: (transcript: ChatTranscript) => void;
}

export function ChatSession({
  conversation,
  workflowMap,
  configDisabled,
  onTranscriptChange,
}: ChatSessionProps) {
  const [meta, setMeta] = useState<Record<string, ChatMessageMeta>>(conversation.meta);
  const transport = useMemo(() => new DefaultChatTransport({ api: "/api/chat" }), []);
  const { messages, sendMessage, status, error, stop, regenerate, clearError } = useChat({
    id: conversation.id,
    transport,
    messages: conversation.messages,
    onFinish: ({ message, isAbort, isError }) => {
      setMeta((current) => ({
        ...current,
        [message.id]: {
          status: isAbort ? "stopped" : isError ? "error" : "complete",
          ...(current[message.id]?.error ? { error: current[message.id].error } : {}),
        },
      }));
    },
  });

  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachmentRef[]>([]);
  const [uploading, setUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ generationId: string; filename: string } | null>(null);
  const uploadController = useRef<AbortController | null>(null);
  const lastEmittedRef = useRef({ messages: conversation.messages, meta: conversation.meta });

  useEffect(() => {
    return () => uploadController.current?.abort();
  }, []);

  useEffect(() => {
    const last = lastEmittedRef.current;
    if (messages === last.messages && meta === last.meta) return;
    lastEmittedRef.current = { messages, meta };
    onTranscriptChange({ messages, meta });
  }, [messages, meta, onTranscriptChange]);

  useEffect(() => {
    if (status !== "submitted" && status !== "streaming") return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant") return;
    setMeta((current) => {
      if (current[last.id]?.status === "streaming") return current;
      return { ...current, [last.id]: { status: "streaming" } };
    });
  }, [status, messages]);

  useEffect(() => {
    if (status !== "error") return;
    const last = [...messages].reverse().find((message) => message.role === "assistant");
    if (!last) return;
    const message = error?.message ?? "Chat request failed";
    setMeta((current) => {
      if (current[last.id]?.status === "error" && current[last.id]?.error === message) return current;
      return { ...current, [last.id]: { status: "error", error: message } };
    });
  }, [status, messages, error]);

  const streaming = status === "submitted" || status === "streaming";
  const generationIds = useMemo(() => generationIdsFromMessages(messages), [messages]);
  const { generations } = useChatGenerations(generationIds);
  const canRetry =
    Boolean(error || sendError) && !streaming && !lastTurnHasQueuedGeneration(messages);
  const chatError = sendError ?? (status === "error" ? error?.message ?? "Chat request failed" : null);

  const lightboxItems = useMemo(() => {
    const items: LightboxItem[] = [];
    for (const id of generationIds) {
      const generation = generations.get(id);
      if (!generation || generation === "missing") continue;
      const workflow = workflowMap.get(generation.workflow);
      const workflowName = workflow?.name ?? fallbackWorkflowName(generation.workflow);
      const tags = workflow?.tags ?? [];
      generation.images.forEach((image, index) => {
        if (isVideoFile(image.filename)) return;
        items.push({
          url: image.url,
          filename: image.filename,
          generation,
          workflowName,
          tags,
          seed: image.seed ?? generation.seed + index,
        });
      });
    }
    return items;
  }, [generationIds, generations, workflowMap]);
  const lightboxIndex = preview
    ? lightboxItems.findIndex(
        (item) => item.generation.id === preview.generationId && item.filename === preview.filename,
      )
    : -1;

  const addFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0 || uploading || streaming) return;
      setAttachmentError(null);
      if (attachments.length + files.length > 4) {
        setAttachmentError("Attach at most 4 images per message.");
        return;
      }
      const tooLarge = files.find((file) => file.size > 20 * 1024 * 1024);
      if (tooLarge) {
        setAttachmentError("Each image must be at most 20 MB.");
        return;
      }
      const unsupported = files.find(
        (file) => file.type && !ALLOWED_CHAT_IMAGE_TYPES.has(file.type.toLowerCase()),
      );
      if (unsupported) {
        setAttachmentError("Only PNG, JPEG, WebP, GIF and BMP images are supported.");
        return;
      }
      const controller = new AbortController();
      uploadController.current = controller;
      setUploading(true);
      try {
        const refs = await uploadChatImages(files, controller.signal);
        setAttachments((current) => [...current, ...refs].slice(0, 4));
      } catch (caught) {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) {
          setAttachmentError(caught instanceof Error ? caught.message : "Failed to upload images");
        }
      } finally {
        setUploading(false);
        uploadController.current = null;
      }
    },
    [attachments.length, uploading, streaming],
  );

  async function submitMessage() {
    const text = draft.trim();
    if (!text && attachments.length === 0) return;
    if (configDisabled || streaming || uploading) return;
    const files = attachments.map((attachment) => ({
      type: "file" as const,
      url: attachment.url,
      mediaType: attachment.mime,
      filename: attachment.name,
    }));
    setDraft("");
    setAttachments([]);
    setAttachmentError(null);
    setSendError(null);
    setPreview(null);
    try {
      if (text) {
        await sendMessage({ text, ...(files.length > 0 ? { files } : {}) });
      } else {
        await sendMessage({ files });
      }
    } catch (caught) {
      setSendError(caught instanceof Error ? caught.message : "Failed to send message");
    }
  }

  async function retry() {
    if (streaming || lastTurnHasQueuedGeneration(messages)) return;
    setSendError(null);
    clearError();
    try {
      await regenerate();
    } catch (caught) {
      setSendError(caught instanceof Error ? caught.message : "Failed to retry");
    }
  }

  return (
    <>
      <ChatMessageList
        messages={messages}
        meta={meta}
        generations={generations}
        workflowMap={workflowMap}
        streaming={streaming}
        onOpenImage={(generationId, filename) => setPreview({ generationId, filename })}
        onExamplePrompt={setDraft}
      />

      {(chatError || canRetry) && (
        <div className="inline-alert inline-alert-danger chat-error-bar" role="alert">
          <span>{chatError ?? "The response was interrupted."}</span>
          {canRetry && (
            <button
              className="button button-small button-secondary"
              type="button"
              onClick={() => void retry()}
            >
              Retry
            </button>
          )}
        </div>
      )}

      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSubmit={() => void submitMessage()}
        onStop={() => void stop()}
        attachments={attachments}
        onAddFiles={(files) => void addFiles(files)}
        onRemoveAttachment={(id) =>
          setAttachments((current) => current.filter((attachment) => attachment.id !== id))
        }
        uploading={uploading}
        streaming={streaming}
        disabled={configDisabled}
        error={attachmentError}
      />

      <Lightbox
        items={lightboxItems}
        index={lightboxIndex}
        onClose={() => setPreview(null)}
        onIndexChange={(index) => {
          const item = lightboxItems[index];
          if (item) setPreview({ generationId: item.generation.id, filename: item.filename });
        }}
      />
    </>
  );
}

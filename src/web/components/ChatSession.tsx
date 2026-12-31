import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UIMessage } from "ai";
import { createMaskProviderMetadata } from "../../chat/maskAttachment";
import { ALLOWED_CHAT_IMAGE_TYPES } from "../../chat/protocol";
import {
  fetchChatConversation,
  startChatTurn,
  stopChatTurn,
  uploadChatImages,
} from "../chat/api";
import { appendPromptNotes, type ChatAspectRatio } from "../chat/promptNotes";
import type { ChatConversation } from "../chat/history";
import { generationIdsFromMessages, lastTurnHasQueuedGeneration } from "../chat/messages";
import { fallbackWorkflowName, isVideoFile } from "../generation";
import { useChatGenerations } from "../hooks/useChatGenerations";
import type { ChatAttachmentRef, Workflow } from "../types";
import { ChatComposer } from "./ChatComposer";
import { ChatMessageList } from "./ChatMessageList";
import { Lightbox, type LightboxItem } from "./Lightbox";

const POLL_INTERVAL_MS = 300;
const POLL_RETRY_MS = 1000;

export interface ChatSessionProps {
  conversation: ChatConversation;
  workflowMap: Map<string, Workflow>;
  configDisabled: boolean;
  onConversationChange: (conversation: ChatConversation) => void;
  pendingAttachments?: ChatAttachmentRef[];
  onPendingAttachmentsConsumed?: () => void;
}

function createMessageId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Fall back to a time-based id when crypto is unavailable.
  }
  return `message-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ChatSession({
  conversation,
  workflowMap,
  configDisabled,
  onConversationChange,
  pendingAttachments = [],
  onPendingAttachmentsConsumed,
}: ChatSessionProps) {
  const [draft, setDraft] = useState("");
  const [ratio, setRatio] = useState<ChatAspectRatio | "">("");
  const [workflow, setWorkflow] = useState("");
  const [scale, setScale] = useState<number | "">("");
  const [attachments, setAttachments] = useState<ChatAttachmentRef[]>([]);
  const [maskAttachmentId, setMaskAttachmentId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ generationId: string; filename: string } | null>(null);
  const uploadController = useRef<AbortController | null>(null);

  const messages = conversation.messages;
  const meta = conversation.meta;
  const streaming = Boolean(conversation.streaming);

  useEffect(() => {
    return () => uploadController.current?.abort();
  }, []);

  useEffect(() => {
    if (pendingAttachments.length === 0) return;
    setAttachments((current) => [...current, ...pendingAttachments].slice(-4));
    onPendingAttachmentsConsumed?.();
  }, [pendingAttachments, onPendingAttachmentsConsumed]);

  useEffect(() => {
    if (!conversation.streaming) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;

    async function poll() {
      let keepPolling = true;
      try {
        const next = await fetchChatConversation(conversation.id);
        if (cancelled) return;
        if (!next) {
          keepPolling = false;
        } else {
          onConversationChange(next);
          keepPolling = Boolean(next.streaming);
        }
        failures = 0;
      } catch {
        failures += 1;
      }
      if (!cancelled && keepPolling) {
        timer = setTimeout(() => void poll(), failures > 0 ? POLL_RETRY_MS : POLL_INTERVAL_MS);
      }
    }

    timer = setTimeout(() => void poll(), 200);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [conversation.id, conversation.streaming, onConversationChange]);

  const generationIds = useMemo(() => generationIdsFromMessages(messages), [messages]);
  const chatWorkflows = useMemo(
    () =>
      [...workflowMap.values()]
        .filter(
          (item) =>
            item.tags.includes("t2i") &&
            !item.tags.includes("t2v") &&
            !item.tags.includes("i2v"),
        )
        .map((item) => ({ id: item.id, name: item.name, steppe_scales: item.steppe_scales })),
    [workflowMap],
  );
  const { generations, refresh: refreshGenerations } = useChatGenerations(generationIds);

  const lastMessage = messages[messages.length - 1];
  const lastMeta = lastMessage ? meta[lastMessage.id] : undefined;
  const lastAssistantFailed = Boolean(
    lastMessage?.role === "assistant" && lastMeta?.status === "error",
  );
  const chatError =
    sendError ??
    (lastAssistantFailed ? (lastMeta?.error ?? "Chat request failed") : null);
  const canRetry =
    lastAssistantFailed &&
    !streaming &&
    !starting &&
    messages.slice(0, -1).at(-1)?.role === "user" &&
    !lastTurnHasQueuedGeneration(messages);

  const addFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0 || uploading || streaming || starting) return;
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
    [attachments.length, uploading, streaming, starting],
  );

  function removeAttachment(id: string) {
    setAttachments((current) => current.filter((attachment) => attachment.id !== id));
    setMaskAttachmentId((current) => (current === id ? null : current));
  }

  function toggleMask(id: string) {
    const attachment = attachments.find((item) => item.id === id);
    if (!attachment || attachment.mime !== "image/png") return;
    setMaskAttachmentId((current) => (current === id ? null : id));
  }

  function changeWorkflow(next: string) {
    setWorkflow(next);
    if (scale === "") return;
    const scales = next ? (workflowMap.get(next)?.steppe_scales ?? []) : [];
    if (!scales.includes(scale)) setScale("");
  }

  async function submitMessage() {
    const text = draft.trim();
    if (!text && attachments.length === 0) return;
    if (configDisabled || streaming || starting || uploading) return;
    const parts: UIMessage["parts"] = [];
    const selectedWorkflow = workflow ? workflowMap.get(workflow) : undefined;
    const selectedScale =
      scale !== "" && selectedWorkflow?.steppe_scales.includes(scale) ? scale : "";
    const messageText = appendPromptNotes(text, {
      ratio,
      workflow: workflow ? { id: workflow, name: selectedWorkflow?.name } : null,
      scale: selectedScale,
    });
    if (messageText) parts.push({ type: "text", text: messageText });
    for (const attachment of attachments) {
      const isMask = attachment.id === maskAttachmentId && attachment.mime === "image/png";
      parts.push({
        type: "file",
        url: attachment.url,
        mediaType: attachment.mime,
        filename: attachment.name,
        ...(isMask ? { providerMetadata: createMaskProviderMetadata() } : {}),
      });
    }
    const userMessage: UIMessage = { id: createMessageId(), role: "user", parts };
    setStarting(true);
    setSendError(null);
    setAttachmentError(null);
    setPreview(null);
    try {
      const next = await startChatTurn(conversation.id, [...messages, userMessage]);
      onConversationChange(next);
      setDraft("");
      setRatio("");
      setWorkflow("");
      setScale("");
      setAttachments([]);
      setMaskAttachmentId(null);
    } catch (caught) {
      setSendError(caught instanceof Error ? caught.message : "Failed to send message");
    } finally {
      setStarting(false);
    }
  }

  async function stop() {
    try {
      await stopChatTurn(conversation.id);
    } catch (caught) {
      setSendError(caught instanceof Error ? caught.message : "Failed to stop response");
    }
  }

  async function retry() {
    if (!canRetry) return;
    setStarting(true);
    setSendError(null);
    try {
      const next = await startChatTurn(conversation.id, messages.slice(0, -1));
      onConversationChange(next);
    } catch (caught) {
      setSendError(caught instanceof Error ? caught.message : "Failed to retry");
    } finally {
      setStarting(false);
    }
  }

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
          supportsMask: workflow?.supports_mask ?? false,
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

  return (
    <>
      <ChatMessageList
        messages={messages}
        meta={meta}
        generations={generations}
        workflowMap={workflowMap}
        streaming={streaming || starting}
        onOpenImage={(generationId, filename) => setPreview({ generationId, filename })}
        onExamplePrompt={setDraft}
      />

      {chatError && (
        <div className="inline-alert inline-alert-danger chat-error-bar" role="alert">
          <span>{chatError}</span>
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
        maskAttachmentId={maskAttachmentId}
        onAddFiles={(files) => void addFiles(files)}
        onRemoveAttachment={removeAttachment}
        onToggleMask={toggleMask}
        ratio={ratio}
        onRatioChange={setRatio}
        workflow={workflow}
        workflows={chatWorkflows}
        onWorkflowChange={changeWorkflow}
        scale={scale}
        onScaleChange={setScale}
        uploading={uploading}
        starting={starting}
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
        onGenerated={refreshGenerations}
        showSendToChat
      />
    </>
  );
}

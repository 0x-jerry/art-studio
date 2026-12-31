import { useEffect, useRef, useState, type ReactNode } from "react";
import type { UIMessage } from "ai";
import { fallbackWorkflowName } from "../generation";
import type { ChatMessageMeta } from "../chat/transcript";
import type { GenerationState } from "../hooks/useChatGenerations";
import type { Workflow } from "../types";
import {
  isGenerateImageToolPart,
  isMaskFilePart,
  isReadImageToolPart,
  isSafeAttachmentUrl,
  toolOutputError,
  toolOutputGenerationId,
  type ChatFilePart,
} from "../chat/messages";
import { ChatGenerationCard } from "./ChatGenerationCard";
import { ChatMarkdown } from "./ChatMarkdown";
import { ChatReasoning } from "./ChatReasoning";
import { ChatToolCall, type ChatToolTone } from "./ChatToolCall";

const EXAMPLES = [
  "Surprise me with something imaginative",
  "Make a clean product photo of a ceramic coffee cup",
  "Edit the attached image into a watercolor painting",
];

export interface ChatMessageListProps {
  messages: UIMessage[];
  meta: Record<string, ChatMessageMeta>;
  generations: Map<string, GenerationState>;
  workflowMap: Map<string, Workflow>;
  streaming: boolean;
  onOpenImage: (generationId: string, filename: string) => void;
  onExamplePrompt: (prompt: string) => void;
}

function outputRecord(part: { state?: string; output?: unknown }): Record<string, unknown> | null {
  if (part.state !== "output-available" || !part.output) return null;
  if (typeof part.output !== "object" || Array.isArray(part.output)) return null;
  return part.output as Record<string, unknown>;
}

function generateSummary(input: unknown): string {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "";
  const record = input as Record<string, unknown>;
  return typeof record.prompt === "string" ? record.prompt : "";
}

function readSummary(input: unknown): string {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "";
  const record = input as Record<string, unknown>;
  if (typeof record.generation_id !== "string") return "";
  const index = typeof record.image_index === "number" ? ` · image ${record.image_index + 1}` : "";
  return `generation ${record.generation_id}${index}`;
}

function toolTone(error: string | null, pending: boolean): ChatToolTone {
  if (error) return "error";
  if (pending) return "pending";
  return "success";
}

function generateImageTone(
  error: string | null,
  pending: boolean,
  status: string | null,
): ChatToolTone {
  if (error) return "error";
  if (pending || status === "queued" || status === "running") return "pending";
  return "success";
}

function ReadImagePreview({ url, onOpen }: { url: string; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return <p className="chat-tool-result">Image loaded</p>;
  }
  return (
    <button className="chat-read-image" type="button" onClick={onOpen} title="Open generated image">
      <img src={url} alt="Generated image" loading="lazy" onError={() => setBroken(true)} />
    </button>
  );
}

function AttachmentThumb({ part }: { part: ChatFilePart }) {
  const [broken, setBroken] = useState(false);
  const isMask = isMaskFilePart(part);
  if (!isSafeAttachmentUrl(part.url) || broken) {
    return (
      <span className={`chat-attachment-broken${isMask ? " is-mask" : ""}`}>
        <span>{part.filename ?? "Image"}</span>
        <span>Unavailable</span>
        {isMask && <span className="chat-mask-badge">Mask</span>}
      </span>
    );
  }
  return (
    <span className={`chat-message-attachment-wrap${isMask ? " is-mask" : ""}`}>
      <a
        className="chat-message-attachment"
        href={part.url}
        target="_blank"
        rel="noreferrer"
        title={part.filename ?? "Open attachment"}
      >
        <img src={part.url} alt={part.filename ?? "Attached image"} onError={() => setBroken(true)} />
      </a>
      {isMask && <span className="chat-mask-badge">Mask</span>}
    </span>
  );
}

export function ChatMessageList({
  messages,
  meta,
  generations,
  workflowMap,
  streaming,
  onOpenImage,
  onExamplePrompt,
}: ChatMessageListProps) {
  const threadRef = useRef<HTMLDivElement | null>(null);
  const stickRef = useRef(true);

  useEffect(() => {
    const thread = threadRef.current;
    if (!thread || !stickRef.current) return;
    thread.scrollTop = thread.scrollHeight;
  }, [messages, streaming]);

  if (messages.length === 0) {
    return (
      <div className="chat-thread chat-thread-empty" ref={threadRef}>
        <div className="chat-empty">
          <span className="chat-empty-icon">
            <span aria-hidden="true">✦</span>
          </span>
          <h1>Make something with a conversation</h1>
          <p>
            Describe an image, attach a reference, or ask for an edit. Generations are queued in the
            background and appear here when they finish.
          </p>
          <div className="chat-examples">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                className="chat-example"
                type="button"
                onClick={() => onExamplePrompt(example)}
              >
                {example}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="chat-thread"
      ref={threadRef}
      onScroll={(event) => {
        const target = event.currentTarget;
        stickRef.current = target.scrollHeight - target.scrollTop - target.clientHeight < 120;
      }}
    >
      <div className="chat-messages">
        {messages.map((message) => {
          const messageMeta = meta[message.id];
          const isAssistant = message.role === "assistant";
          const isLastMessage = message.id === messages[messages.length - 1]?.id;
          const messageStreaming = streaming && isAssistant && isLastMessage;
          return (
            <article
              key={message.id}
              className={`chat-message chat-message-${message.role}`}
              aria-live={isAssistant ? "polite" : undefined}
            >
              {message.parts.map((part, index) => {
                if (part.type === "reasoning") {
                  const reasoning = part as { text?: unknown; state?: unknown };
                  const text = typeof reasoning.text === "string" ? reasoning.text : "";
                  const reasoningStreaming = reasoning.state === "streaming";
                  if (!text && !reasoningStreaming) return null;
                  return (
                    <ChatReasoning
                      key={`${message.id}-reasoning-${index}`}
                      text={text}
                      streaming={reasoningStreaming}
                    />
                  );
                }
                if (part.type === "text") {
                  const text = (part as { text: string }).text;
                  if (!text) return null;
                  return (
                    <ChatMarkdown
                      key={`${message.id}-text-${index}`}
                      className="chat-message-text"
                      streaming={messageStreaming}
                    >
                      {text}
                    </ChatMarkdown>
                  );
                }
                if (part.type === "file") {
                  return (
                    <div key={`${message.id}-file-${index}`} className="chat-message-files">
                      <AttachmentThumb part={part as ChatFilePart} />
                    </div>
                  );
                }
                if (isGenerateImageToolPart(part)) {
                  const generationId = toolOutputGenerationId(part);
                  const toolError = toolOutputError(part);
                  const pending =
                    part.state === "input-available" || part.state === "input-streaming";
                  const output = outputRecord(part);
                  const outputStatus =
                    typeof output?.status === "string" ? output.status : null;
                  const stateLabel = toolError
                    ? "Failed"
                    : pending || outputStatus === "queued" || outputStatus === "running"
                      ? "Running"
                      : "Done";
                  let body: ReactNode = null;
                  if (generationId) {
                    const generation = generations.get(generationId);
                    const workflowName =
                      generation && generation !== "missing"
                        ? workflowMap.get(generation.workflow)?.name ??
                          fallbackWorkflowName(generation.workflow)
                        : "Image";
                    body = (
                      <ChatGenerationCard
                        generation={generation}
                        workflowName={workflowName}
                        onOpenImage={onOpenImage}
                      />
                    );
                  } else if (toolError) {
                    body = (
                      <p className="chat-tool-error" role="status">
                        Image request failed: {toolError}
                      </p>
                    );
                  } else if (pending) {
                    body = (
                      <p className="chat-tool-pending" role="status">
                        Queueing image generation...
                      </p>
                    );
                  }
                  return (
                    <ChatToolCall
                      key={`${message.id}-tool-${index}`}
                      name="generate_image"
                      stateLabel={stateLabel}
                      tone={generateImageTone(toolError, pending, outputStatus)}
                      summary={generateSummary(part.input)}
                      input={part.input}
                    >
                      {body}
                    </ChatToolCall>
                  );
                }
                if (isReadImageToolPart(part)) {
                  const toolError = toolOutputError(part);
                  const pending =
                    part.state === "input-available" || part.state === "input-streaming";
                  const output = outputRecord(part);
                  const outputStatus =
                    typeof output?.status === "string" ? output.status : null;
                  const outputPending =
                    !toolError && (outputStatus === "queued" || outputStatus === "running");
                  const outputCompleted = !toolError && outputStatus === "completed";
                  const stateLabel = toolError
                    ? "Failed"
                    : pending
                      ? "Running"
                      : outputPending
                        ? "Still generating"
                        : outputCompleted
                          ? "Done"
                          : "Called";
                  let body: ReactNode = null;
                  if (toolError) {
                    body = (
                      <p className="chat-tool-error" role="status">
                        Image read failed: {toolError}
                      </p>
                    );
                  } else if (pending) {
                    body = (
                      <p className="chat-tool-pending" role="status">
                        Reading generated image...
                      </p>
                    );
                  } else if (outputPending) {
                    body = (
                      <p className="chat-tool-pending" role="status">
                        Image is still generating...
                      </p>
                    );
                  } else if (outputCompleted) {
                    const generationId = toolOutputGenerationId(part);
                    const imageIndex =
                      typeof output?.image_index === "number" ? output.image_index : 0;
                    const generation = generationId
                      ? generations.get(generationId)
                      : undefined;
                    const image =
                      generation && generation !== "missing"
                        ? generation.images[imageIndex]
                        : undefined;
                    body =
                      generationId && image ? (
                        <ReadImagePreview
                          url={image.url}
                          onOpen={() => onOpenImage(generationId, image.filename)}
                        />
                      ) : (
                        <p className="chat-tool-result">Image loaded</p>
                      );
                  }
                  return (
                    <ChatToolCall
                      key={`${message.id}-tool-${index}`}
                      name="read_image"
                      stateLabel={stateLabel}
                      tone={toolTone(toolError, pending || outputPending)}
                      summary={readSummary(part.input)}
                      input={part.input}
                    >
                      {body}
                    </ChatToolCall>
                  );
                }
                return null;
              })}
              {messageMeta?.status === "stopped" && (
                <p className="chat-message-status">Stopped</p>
              )}
              {messageMeta?.status === "error" && (
                <p className="chat-message-status chat-message-status-error">
                  {messageMeta.error ?? "Something went wrong."}
                </p>
              )}
            </article>
          );
        })}
        {streaming && (
          <div className="chat-typing" role="status">
            <span></span>
            <span></span>
            <span></span>
            <span className="visually-hidden">Assistant is responding</span>
          </div>
        )}
      </div>
    </div>
  );
}

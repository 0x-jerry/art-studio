import { useEffect, useRef, useState } from "react";
import type { UIMessage } from "ai";
import { fallbackWorkflowName } from "../generation";
import type { ChatMessageMeta } from "../chat/transcript";
import type { GenerationState } from "../hooks/useChatGenerations";
import type { Workflow } from "../types";
import {
  isGenerateImageToolPart,
  isReadImageToolPart,
  isSafeAttachmentUrl,
  toolOutputError,
  toolOutputGenerationId,
  type ChatFilePart,
} from "../chat/messages";
import { ChatGenerationCard } from "./ChatGenerationCard";

const EXAMPLES = [
  "Generate a cozy reading nook with warm afternoon light",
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

function AttachmentThumb({ part }: { part: ChatFilePart }) {
  const [broken, setBroken] = useState(false);
  if (!isSafeAttachmentUrl(part.url) || broken) {
    return (
      <span className="chat-attachment-broken">
        <span>{part.filename ?? "Image"}</span>
        <span>Unavailable</span>
      </span>
    );
  }
  return (
    <a
      className="chat-message-attachment"
      href={part.url}
      target="_blank"
      rel="noreferrer"
      title={part.filename ?? "Open attachment"}
    >
      <img src={part.url} alt={part.filename ?? "Attached image"} onError={() => setBroken(true)} />
    </a>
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
          return (
            <article
              key={message.id}
              className={`chat-message chat-message-${message.role}`}
              aria-live={isAssistant ? "polite" : undefined}
            >
              {message.parts.map((part, index) => {
                if (part.type === "text") {
                  const text = (part as { text: string }).text;
                  if (!text) return null;
                  return (
                    <p key={`${message.id}-text-${index}`} className="chat-message-text">
                      {text}
                    </p>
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
                  if (generationId) {
                    const generation = generations.get(generationId);
                    const workflowName = generation && generation !== "missing"
                      ? workflowMap.get(generation.workflow)?.name ?? fallbackWorkflowName(generation.workflow)
                      : "Image";
                    return (
                      <ChatGenerationCard
                        key={`${message.id}-tool-${index}`}
                        generation={generation}
                        workflowName={workflowName}
                        onOpenImage={onOpenImage}
                      />
                    );
                  }
                  const toolError = toolOutputError(part);
                  if (toolError) {
                    return (
                      <p key={`${message.id}-tool-${index}`} className="chat-tool-error" role="status">
                        Image request failed: {toolError}
                      </p>
                    );
                  }
                  if (part.state === "input-available" || part.state === "input-streaming") {
                    return (
                      <p key={`${message.id}-tool-${index}`} className="chat-tool-pending" role="status">
                        Queueing image generation...
                      </p>
                    );
                  }
                }
                if (isReadImageToolPart(part)) {
                  const toolError = toolOutputError(part);
                  if (toolError) {
                    return (
                      <p key={`${message.id}-tool-${index}`} className="chat-tool-error" role="status">
                        Image read failed: {toolError}
                      </p>
                    );
                  }
                  if (part.state === "input-available" || part.state === "input-streaming") {
                    return (
                      <p key={`${message.id}-tool-${index}`} className="chat-tool-pending" role="status">
                        Reading generated image...
                      </p>
                    );
                  }
                  if (part.state === "output-available") {
                    const output = part.output as { ok?: unknown; status?: unknown } | undefined;
                    if (output?.ok === true && (output.status === "queued" || output.status === "running")) {
                      return (
                        <p key={`${message.id}-tool-${index}`} className="chat-tool-pending" role="status">
                          Image is still generating...
                        </p>
                      );
                    }
                  }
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

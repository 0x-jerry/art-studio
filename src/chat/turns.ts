import { readUIMessageStream, type UIMessage } from "ai";
import { createChatAgentStream, type ChatAgentStreamOptions, type PreparedChatTurn } from "./agent";
import { deriveConversationTitle, type ChatConversation } from "./conversations";
import { toSafeChatError } from "./config";
import type { ChatMessageMeta } from "./transcript";

export class ChatTurnBusyError extends Error {}

type ChatTurnStatus = ChatMessageMeta["status"];
type ChatTurnModel = NonNullable<ChatAgentStreamOptions["model"]>;

export type ChatTurnManagerDeps = {
  getConversation: (id: string) => ChatConversation | undefined;
  saveConversation: (conversation: ChatConversation) => void;
  createModel?: (config: PreparedChatTurn["config"]) => ChatTurnModel;
  now?: () => number;
  persistIntervalMs?: number;
};

type ActiveTurn = {
  conversationId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: UIMessage[];
  meta: Record<string, ChatMessageMeta>;
  status: ChatTurnStatus;
  controller: AbortController;
  assistantMessageId: string | null;
  persistTimer: ReturnType<typeof setTimeout> | null;
  discarded: boolean;
  persistErrorLogged: boolean;
};

function toStreamingConversation(turn: ActiveTurn): ChatConversation {
  return {
    id: turn.conversationId,
    title: turn.title,
    createdAt: turn.createdAt,
    updatedAt: turn.updatedAt,
    messages: turn.messages,
    meta: turn.meta,
    streaming: true,
  };
}

function createSyntheticAssistantMessage(): UIMessage {
  const id = `assistant-${crypto.randomUUID()}`;
  return { id, role: "assistant", parts: [{ type: "text", text: "" }] };
}

export function createChatTurnManager(deps: ChatTurnManagerDeps) {
  const activeTurns = new Map<string, ActiveTurn>();
  const now = deps.now ?? Date.now;
  const persistIntervalMs = deps.persistIntervalMs ?? 250;

  function persist(turn: ActiveTurn): void {
    if (turn.discarded) return;
    try {
      deps.saveConversation({
        id: turn.conversationId,
        title: turn.title,
        createdAt: turn.createdAt,
        updatedAt: turn.updatedAt,
        messages: turn.messages,
        meta: turn.meta,
      });
    } catch (error) {
      if (turn.persistErrorLogged) return;
      turn.persistErrorLogged = true;
      console.error("Failed to persist chat turn:", error instanceof Error ? error.name : "unknown");
    }
  }

  function schedulePersist(turn: ActiveTurn): void {
    if (turn.persistTimer) return;
    turn.persistTimer = setTimeout(() => {
      turn.persistTimer = null;
      persist(turn);
    }, persistIntervalMs);
  }

  function finishTurn(turn: ActiveTurn, streamError: string | null): void {
    if (turn.discarded) return;
    if (turn.persistTimer) {
      clearTimeout(turn.persistTimer);
      turn.persistTimer = null;
    }

    const finalStatus: ChatTurnStatus = turn.controller.signal.aborted
      ? "stopped"
      : streamError
        ? "error"
        : "complete";
    let assistantId = turn.assistantMessageId;
    if (!assistantId && finalStatus !== "complete") {
      const synthetic = createSyntheticAssistantMessage();
      assistantId = synthetic.id;
      turn.messages = [...turn.messages, synthetic];
    }
    if (assistantId) {
      const error = finalStatus === "error" ? (streamError ?? "Chat request failed") : undefined;
      turn.meta = {
        ...turn.meta,
        [assistantId]: {
          status: finalStatus,
          ...(error ? { error } : {}),
        },
      };
    }
    turn.status = finalStatus;
    turn.updatedAt = now();
    persist(turn);
    activeTurns.delete(turn.conversationId);
  }

  async function runTurn(turn: ActiveTurn, prepared: PreparedChatTurn): Promise<void> {
    let streamError: string | null = null;
    const model = deps.createModel?.(prepared.config);
    try {
      const stream = createChatAgentStream(prepared, {
        signal: turn.controller.signal,
        ...(model ? { model } : {}),
      });
      for await (const message of readUIMessageStream({
        stream,
        onError: (error) => {
          if (!turn.controller.signal.aborted) {
            streamError = toSafeChatError(error);
          }
        },
      })) {
        if (turn.discarded) return;
        if (message.parts.length === 0) continue;
        turn.assistantMessageId = message.id;
        const messages = [...turn.messages];
        const index = messages.findIndex((item) => item.id === message.id);
        if (index >= 0) messages[index] = message;
        else messages.push(message);
        turn.messages = messages;
        if (turn.meta[message.id]?.status !== "streaming") {
          turn.meta = { ...turn.meta, [message.id]: { status: "streaming" } };
        }
        turn.updatedAt = now();
        schedulePersist(turn);
      }
    } catch (error) {
      if (!turn.controller.signal.aborted) {
        streamError = streamError ?? toSafeChatError(error);
      }
    }
    finishTurn(turn, streamError);
  }

  function start(conversationId: string, prepared: PreparedChatTurn): ChatConversation {
    if (activeTurns.has(conversationId)) {
      throw new ChatTurnBusyError("A response is already in progress for this conversation");
    }
    const existing = deps.getConversation(conversationId);
    const timestamp = now();
    const messages = prepared.messages;
    const meta = { ...(existing?.meta ?? {}) };
    const title = deriveConversationTitle(messages);
    const turn: ActiveTurn = {
      conversationId,
      title,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
      messages,
      meta,
      status: "streaming",
      controller: new AbortController(),
      assistantMessageId: null,
      persistTimer: null,
      discarded: false,
      persistErrorLogged: false,
    };
    activeTurns.set(conversationId, turn);
    try {
      deps.saveConversation({
        id: conversationId,
        title,
        createdAt: turn.createdAt,
        updatedAt: timestamp,
        messages,
        meta,
      });
    } catch (error) {
      activeTurns.delete(conversationId);
      throw error;
    }
    void runTurn(turn, prepared);
    return toStreamingConversation(turn);
  }

  function stop(conversationId: string): boolean {
    const turn = activeTurns.get(conversationId);
    if (!turn) return false;
    turn.controller.abort();
    return true;
  }

  function discard(conversationId: string): void {
    const turn = activeTurns.get(conversationId);
    if (!turn) return;
    turn.discarded = true;
    if (turn.persistTimer) {
      clearTimeout(turn.persistTimer);
      turn.persistTimer = null;
    }
    turn.controller.abort();
    activeTurns.delete(conversationId);
  }

  function isActive(conversationId: string): boolean {
    return activeTurns.has(conversationId);
  }

  function getActiveView(conversationId: string): ChatConversation | undefined {
    const turn = activeTurns.get(conversationId);
    return turn ? toStreamingConversation(turn) : undefined;
  }

  function overlay(conversation: ChatConversation): ChatConversation {
    const active = activeTurns.get(conversation.id);
    if (active) return toStreamingConversation(active);
    return { ...conversation, streaming: false };
  }

  return { start, stop, discard, isActive, getActiveView, overlay };
}

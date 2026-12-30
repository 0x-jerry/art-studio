import { expect, test } from "bun:test";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import type { ChatConversation } from "./conversations";
import { createImageTool, createGenerationLimiter } from "./imageTool";
import { createReadImageTool } from "./readImageTool";
import { createChatTurnManager, ChatTurnBusyError } from "./turns";
import type { PreparedChatTurn } from "./agent";
import type { Generation } from "../db/types";

const usage = {
  inputTokens: { total: 1, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: undefined, reasoning: undefined },
};

const GENERATION_ID = "123e4567-e89b-42d3-a456-426614174002";

function fakeGeneration(input: { prompt?: string; workflow?: string; seed?: number }): Generation {
  return {
    id: GENERATION_ID,
    prompt_id: null,
    workflow: input.workflow ?? "qwen-turbo",
    prompt: input.prompt ?? "",
    negative_prompt: "",
    params: {
      width: 1024,
      height: 1024,
      steps: 8,
      batch_size: 1,
      filename_prefix: "chat",
    },
    status: "queued",
    progress: { value: 0, max: 1, node: null, percent: 0 },
    seed: input.seed ?? 42,
    images: [],
    error: null,
    created_at: "2026-01-01T00:00:00.000Z",
    started_at: null,
    completed_at: null,
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function prepared(): PreparedChatTurn {
  const tools = {
    generate_image: createImageTool(
      { attachments: new Map(), limiter: createGenerationLimiter(4) },
      async (input) => fakeGeneration(input),
    ),
    read_image: createReadImageTool({
      getGeneration: () => undefined,
      loadImage: async () => {
        throw new Error("unused");
      },
    }),
  };
  return {
    config: { baseUrl: "http://127.0.0.1:11434/v1", model: "test-model" },
    messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "hi" }] }],
    modelMessages: [{ role: "user", content: "hi" }],
    tools,
  };
}

function textStream(chunks: string[], delayMs = 0) {
  const parts: unknown[] = [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "t1" },
    ...chunks.map((delta) => ({ type: "text-delta", id: "t1", delta })),
    { type: "text-end", id: "t1" },
    { type: "finish", usage, finishReason: { unified: "stop", raw: undefined } },
  ];
  let index = 0;
  const stream = new ReadableStream({
    async pull(controller) {
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (index < parts.length) {
        controller.enqueue(parts[index]);
        index += 1;
      } else {
        controller.close();
      }
    },
  });
  return { stream } as never;
}

async function waitFor(predicate: () => boolean, timeoutMs = 1500): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Timed out waiting for condition");
}

function createStore() {
  const conversations = new Map<string, ChatConversation>();
  const saves: ChatConversation[] = [];
  return {
    conversations,
    saves,
    getConversation: (id: string) => conversations.get(id),
    saveConversation: (conversation: ChatConversation) => {
      saves.push(conversation);
      conversations.set(conversation.id, conversation);
    },
  };
}

function managerWith(model: MockLanguageModelV4, store: ReturnType<typeof createStore>) {
  return createChatTurnManager({
    getConversation: store.getConversation,
    saveConversation: store.saveConversation,
    createModel: () => model as unknown as ReturnType<typeof import("./config").createChatModel>,
    persistIntervalMs: 1000,
  });
}

function lastAssistant(conversation: ChatConversation | undefined) {
  return conversation?.messages.find((message) => message.role === "assistant");
}

test("runs a turn in the background, exposes live state, and persists completion", async () => {
  const store = createStore();
  const model = new MockLanguageModelV4({ doStream: textStream(["Hello ", "world"]) });
  const manager = managerWith(model, store);

  const started = manager.start("c1", prepared());
  expect(started.streaming).toBe(true);
  expect(started.messages[0].id).toBe("u1");
  expect(manager.isActive("c1")).toBe(true);
  expect(manager.overlay(started).streaming).toBe(true);

  await waitFor(() => !manager.isActive("c1"));
  const final = store.conversations.get("c1");
  const assistant = lastAssistant(final);
  expect(assistant?.parts.some((part) => part.type === "text" && part.text === "Hello world")).toBe(true);
  expect(final?.meta[assistant!.id]).toEqual({ status: "complete" });
  expect(manager.overlay(final!).streaming).toBe(false);
});

test("stop aborts only the active turn and preserves partial text as stopped", async () => {
  const store = createStore();
  const model = new MockLanguageModelV4({
    doStream: textStream(["one ", "two ", "three ", "four"], 15),
  });
  const manager = managerWith(model, store);

  manager.start("c1", prepared());
  await waitFor(() => {
    const assistant = lastAssistant(manager.getActiveView("c1"));
    return Boolean(assistant?.parts.some((part) => part.type === "text" && part.text.length > 0));
  });
  expect(manager.stop("c1")).toBe(true);
  await waitFor(() => !manager.isActive("c1"));

  const final = store.conversations.get("c1");
  const assistant = lastAssistant(final);
  expect(final?.meta[assistant!.id]).toEqual({ status: "stopped" });
  expect(manager.stop("c1")).toBe(false);
});

test("rejects a second turn for the same conversation while one is active", async () => {
  const store = createStore();
  const model = new MockLanguageModelV4({ doStream: textStream(["done"], 10) });
  const manager = managerWith(model, store);
  manager.start("c1", prepared());
  expect(() => manager.start("c1", prepared())).toThrow(ChatTurnBusyError);
  await waitFor(() => !manager.isActive("c1"));
});

test("records provider errors as a safe error message on the assistant message", async () => {
  const store = createStore();
  const errorStream = {
    stream: convertArrayToReadableStream([
      { type: "stream-start", warnings: [] },
      { type: "error", error: new Error("secret provider payload") },
    ] as never),
  };
  const model = new MockLanguageModelV4({ doStream: errorStream });
  const manager = managerWith(model, store);
  manager.start("c1", prepared());
  await waitFor(() => !manager.isActive("c1"));
  const final = store.conversations.get("c1");
  const assistant = lastAssistant(final);
  expect(final?.meta[assistant!.id]?.status).toBe("error");
  expect(final?.meta[assistant!.id]?.error).toBe("Chat request failed");
});

test("discard aborts an active turn without persisting further snapshots", async () => {
  const store = createStore();
  const model = new MockLanguageModelV4({
    doStream: textStream(["one ", "two ", "three"], 15),
  });
  const manager = managerWith(model, store);
  manager.start("c1", prepared());
  const savesBeforeDiscard = store.saves.length;
  manager.discard("c1");
  expect(manager.isActive("c1")).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 80));
  expect(store.saves.length).toBe(savesBeforeDiscard);
  expect(store.conversations.get("c1")?.messages.some((m) => m.role === "assistant")).toBe(false);
});

test("exposes the generation id in the active conversation while the tool waits", async () => {
  const store = createStore();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const turn = prepared();
  turn.tools.generate_image = createImageTool(
    {
      attachments: new Map(),
      limiter: createGenerationLimiter(4),
      pollIntervalMs: 1,
      getGeneration: async (id) => {
        await gate;
        return { ...fakeGeneration({ prompt: "a fox" }), id, status: "completed" };
      },
    },
    async (input) => fakeGeneration(input),
  );
  const model = new MockLanguageModelV4({
    doStream: [
      {
        stream: convertArrayToReadableStream([
          { type: "stream-start", warnings: [] },
          {
            type: "tool-call",
            toolCallId: "call-1",
            toolName: "generate_image",
            input: JSON.stringify({ prompt: "a fox" }),
          },
          { type: "finish", usage, finishReason: { unified: "tool-calls", raw: undefined } },
        ] as never),
      },
      textStream(["ready"]),
    ],
  });
  const manager = managerWith(model, store);
  manager.start("c1", turn);
  await waitFor(() => {
    const assistant = lastAssistant(manager.getActiveView("c1"));
    return Boolean(
      assistant?.parts.some(
        (part) =>
          part.type === "tool-generate_image" &&
          part.state === "output-available" &&
          part.preliminary === true &&
          (part.output as { generation_id?: string } | undefined)?.generation_id === GENERATION_ID,
      ),
    );
  });
  release();
  await waitFor(() => !manager.isActive("c1"));
  const assistant = lastAssistant(store.conversations.get("c1"));
  const toolPart = assistant?.parts.find((part) => part.type === "tool-generate_image");
  expect(toolPart?.state).toBe("output-available");
  expect(toolPart?.preliminary).toBeFalsy();
});

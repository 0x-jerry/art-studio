import { expect, test } from "bun:test";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import type { Generation } from "../db/types";
import type { GenerateInput } from "../types";
import { createChatAgentResponse, type PreparedChatTurn } from "./agent";
import { createGenerationLimiter, createImageTool, type ImageToolContext } from "./imageTool";
import { createReadImageTool } from "./readImageTool";

const GENERATION_ID = "123e4567-e89b-42d3-a456-426614174002";

const usage = {
  inputTokens: { total: 1, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: undefined, reasoning: undefined },
};

function streamOf(parts: unknown[]) {
  return {
    stream: convertArrayToReadableStream([
      { type: "stream-start", warnings: [] },
      ...parts,
      { type: "finish", usage, finishReason: { unified: "stop", raw: undefined } },
    ] as never),
  };
}

function textStream(text: string) {
  return streamOf([
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: text },
    { type: "text-end", id: "t1" },
  ]);
}

function toolStream(input: Record<string, unknown>, toolName = "generate_image") {
  return {
    stream: convertArrayToReadableStream([
      { type: "stream-start", warnings: [] },
      {
        type: "tool-call",
        toolCallId: "call-1",
        toolName,
        input: JSON.stringify(input),
      },
      { type: "finish", usage, finishReason: { unified: "tool-calls", raw: undefined } },
    ] as never),
  };
}

function fakeGeneration(input: GenerateInput): Generation {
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
    status: "completed",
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

function unusedReadImageTool() {
  return createReadImageTool({
    getGeneration: () => undefined,
    loadImage: async () => {
      throw new Error("unused");
    },
  });
}

function prepared(
  generateTool?: ReturnType<typeof createImageTool>,
  readImageTool = unusedReadImageTool(),
): PreparedChatTurn {
  const context: ImageToolContext = {
    attachments: new Map(),
    limiter: createGenerationLimiter(4),
  };
  return {
    config: { baseUrl: "http://127.0.0.1:11434/v1", model: "test-model" },
    messages: [{ id: "u1", role: "user" as const, parts: [{ type: "text" as const, text: "hi" }] }],
    modelMessages: [{ role: "user" as const, content: "hi" }],
    tools: {
      generate_image: generateTool ?? createImageTool(context, async (input) => fakeGeneration(input)),
      read_image: readImageTool,
    },
  };
}

test("streams plain assistant text and reasoning through the AI SDK UI stream", async () => {
  const model = new MockLanguageModelV4({
    doStream: {
      stream: convertArrayToReadableStream([
        { type: "stream-start", warnings: [] },
        { type: "reasoning-start", id: "r1" },
        { type: "reasoning-delta", id: "r1", delta: "Thinking about it" },
        { type: "reasoning-end", id: "r1" },
        { type: "text-start", id: "t1" },
        { type: "text-delta", id: "t1", delta: "Hello there" },
        { type: "text-end", id: "t1" },
        { type: "finish", usage, finishReason: { unified: "stop", raw: undefined } },
      ] as never),
    },
  });
  const response = createChatAgentResponse(
    { ...prepared(), config: { ...prepared().config, reasoningEffort: "high" } },
    {
      model: model as unknown as ReturnType<typeof import("./config").createChatModel>,
    },
  );
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const body = await response.text();
  expect(body).toContain("Thinking about it");
  expect(body).toContain("Hello there");
  expect(body).toContain("reasoning-delta");
  expect(model.doStreamCalls).toHaveLength(1);
  expect(model.doStreamCalls[0].reasoning).toBe("high");
});

test("executes generate_image once and continues to a final text response", async () => {
  const calls: GenerateInput[] = [];
  const context: ImageToolContext = {
    attachments: new Map(),
    limiter: createGenerationLimiter(4),
  };
  const tools = createImageTool(context, async (input) => {
    calls.push(input);
    return fakeGeneration(input);
  });
  const model = new MockLanguageModelV4({
    doStream: [toolStream({ prompt: "a red fox", workflow: "qwen-turbo" }), textStream("Queued the fox.")],
  });
  const response = createChatAgentResponse(prepared(tools), {
    model: model as unknown as ReturnType<typeof import("./config").createChatModel>,
  });
  const body = await response.text();
  expect(calls).toHaveLength(1);
  expect(calls[0]).toEqual({ prompt: "a red fox", workflow: "qwen-turbo" });
  expect(body).toContain(GENERATION_ID);
  expect(body).toContain('"preliminary":true');
  expect(body).toContain("Queued the fox.");
  expect(model.doStreamCalls).toHaveLength(2);
});

test("executes read_image and sends the generated image to the next model step", async () => {
  const completed: Generation = { ...fakeGeneration({ workflow: "qwen-turbo" }), status: "completed" };
  completed.images = [
    {
      filename: "result.png",
      subfolder: "",
      type: "output",
      url: "/api/image?filename=result.png",
    },
  ];
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const readImageTool = createReadImageTool({
    getGeneration: () => completed,
    loadImage: async () => ({ bytes, mime: "image/png", filename: "result.png" }),
  });
  const model = new MockLanguageModelV4({
    doStream: [
      toolStream({ generation_id: GENERATION_ID }, "read_image"),
      textStream("I can see the generated image."),
    ],
  });
  const response = createChatAgentResponse(prepared(undefined, readImageTool), {
    model: model as unknown as ReturnType<typeof import("./config").createChatModel>,
  });
  const body = await response.text();
  expect(body).toContain("I can see the generated image.");
  expect(model.doStreamCalls).toHaveLength(2);
  const secondPrompt = model.doStreamCalls[1].prompt as unknown[];
  const serialized = JSON.stringify(secondPrompt, (_key, value) =>
    value instanceof Uint8Array ? Array.from(value) : value,
  );
  expect(serialized).toContain('"type":"file"');
  expect(serialized).toContain('"mediaType":"image/png"');
  expect(serialized).toContain("137,80,78,71");
});

test("enforces the generation cap across parallel tool calls", async () => {
  let calls = 0;
  const context: ImageToolContext = {
    attachments: new Map(),
    limiter: createGenerationLimiter(1),
  };
  const tools = createImageTool(context, async (input) => {
    calls++;
    return fakeGeneration(input);
  });
  const twoCalls = {
    stream: convertArrayToReadableStream([
      { type: "stream-start", warnings: [] },
      { type: "tool-call", toolCallId: "call-1", toolName: "generate_image", input: JSON.stringify({ prompt: "one" }) },
      { type: "tool-call", toolCallId: "call-2", toolName: "generate_image", input: JSON.stringify({ prompt: "two" }) },
      { type: "finish", usage, finishReason: { unified: "tool-calls", raw: undefined } },
    ] as never),
  };
  const model = new MockLanguageModelV4({ doStream: [twoCalls, textStream("Only one queued.")] });
  const response = createChatAgentResponse(prepared(tools), {
    model: model as unknown as ReturnType<typeof import("./config").createChatModel>,
  });
  const body = await response.text();
  expect(calls).toBe(1);
  expect(body).toContain("Generation limit reached for this turn");
  expect(body).toContain("Only one queued.");
});

test("returns tool validation errors to the model for a correction step", async () => {
  let calls = 0;
  const context: ImageToolContext = {
    attachments: new Map(),
    limiter: createGenerationLimiter(4),
  };
  const tools = createImageTool(context, async (input) => {
    calls++;
    return fakeGeneration(input);
  });
  const model = new MockLanguageModelV4({
    doStream: [toolStream({ prompt: "bad size", width: 513 }), textStream("I will retry with a valid size.")],
  });
  const response = createChatAgentResponse(prepared(tools), {
    model: model as unknown as ReturnType<typeof import("./config").createChatModel>,
  });
  const body = await response.text();
  expect(calls).toBe(0);
  expect(body).toContain("tool-input-error");
  expect(body).toContain("Invalid tool input");
  expect(body).toContain("I will retry with a valid size.");
});

test("maps provider stream errors to a safe message", async () => {
  const errorStream = {
    stream: convertArrayToReadableStream([
      { type: "stream-start", warnings: [] },
      { type: "error", error: new Error("secret provider payload") },
    ] as never),
  };
  const model = new MockLanguageModelV4({ doStream: errorStream });
  const response = createChatAgentResponse(prepared(), {
    model: model as unknown as ReturnType<typeof import("./config").createChatModel>,
  });
  const body = await response.text();
  expect(body).toContain("Chat request failed");
  expect(body).not.toContain("secret provider payload");
});

test("describes mask workflows and the mask attachment contract in the system prompt", async () => {
  const model = new MockLanguageModelV4({ doStream: [textStream("ok")] });
  const response = createChatAgentResponse(prepared(), {
    model: model as unknown as ReturnType<typeof import("./config").createChatModel>,
  });
  await response.text();
  const serialized = JSON.stringify(model.doStreamCalls[0].prompt);
  expect(serialized).toContain("supports_mask: true");
  expect(serialized).toContain("[Mask image id:");
  expect(serialized).toContain("mask_image_id");
});

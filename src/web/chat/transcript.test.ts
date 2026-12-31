import { afterAll, beforeAll, expect, test } from "bun:test";
import type { UIMessage } from "ai";
import { createMaskProviderMetadata } from "../../chat/maskAttachment";
import { sanitizeTranscript } from "../../chat/transcript";
import { loadTranscript, saveTranscript } from "./transcript";

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const store = new Map<string, string>();
const fakeStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: (index: number) => Array.from(store.keys())[index] ?? null,
  get length() {
    return store.size;
  },
} as Storage;

const IMAGE_ID = "123e4567-e89b-42d3-a456-426614174000.png";
const GENERATION_ID = "123e4567-e89b-42d3-a456-426614174002";

beforeAll(() => {
  Object.defineProperty(globalThis, "localStorage", { value: fakeStorage, configurable: true });
});

afterAll(() => {
  if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
  else delete (globalThis as { localStorage?: Storage }).localStorage;
});

function userMessage(id: string, url = `/api/chat/images/${IMAGE_ID}`): UIMessage {
  return {
    id,
    role: "user",
    parts: [
      { type: "text", text: "hello" },
      { type: "file", mediaType: "image/png", url, filename: "ref.png" },
    ],
  };
}

test("loads an empty transcript from missing or malformed storage", () => {
  store.clear();
  expect(loadTranscript()).toEqual({ messages: [], meta: {} });
  store.set("artstudio-chat-v1", "{not json");
  expect(loadTranscript()).toEqual({ messages: [], meta: {} });
  store.set("artstudio-chat-v1", JSON.stringify({ messages: "bad" }));
  expect(loadTranscript()).toEqual({ messages: [], meta: {} });
});

test("saves and restores messages, caps length and converts stale streaming meta", () => {
  const messages: UIMessage[] = Array.from({ length: 55 }, (_, index) => ({
    id: `m-${index}`,
    role: "user",
    parts: [{ type: "text", text: `message ${index}` }],
  }));
  saveTranscript({ messages, meta: { "m-54": { status: "streaming" } } });
  const loaded = loadTranscript();
  expect(loaded.messages).toHaveLength(50);
  expect(loaded.messages[0].id).toBe("m-5");
  expect(loaded.messages[49].id).toBe("m-54");
  expect(loaded.meta["m-54"]).toEqual({ status: "stopped" });
});

test("preserves streaming meta and in-progress tool parts only when requested", () => {
  const raw = {
    messages: [
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-generate_image",
            toolCallId: "call-1",
            state: "input-streaming",
            input: { prompt: "partial" },
          },
        ],
      },
    ],
    meta: { a1: { status: "streaming" } },
  };
  expect(sanitizeTranscript(raw).meta.a1).toEqual({ status: "stopped" });
  const preserved = sanitizeTranscript(raw, { preserveStreaming: true });
  expect(preserved.meta.a1).toEqual({ status: "streaming" });
  expect(preserved.messages[0].parts[0]).toMatchObject({
    type: "tool-generate_image",
    state: "input-streaming",
  });
});

test("preserves assistant reasoning parts", () => {
  const transcript = sanitizeTranscript({
    messages: [
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "reasoning", text: "Let me think about this." },
          { type: "text", text: "Final answer" },
        ],
      },
    ],
  });
  expect(transcript.messages[0].parts[0]).toEqual({
    type: "reasoning",
    text: "Let me think about this.",
  });
  expect(
    sanitizeTranscript({
      messages: [
        { id: "u1", role: "user", parts: [{ type: "reasoning", text: "hidden" }] },
      ],
    }).messages,
  ).toEqual([]);
});

test("preserves read_image summary parts without image bytes", () => {
  const transcript = sanitizeTranscript({
    messages: [
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-read_image",
            toolCallId: "call-1",
            state: "output-available",
            input: { generation_id: GENERATION_ID, image_index: 0 },
            output: {
              ok: true,
              generation_id: GENERATION_ID,
              image_index: 0,
              filename: "result.png",
              mime: "image/png",
              bytes: "drop-me",
            },
          },
        ],
      },
    ],
  });
  expect(transcript.messages[0].parts[0]).toMatchObject({
    type: "tool-read_image",
    output: {
      ok: true,
      generation_id: GENERATION_ID,
      image_index: 0,
      filename: "result.png",
      mime: "image/png",
    },
  });
  expect(JSON.stringify(transcript)).not.toContain("drop-me");
});

test("drops unsafe file URLs and keeps valid tool parts", () => {
  store.set(
    "artstudio-chat-v1",
    JSON.stringify({
      messages: [
        userMessage("u1", "https://evil.test/image.png"),
        {
          id: "a1",
          role: "assistant",
          parts: [
            { type: "text", text: "queued" },
            {
              type: "tool-generate_image",
              toolCallId: "call-1",
              state: "output-available",
              input: { prompt: "x" },
              output: { ok: true, generation_id: GENERATION_ID },
            },
            { type: "tool-generate_image", toolCallId: "call-2", state: "output-available", output: { ok: true } },
          ],
        },
      ],
      meta: { a1: { status: "error", error: "boom" } },
    }),
  );
  const loaded = loadTranscript();
  expect(loaded.messages).toHaveLength(2);
  expect(loaded.messages[0].parts.some((part) => part.type === "file")).toBe(false);
  expect(loaded.messages[1].parts).toHaveLength(2);
  expect(loaded.meta.a1).toEqual({ status: "error", error: "boom" });
  expect(store.get("artstudio-chat-v1")).not.toContain("data:image");
});

test("preserves the mask marker across transcript sanitization", () => {
  const transcript = sanitizeTranscript({
    messages: [
      {
        id: "u1",
        role: "user",
        parts: [
          {
            type: "file",
            mediaType: "image/png",
            url: `/api/chat/images/${IMAGE_ID}`,
            filename: "mask.png",
            providerMetadata: { ...createMaskProviderMetadata(), extra: "drop" },
          },
          {
            type: "file",
            mediaType: "image/jpeg",
            url: `/api/chat/images/${IMAGE_ID.replace(".png", ".jpg")}`,
            providerMetadata: createMaskProviderMetadata(),
          },
          {
            type: "file",
            mediaType: "image/png",
            url: `/api/chat/images/${IMAGE_ID}`,
            providerMetadata: { artstudio: { role: "mask", extra: true } },
          },
        ],
      },
    ],
  });
  expect(transcript.messages[0].parts).toHaveLength(1);
  expect((transcript.messages[0].parts[0] as { providerMetadata?: unknown }).providerMetadata).toEqual(
    createMaskProviderMetadata(),
  );
});

import { afterAll, beforeAll, expect, test } from "bun:test";
import type { UIMessage } from "ai";
import {
  clearLegacyHistory,
  createConversation,
  deriveConversationTitle,
  loadLegacyHistory,
  NEW_CHAT_TITLE,
  normalizeChatMeta,
  type ChatConversation,
} from "./history";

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

beforeAll(() => {
  Object.defineProperty(globalThis, "localStorage", { value: fakeStorage, configurable: true });
});

afterAll(() => {
  if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
  else delete (globalThis as { localStorage?: Storage }).localStorage;
});

function userMessage(id: string, text: string): UIMessage {
  return { id, role: "user", parts: [{ type: "text", text }] };
}

function assistantMessage(id: string, text: string): UIMessage {
  return { id, role: "assistant", parts: [{ type: "text", text }] };
}

function conversation(
  id: string,
  updatedAt: number,
  messages: UIMessage[],
  meta: ChatConversation["meta"] = {},
): ChatConversation {
  return {
    id,
    title: deriveConversationTitle(messages),
    createdAt: updatedAt,
    updatedAt,
    messages,
    meta,
  };
}

test("creates an empty draft conversation with a generated id", () => {
  const draft = createConversation(1234);
  expect(draft).toMatchObject({
    title: NEW_CHAT_TITLE,
    createdAt: 1234,
    updatedAt: 1234,
    messages: [],
    meta: {},
  });
  expect(draft.id.length).toBeGreaterThan(0);
});

test("derives titles from the first user message or attachment", () => {
  expect(deriveConversationTitle([])).toBe(NEW_CHAT_TITLE);
  expect(deriveConversationTitle([userMessage("u1", "  a cozy   reading nook \n at dusk  ")])).toBe(
    "a cozy reading nook at dusk",
  );
  expect(deriveConversationTitle([userMessage("u1", "x".repeat(80))])).toHaveLength(60);
  expect(
    deriveConversationTitle([
      {
        id: "u1",
        role: "user",
        parts: [{ type: "file", mediaType: "image/png", url: "/api/chat/images/x.png", filename: "cat.png" }],
      },
    ]),
  ).toBe("cat.png");
});

test("loads legacy history, filters invalid conversations and sorts newest first", () => {
  store.clear();
  store.set(
    "artstudio-chat-history-v1",
    JSON.stringify({
      conversations: [
        { id: "bad", messages: "nope" },
        { id: "empty", title: "empty", messages: [], meta: {} },
        conversation("older", 100, [userMessage("u1", "older chat")]),
        conversation("newer", 200, [userMessage("u2", "newer chat")]),
      ],
    }),
  );
  const loaded = loadLegacyHistory();
  expect(loaded.map((item) => item.id)).toEqual(["newer", "older"]);
  expect(loaded[0].title).toBe("newer chat");
});

test("migrates the legacy single transcript and clears both legacy keys", () => {
  store.clear();
  store.set(
    "artstudio-chat-v1",
    JSON.stringify({
      messages: [userMessage("u1", "hello"), assistantMessage("a1", "hi")],
      meta: { a1: { status: "complete" } },
    }),
  );
  const loaded = loadLegacyHistory();
  expect(loaded).toHaveLength(1);
  expect(loaded[0].title).toBe("hello");
  expect(loaded[0].messages).toHaveLength(2);
  clearLegacyHistory();
  expect(store.has("artstudio-chat-v1")).toBe(false);
  expect(store.has("artstudio-chat-history-v1")).toBe(false);
});

test("normalizes streaming message status to stopped", () => {
  expect(
    normalizeChatMeta({
      a1: { status: "streaming" },
      a2: { status: "error", error: "boom" },
    }),
  ).toEqual({
    a1: { status: "stopped" },
    a2: { status: "error", error: "boom" },
  });
});

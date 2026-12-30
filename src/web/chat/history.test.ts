import { afterAll, beforeAll, expect, test } from "bun:test";
import type { UIMessage } from "ai";
import {
  createConversation,
  deriveConversationTitle,
  loadHistory,
  NEW_CHAT_TITLE,
  saveHistory,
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

test("migrates the legacy single transcript into history", () => {
  store.clear();
  store.set(
    "artstudio-chat-v1",
    JSON.stringify({
      messages: [userMessage("u1", "hello"), assistantMessage("a1", "hi")],
      meta: { a1: { status: "complete" } },
    }),
  );
  const history = loadHistory();
  expect(history.conversations).toHaveLength(1);
  expect(history.conversations[0].title).toBe("hello");
  expect(history.conversations[0].messages).toHaveLength(2);
  expect(history.activeId).toBe(history.conversations[0].id);
});

test("saves non-empty conversations sorted by recency and removes legacy storage", () => {
  store.clear();
  store.set("artstudio-chat-v1", "{}");
  const older = conversation("older", 100, [userMessage("u1", "older chat")]);
  const newer = conversation("newer", 200, [userMessage("u2", "newer chat")], {
    a2: { status: "streaming" },
  });
  const empty = createConversation(300);
  saveHistory([older, empty, newer], empty.id);

  expect(store.has("artstudio-chat-v1")).toBe(false);
  const raw = JSON.parse(store.get("artstudio-chat-history-v1") ?? "{}");
  expect(raw.activeId).toBe("newer");
  expect(raw.conversations.map((item: { id: string }) => item.id)).toEqual(["newer", "older"]);
  expect(raw.conversations[0].meta.a2).toEqual({ status: "stopped" });
});

test("restores active conversation and caps stored history", () => {
  store.clear();
  const conversations = Array.from({ length: 35 }, (_, index) =>
    conversation(`chat-${index}`, 1000 + index, [userMessage(`u-${index}`, `chat ${index}`)]),
  );
  saveHistory(conversations, "chat-10");
  const loaded = loadHistory();
  expect(loaded.conversations).toHaveLength(30);
  expect(loaded.conversations[0].id).toBe("chat-34");
  expect(loaded.activeId).toBe("chat-10");
});

test("ignores malformed history entries and falls back to the newest valid one", () => {
  store.clear();
  store.set(
    "artstudio-chat-history-v1",
    JSON.stringify({
      activeId: "missing",
      conversations: [
        { id: "bad", messages: "nope" },
        { id: "empty", title: "empty", messages: [], meta: {} },
        conversation("valid", 500, [userMessage("u1", "valid chat")]),
      ],
    }),
  );
  const loaded = loadHistory();
  expect(loaded.conversations.map((item) => item.id)).toEqual(["valid"]);
  expect(loaded.activeId).toBe("valid");
});

import { expect, test } from "bun:test";
import type { UIMessage } from "ai";
import { parseConversationInput, isValidConversationId } from "./conversations";
import { ChatValidationError } from "./protocol";

const userMessage: UIMessage = {
  id: "u1",
  role: "user",
  parts: [{ type: "text", text: "make a cozy room" }],
};

test("validates conversation ids", () => {
  expect(isValidConversationId("123e4567-e89b-42d3-a456-426614174000")).toBe(true);
  expect(isValidConversationId("chat-abc_1.2")).toBe(true);
  expect(isValidConversationId("../bad")).toBe(false);
  expect(isValidConversationId("")).toBe(false);
});

test("parses and derives a conversation from request input", () => {
  const parsed = parseConversationInput("chat-1", {
    messages: [userMessage],
    meta: { u1: { status: "complete" } },
    createdAt: 100,
    updatedAt: 200,
  });
  expect(parsed).toEqual({
    id: "chat-1",
    title: "make a cozy room",
    createdAt: 100,
    updatedAt: 200,
    messages: [userMessage],
    meta: { u1: { status: "complete" } },
  });
});

test("rejects invalid conversation payloads", () => {
  expect(() => parseConversationInput("../bad", { messages: [userMessage] })).toThrow(
    ChatValidationError,
  );
  expect(() => parseConversationInput("chat-1", { messages: [] })).toThrow(ChatValidationError);
  expect(() => parseConversationInput("chat-1", { messages: "nope" })).toThrow(
    ChatValidationError,
  );
  expect(() => parseConversationInput("chat-1", { messages: [userMessage], meta: [] })).toThrow(
    ChatValidationError,
  );
});

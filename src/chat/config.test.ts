import { afterEach, beforeEach, expect, test } from "bun:test";
import { APICallError } from "ai";
import { createChatModel, getLlmConfig, llmConfigStatus, missingLlmEnv, toSafeChatError } from "./config";

const KEYS = ["LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY"] as const;
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  for (const key of KEYS) delete process.env[key];
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

test("reports missing and invalid LLM env", () => {
  expect(missingLlmEnv()).toEqual(["LLM_BASE_URL", "LLM_MODEL"]);
  expect(getLlmConfig()).toBeNull();
  expect(llmConfigStatus().configured).toBe(false);

  process.env.LLM_BASE_URL = "ftp://example.test/v1";
  process.env.LLM_MODEL = "vision-model";
  expect(missingLlmEnv()).toEqual(["LLM_BASE_URL"]);
  expect(getLlmConfig()).toBeNull();
});

test("normalizes base URL and keeps API key optional", () => {
  process.env.LLM_BASE_URL = "  https://example.test/v1///  ";
  process.env.LLM_MODEL = " vision-model ";
  const config = getLlmConfig();
  expect(config).toEqual({ baseUrl: "https://example.test/v1", model: "vision-model" });

  const status = llmConfigStatus();
  expect(status).toMatchObject({
    configured: true,
    model: "vision-model",
    missing: [],
  });
  expect(JSON.stringify(status)).not.toContain("example.test");

  process.env.LLM_API_KEY = "sk-secret-key";
  expect(getLlmConfig()).toEqual({
    baseUrl: "https://example.test/v1",
    apiKey: "sk-secret-key",
    model: "vision-model",
  });
});

test("creates a provider model without requiring an API key", () => {
  const model = createChatModel({ baseUrl: "http://127.0.0.1:11434/v1", model: "local-model" });
  expect(model.modelId).toBe("local-model");
});

test("maps provider errors to safe messages without secrets or payloads", () => {
  const error = new APICallError({
    message: "bad key sk-secret-key for prompt secret-prompt",
    url: "https://example.test/v1/chat/completions",
    requestBodyValues: { prompt: "secret-prompt", image: "data:image/png;base64,secret" },
    statusCode: 401,
    responseBody: "{\"error\":\"secret-response\"}",
    isRetryable: false,
  });
  const message = toSafeChatError(error);
  expect(message).toBe("Provider request failed (401)");
  expect(message).not.toContain("secret");
  expect(message).not.toContain("sk-");
  expect(toSafeChatError(new DOMException("aborted", "AbortError"))).toBe("Request was cancelled");
  expect(toSafeChatError(new Error("raw secret"))).toBe("Chat request failed");
});

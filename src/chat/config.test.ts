import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APICallError } from "ai";
import { ChatValidationError } from "./protocol";
import {
  ChatProviderError,
  createChatModel,
  getLlmConfig,
  listProviderModels,
  llmConfigStatus,
  parseModelListResponse,
  saveChatConfig,
  toSafeChatError,
} from "./config";

let dir = "";
let path = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "artstudio-chat-config-"));
  path = join(dir, "chat-config.json");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("reports unconfigured and ignores missing or malformed files", () => {
  expect(getLlmConfig(path)).toBeNull();
  expect(llmConfigStatus(path)).toEqual({
    configured: false,
    baseUrl: null,
    model: null,
    hasApiKey: false,
    reasoningEffort: null,
    defaultWorkflow: "qwen-turbo",
  });

  writeFileSync(path, "{not json");
  expect(getLlmConfig(path)).toBeNull();

  writeFileSync(path, JSON.stringify({ baseUrl: "ftp://example.test/v1", model: "vision-model" }));
  expect(getLlmConfig(path)).toBeNull();
});

test("saves normalized provider settings and reports status without the API key", () => {
  const status = saveChatConfig(
    { baseUrl: "  https://example.test/v1///  ", model: " vision-model " },
    path,
  );
  expect(status).toEqual({
    configured: true,
    baseUrl: "https://example.test/v1",
    model: "vision-model",
    hasApiKey: false,
    reasoningEffort: null,
    defaultWorkflow: "qwen-turbo",
  });
  expect(getLlmConfig(path)).toEqual({
    baseUrl: "https://example.test/v1",
    model: "vision-model",
  });

  const withKey = saveChatConfig(
    { baseUrl: "https://example.test/v1", model: "vision-model", apiKey: " sk-secret-key " },
    path,
  );
  expect(withKey.hasApiKey).toBe(true);
  expect(JSON.stringify(withKey)).not.toContain("sk-secret-key");
  expect(getLlmConfig(path)?.apiKey).toBe("sk-secret-key");
});

test("preserves an existing API key unless explicitly cleared", () => {
  saveChatConfig(
    { baseUrl: "https://example.test/v1", model: "vision-model", apiKey: "sk-secret-key" },
    path,
  );
  saveChatConfig({ baseUrl: "http://127.0.0.1:11434/v1", model: "local-model" }, path);
  expect(getLlmConfig(path)).toEqual({
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "local-model",
    apiKey: "sk-secret-key",
  });

  const cleared = saveChatConfig(
    { baseUrl: "http://127.0.0.1:11434/v1", model: "local-model", apiKey: null },
    path,
  );
  expect(cleared.hasApiKey).toBe(false);
  expect(getLlmConfig(path)?.apiKey).toBeUndefined();
});

test("saves, preserves and clears the reasoning effort", () => {
  const saved = saveChatConfig(
    { baseUrl: "https://example.test/v1", model: "vision-model", reasoningEffort: "high" },
    path,
  );
  expect(saved.reasoningEffort).toBe("high");
  expect(getLlmConfig(path)?.reasoningEffort).toBe("high");

  saveChatConfig({ baseUrl: "https://example.test/v1", model: "vision-model" }, path);
  expect(getLlmConfig(path)?.reasoningEffort).toBe("high");

  const cleared = saveChatConfig(
    { baseUrl: "https://example.test/v1", model: "vision-model", reasoningEffort: null },
    path,
  );
  expect(cleared.reasoningEffort).toBeNull();
  expect(getLlmConfig(path)?.reasoningEffort).toBeUndefined();
});

test("rejects invalid provider settings", () => {
  expect(() => saveChatConfig({ baseUrl: "ftp://example.test/v1", model: "m" }, path)).toThrow(
    ChatValidationError,
  );
  expect(() => saveChatConfig({ baseUrl: "https://example.test/v1", model: " " }, path)).toThrow(
    ChatValidationError,
  );
  expect(() => saveChatConfig({ baseUrl: 123, model: "m" }, path)).toThrow(ChatValidationError);
  expect(() => saveChatConfig({ baseUrl: "https://example.test/v1", model: "m", apiKey: 123 }, path)).toThrow(
    ChatValidationError,
  );
  expect(
    () => saveChatConfig({ baseUrl: "https://example.test/v1", model: "m", reasoningEffort: "extreme" }, path),
  ).toThrow(ChatValidationError);
  expect(getLlmConfig(path)).toBeNull();
});

test("parses model lists from OpenAI-compatible and Ollama-style payloads", () => {
  expect(
    parseModelListResponse({
      data: [{ id: "z-model" }, { id: "a-model" }, { id: "a-model" }, { id: " " }],
    }),
  ).toEqual(["a-model", "z-model"]);
  expect(parseModelListResponse({ models: [{ name: "llama3" }, { id: "qwen2" }] })).toEqual([
    "llama3",
    "qwen2",
  ]);
  expect(parseModelListResponse({ data: [] })).toEqual([]);
  expect(() => parseModelListResponse({ error: "nope" })).toThrow(ChatProviderError);
  expect(() => parseModelListResponse({ data: [{ name: "" }] })).toThrow(ChatProviderError);
});

test("fetches the model list and reuses a saved key only for the same base URL", async () => {
  saveChatConfig(
    { baseUrl: "https://example.test/v1", model: "vision-model", apiKey: "sk-secret-key" },
    path,
  );
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return Response.json({ data: [{ id: "b-model" }, { id: "a-model" }] });
  };

  expect(
    await listProviderModels({ baseUrl: "https://example.test/v1/" }, { configPath: path, fetchImpl }),
  ).toEqual(["a-model", "b-model"]);
  expect(calls[0].url).toBe("https://example.test/v1/models");
  expect(calls[0].init?.headers).toEqual({
    Accept: "application/json",
    Authorization: "Bearer sk-secret-key",
  });

  await listProviderModels({ baseUrl: "https://other.test/v1" }, { configPath: path, fetchImpl });
  expect(calls[1].init?.headers).toEqual({ Accept: "application/json" });

  await listProviderModels(
    { baseUrl: "https://example.test/v1", apiKey: null },
    { configPath: path, fetchImpl },
  );
  expect(calls[2].init?.headers).toEqual({ Accept: "application/json" });

  await listProviderModels(
    { baseUrl: "https://example.test/v1", apiKey: " sk-typed " },
    { configPath: path, fetchImpl },
  );
  expect(calls[3].init?.headers).toEqual({
    Accept: "application/json",
    Authorization: "Bearer sk-typed",
  });
});

test("maps provider model list failures to safe errors", async () => {
  const failFetch = async () => new Response("secret body sk-secret-key", { status: 401 });
  await expect(
    listProviderModels(
      { baseUrl: "https://example.test/v1" },
      { configPath: path, fetchImpl: failFetch },
    ),
  ).rejects.toMatchObject({ status: 502, message: "Provider model list failed (401)" });

  const badJsonFetch = async () => new Response("not json", { status: 200 });
  await expect(
    listProviderModels(
      { baseUrl: "https://example.test/v1" },
      { configPath: path, fetchImpl: badJsonFetch },
    ),
  ).rejects.toMatchObject({ status: 502, message: "Provider returned an invalid model list" });

  const networkFetch = async () => {
    throw new Error("connect ECONNREFUSED sk-secret-key");
  };
  await expect(
    listProviderModels(
      { baseUrl: "https://example.test/v1" },
      { configPath: path, fetchImpl: networkFetch },
    ),
  ).rejects.toMatchObject({ status: 502, message: "Could not reach provider" });

  await expect(
    listProviderModels({ baseUrl: "ftp://example.test/v1" }, { configPath: path }),
  ).rejects.toThrow(ChatValidationError);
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

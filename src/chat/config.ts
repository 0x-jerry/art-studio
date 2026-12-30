import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APICallError, InvalidToolInputError } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  ChatValidationError,
  isReasoningEffort,
  type ReasoningEffort,
} from "./protocol";
import { defaultWorkflowId } from "./imageTool";

export type LlmConfig = {
  baseUrl: string;
  apiKey?: string;
  model: string;
  reasoningEffort?: ReasoningEffort;
};

export type ChatConfigStatus = {
  configured: boolean;
  baseUrl: string | null;
  model: string | null;
  hasApiKey: boolean;
  reasoningEffort: ReasoningEffort | null;
  defaultWorkflow: string | null;
};

export class ChatProviderError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const WORKSPACE_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const DEFAULT_CONFIG_PATH = resolve(WORKSPACE_ROOT, "data/chat-config.json");

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function parseStoredConfig(raw: unknown): LlmConfig | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.baseUrl !== "string" || typeof raw.model !== "string") return null;
  const baseUrl = normalizeBaseUrl(raw.baseUrl);
  const model = raw.model.trim();
  if (!isHttpUrl(baseUrl) || !model) return null;
  const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim() : "";
  const reasoningEffort = isReasoningEffort(raw.reasoningEffort) ? raw.reasoningEffort : undefined;
  return {
    baseUrl,
    model,
    ...(apiKey ? { apiKey } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
  };
}

export function getLlmConfig(path = DEFAULT_CONFIG_PATH): LlmConfig | null {
  try {
    return parseStoredConfig(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return null;
  }
}

export function llmConfigStatus(path = DEFAULT_CONFIG_PATH): ChatConfigStatus {
  const config = getLlmConfig(path);
  return {
    configured: Boolean(config),
    baseUrl: config?.baseUrl ?? null,
    model: config?.model ?? null,
    hasApiKey: Boolean(config?.apiKey),
    reasoningEffort: config?.reasoningEffort ?? null,
    defaultWorkflow: defaultWorkflowId(),
  };
}

export function saveChatConfig(body: unknown, path = DEFAULT_CONFIG_PATH): ChatConfigStatus {
  if (!isRecord(body)) {
    throw new ChatValidationError("Request body must be an object");
  }
  if (typeof body.baseUrl !== "string") {
    throw new ChatValidationError("baseUrl is required");
  }
  const baseUrl = normalizeBaseUrl(body.baseUrl);
  if (!isHttpUrl(baseUrl)) {
    throw new ChatValidationError("baseUrl must be an http:// or https:// URL");
  }
  if (typeof body.model !== "string") {
    throw new ChatValidationError("model is required");
  }
  const model = body.model.trim();
  if (!model || model.length > 200) {
    throw new ChatValidationError("model must be a non-empty string up to 200 characters");
  }
  if (body.apiKey !== undefined && body.apiKey !== null && typeof body.apiKey !== "string") {
    throw new ChatValidationError("apiKey must be a string or null");
  }
  if (typeof body.apiKey === "string" && body.apiKey.trim().length > 4096) {
    throw new ChatValidationError("apiKey is too long");
  }
  if (
    body.reasoningEffort !== undefined &&
    body.reasoningEffort !== null &&
    !isReasoningEffort(body.reasoningEffort)
  ) {
    throw new ChatValidationError("reasoningEffort must be none, low, medium, or high");
  }

  const existing = getLlmConfig(path);
  let apiKey = existing?.apiKey;
  if (body.apiKey === null) {
    apiKey = undefined;
  } else if (typeof body.apiKey === "string" && body.apiKey.trim()) {
    apiKey = body.apiKey.trim();
  }
  let reasoningEffort = existing?.reasoningEffort;
  if (body.reasoningEffort === null) {
    reasoningEffort = undefined;
  } else if (isReasoningEffort(body.reasoningEffort)) {
    reasoningEffort = body.reasoningEffort;
  }

  const config: LlmConfig = {
    baseUrl,
    model,
    ...(apiKey ? { apiKey } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
  };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  return llmConfigStatus(path);
}

function readModelListEntries(data: unknown): unknown[] | null {
  if (!isRecord(data)) return null;
  if (Array.isArray(data.data)) return data.data;
  if (Array.isArray(data.models)) return data.models;
  return null;
}

export function parseModelListResponse(data: unknown): string[] {
  const entries = readModelListEntries(data);
  if (!entries) {
    throw new ChatProviderError(502, "Provider returned an invalid model list");
  }
  const ids = new Set<string>();
  for (const entry of entries) {
    if (typeof entry === "string") {
      const id = entry.trim();
      if (id) ids.add(id);
      continue;
    }
    if (!isRecord(entry)) continue;
    const id = typeof entry.id === "string" ? entry.id : typeof entry.name === "string" ? entry.name : null;
    if (id?.trim()) ids.add(id.trim());
  }
  if (entries.length > 0 && ids.size === 0) {
    throw new ChatProviderError(502, "Provider returned an invalid model list");
  }
  return Array.from(ids).sort((left, right) => left.localeCompare(right));
}

export async function listProviderModels(
  body: unknown,
  options: { configPath?: string; fetchImpl?: FetchLike } = {},
): Promise<string[]> {
  if (!isRecord(body)) {
    throw new ChatValidationError("Request body must be an object");
  }
  if (typeof body.baseUrl !== "string") {
    throw new ChatValidationError("baseUrl is required");
  }
  const baseUrl = normalizeBaseUrl(body.baseUrl);
  if (!isHttpUrl(baseUrl)) {
    throw new ChatValidationError("baseUrl must be an http:// or https:// URL");
  }
  if (body.apiKey !== undefined && body.apiKey !== null && typeof body.apiKey !== "string") {
    throw new ChatValidationError("apiKey must be a string or null");
  }
  if (typeof body.apiKey === "string" && body.apiKey.trim().length > 4096) {
    throw new ChatValidationError("apiKey is too long");
  }

  const saved = getLlmConfig(options.configPath);
  let apiKey: string | undefined;
  if (body.apiKey === null) {
    apiKey = undefined;
  } else if (typeof body.apiKey === "string" && body.apiKey.trim()) {
    apiKey = body.apiKey.trim();
  } else if (saved && saved.baseUrl === baseUrl) {
    apiKey = saved.apiKey;
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  let response: Response;
  try {
    response = await (options.fetchImpl ?? fetch)(`${baseUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new ChatProviderError(504, "Provider model list timed out");
    }
    throw new ChatProviderError(502, "Could not reach provider");
  }
  if (!response.ok) {
    throw new ChatProviderError(502, `Provider model list failed (${response.status})`);
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new ChatProviderError(502, "Provider returned an invalid model list");
  }
  return parseModelListResponse(data);
}

export function createChatModel(config: LlmConfig) {
  const provider = createOpenAICompatible({
    name: "artstudio-chat",
    baseURL: config.baseUrl,
    supportsMultiPartToolContent: true,
    ...(config.apiKey ? { apiKey: config.apiKey } : {}),
  });
  return provider(config.model);
}

export function toSafeChatError(error: unknown): string {
  if (error instanceof InvalidToolInputError) {
    return "Invalid tool input";
  }
  if (error instanceof APICallError) {
    const status = error.statusCode;
    return status ? `Provider request failed (${status})` : "Provider request failed";
  }
  if (error instanceof Error && error.name === "AbortError") {
    return "Request was cancelled";
  }
  return "Chat request failed";
}

import { APICallError, InvalidToolInputError } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { env } from "../env";
import { defaultWorkflowId } from "./imageTool";

export type LlmConfig = {
  baseUrl: string;
  apiKey?: string;
  model: string;
};

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function missingLlmEnv(): string[] {
  const missing: string[] = [];
  if (!env.LLM_BASE_URL || !isHttpUrl(env.LLM_BASE_URL)) missing.push("LLM_BASE_URL");
  if (!env.LLM_MODEL) missing.push("LLM_MODEL");
  return missing;
}

export function getLlmConfig(): LlmConfig | null {
  if (missingLlmEnv().length > 0) return null;
  return {
    baseUrl: env.LLM_BASE_URL,
    ...(env.LLM_API_KEY ? { apiKey: env.LLM_API_KEY } : {}),
    model: env.LLM_MODEL,
  };
}

export function llmConfigStatus() {
  const config = getLlmConfig();
  return {
    configured: Boolean(config),
    model: config?.model ?? (env.LLM_MODEL || null),
    defaultWorkflow: defaultWorkflowId(),
    missing: missingLlmEnv(),
  };
}

export function createChatModel(config: LlmConfig) {
  const provider = createOpenAICompatible({
    name: "artstudio-chat",
    baseURL: config.baseUrl,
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

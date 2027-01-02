import { generateText } from "ai";
import {
  createChatModel,
  getLlmConfig,
  toSafeChatError,
  type LlmConfig,
} from "../chat/config";
import type { ReasoningEffort } from "../chat/protocol";
import {
  isSketchAspectRatio,
  isSketchWorkflow,
  MAX_SKETCH_DESCRIPTION,
  SketchValidationError,
  sketchAspectRatioDimensions,
  type SketchAspectRatio,
  type SketchWorkflowId,
} from "./projects";

export const MAX_OPTIMIZED_PROMPT = 4000;
export const MAX_OPTIMIZATION_DIRECTION = 2000;
const MAX_SKETCH_BYTES = 20 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
const PNG_DATA_URL = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/i;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export class PromptOptimizerError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type PromptOptimizeInput = {
  description: string;
  workflow?: SketchWorkflowId;
  sketch?: string;
  direction?: string;
  aspect_ratio?: SketchAspectRatio;
};

export type PromptGenerateFn = (options: {
  model: ReturnType<typeof createChatModel>;
  system: string;
  prompt: string;
  sketch?: string;
  abortSignal: AbortSignal;
  maxOutputTokens: number;
  reasoning?: ReasoningEffort;
}) => Promise<{ text: string }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasPngSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((value, index) => bytes[index] === value)
  );
}

function normalizeSketchDataUrl(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new SketchValidationError("sketch must be a PNG data URL");
  }
  const match = PNG_DATA_URL.exec(value);
  if (!match) {
    throw new SketchValidationError("sketch must be a PNG base64 data URL");
  }
  const base64 = match[1].replace(/\s/g, "");
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length === 0) throw new SketchValidationError("sketch data is empty");
  if (bytes.length > MAX_SKETCH_BYTES) {
    throw new SketchValidationError("sketch must be at most 20 MB");
  }
  if (!hasPngSignature(bytes)) {
    throw new SketchValidationError("sketch data is not a valid PNG");
  }
  return `data:image/png;base64,${base64}`;
}

export function validatePromptOptimizeInput(body: unknown): PromptOptimizeInput {
  if (!isRecord(body)) throw new SketchValidationError("Request body must be a JSON object");
  if (typeof body.description !== "string") {
    throw new SketchValidationError("description must be a string");
  }
  const description = body.description.trim();
  if (!description) throw new SketchValidationError("description is required");
  if (description.length > MAX_SKETCH_DESCRIPTION) {
    throw new SketchValidationError(
      `description must be at most ${MAX_SKETCH_DESCRIPTION} characters`,
    );
  }
  if (body.workflow !== undefined && !isSketchWorkflow(body.workflow)) {
    throw new SketchValidationError("workflow must be dreamlite2 or dreamlite2-mobile");
  }
  const sketch = normalizeSketchDataUrl(body.sketch);
  if (body.aspect_ratio !== undefined && !isSketchAspectRatio(body.aspect_ratio)) {
    throw new SketchValidationError("aspect_ratio must be a supported aspect ratio");
  }
  let direction: string | undefined;
  if (body.direction !== undefined && body.direction !== null) {
    if (typeof body.direction !== "string") {
      throw new SketchValidationError("direction must be a string");
    }
    direction = body.direction.trim() || undefined;
    if (direction && direction.length > MAX_OPTIMIZATION_DIRECTION) {
      throw new SketchValidationError(
        `direction must be at most ${MAX_OPTIMIZATION_DIRECTION} characters`,
      );
    }
  }
  return {
    description,
    ...(isSketchWorkflow(body.workflow) ? { workflow: body.workflow } : {}),
    ...(sketch ? { sketch } : {}),
    ...(direction ? { direction } : {}),
    ...(isSketchAspectRatio(body.aspect_ratio) ? { aspect_ratio: body.aspect_ratio } : {}),
  };
}

export function buildOptimizationSystemPrompt(
  workflow?: SketchWorkflowId,
  direction?: string,
  aspectRatio?: SketchAspectRatio,
): string {
  const model = workflow === "dreamlite2-mobile" ? "DreamLite2 Mobile" : "DreamLite2";
  return [
    `You rewrite a user's rough idea into one detailed image-generation prompt for ${model}.`,
    "The user may attach a hand-drawn sketch image together with the rough description. When a sketch is provided, inspect it and preserve its subject, composition, pose, shapes, and layout; use the description to clarify details.",
    "The generated image will be made from the sketch, so do not invent unrelated subjects or change the composition.",
    "Add useful visual details such as materials, colors, lighting, style, background, and quality cues, but do not invent unrelated subjects or change the aspect ratio.",
    ...(direction
      ? [
          `The user also gave this optimization direction; follow it unless it conflicts with the rules above: ${direction}`,
        ]
      : []),
    ...(aspectRatio
      ? [
          `The target image aspect ratio is ${aspectRatio}. Keep that aspect ratio and composition in the optimized prompt and mention the aspect ratio in the description.`,
        ]
      : []),
    "Reply with only the prompt text. Do not use Markdown, code fences, quotes, labels, or explanations.",
    "Write in the same language as the user's description unless the description explicitly asks for another language.",
    "Keep the result concise and under about 2000 characters.",
  ].join("\n");
}

export function normalizeOptimizedPrompt(raw: string): string {
  let text = raw.trim();
  const fence = /^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```$/;
  const match = fence.exec(text);
  if (match) text = match[1].trim();
  if (!text) throw new PromptOptimizerError(502, "LLM returned an empty prompt");
  if (text.length > MAX_OPTIMIZED_PROMPT) {
    throw new PromptOptimizerError(502, "LLM returned an overly long prompt");
  }
  return text;
}

function base64FromDataUrl(dataUrl: string): string {
  const index = dataUrl.indexOf(",");
  return index >= 0 ? dataUrl.slice(index + 1) : dataUrl;
}

const defaultGenerate: PromptGenerateFn = (options) => {
  const content: Array<
    | { type: "text"; text: string }
    | {
        type: "file";
        mediaType: "image/png";
        data: { type: "data"; data: Uint8Array };
      }
  > = [{ type: "text", text: options.prompt }];
  if (options.sketch) {
    content.push({
      type: "file",
      mediaType: "image/png",
      data: {
        type: "data",
        data: new Uint8Array(Buffer.from(base64FromDataUrl(options.sketch), "base64")),
      },
    });
  }
  return generateText({
    model: options.model,
    system: options.system,
    messages: [{ role: "user", content }],
    abortSignal: options.abortSignal,
    maxOutputTokens: options.maxOutputTokens,
    ...(options.reasoning ? { reasoning: options.reasoning } : {}),
  } as Parameters<typeof generateText>[0]);
};

export async function optimizeSketchPrompt(
  body: unknown,
  options: {
    configPath?: string;
    generate?: PromptGenerateFn;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {},
): Promise<{ prompt: string }> {
  const input = validatePromptOptimizeInput(body);
  const config = getLlmConfig(options.configPath);
  if (!config) {
    throw new PromptOptimizerError(
      503,
      "LLM is not configured. Open Settings to configure a model.",
    );
  }
  const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const generate = options.generate ?? defaultGenerate;
  let text: string;
  try {
    const aspectRatioText = input.aspect_ratio
      ? (() => {
          const { width, height } = sketchAspectRatioDimensions(input.aspect_ratio);
          return `\n\nImage aspect ratio: ${input.aspect_ratio} (${width}×${height})`;
        })()
      : "";
    const result = await generate({
      model: createChatModel(config),
      system: buildOptimizationSystemPrompt(input.workflow, input.direction, input.aspect_ratio),
      prompt: `${input.description}${aspectRatioText}`,
      ...(input.sketch ? { sketch: input.sketch } : {}),
      abortSignal: signal,
      maxOutputTokens: 1200,
      ...(config.reasoningEffort ? { reasoning: config.reasoningEffort } : {}),
    });
    text = result.text;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError")
    ) {
      throw new PromptOptimizerError(504, "Prompt optimization timed out");
    }
    const safe = toSafeChatError(error);
    throw new PromptOptimizerError(
      502,
      safe === "Chat request failed" ? "Prompt optimization failed" : safe,
    );
  }
  return { prompt: normalizeOptimizedPrompt(text) };
}

export type { LlmConfig };

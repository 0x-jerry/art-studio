import { tool } from "ai";
import { z } from "zod";
import type { Generation } from "../db/types";
import type { GenerateInput } from "../types";
import { listWorkflows } from "../workflows";
import { MAX_GENERATIONS_PER_TURN, MAX_TOOL_BATCH_SIZE } from "./protocol";

type WorkflowSummary = ReturnType<typeof listWorkflows>[number];

export type ImageToolAttachment = { dataUrl: string; mime: string; size: number; isMask?: boolean };

export type GenerationLimiter = {
  tryReserve: () => boolean;
  release: () => void;
};

export type ImageToolContext = {
  attachments: Map<string, ImageToolAttachment>;
  limiter: GenerationLimiter;
  getGeneration?: (id: string) => Generation | undefined | Promise<Generation | undefined>;
  pollIntervalMs?: number;
};

const GENERATION_POLL_INTERVAL_MS = 1000;

export type SubmitGeneration = (input: GenerateInput) => Promise<Generation>;

export function createGenerationLimiter(limit = MAX_GENERATIONS_PER_TURN): GenerationLimiter {
  let reserved = 0;
  return {
    tryReserve() {
      if (reserved >= limit) return false;
      reserved++;
      return true;
    },
    release() {
      if (reserved > 0) reserved--;
    },
  };
}

export function imageWorkflows(): WorkflowSummary[] {
  return listWorkflows().filter(
    (workflow) =>
      workflow.tags.includes("t2i") &&
      !workflow.tags.includes("t2v") &&
      !workflow.tags.includes("i2v"),
  );
}

export function editWorkflows(): WorkflowSummary[] {
  return imageWorkflows().filter(
    (workflow) => workflow.tags.includes("i2i") && workflow.max_input_images > 0,
  );
}

export function defaultWorkflowId(): string | null {
  const workflows = imageWorkflows();
  if (workflows.length === 0) return null;
  return workflows.find((workflow) => workflow.id === "qwen-turbo")?.id ?? workflows[0].id;
}

export const imageToolInputSchema = z.object({
  prompt: z.string().trim().min(1).max(10_000),
  workflow: z.string().min(1).max(100).optional(),
  negative_prompt: z.string().max(4_000).optional(),
  width: z
    .number()
    .int()
    .min(16)
    .max(4096)
    .refine((value) => value % 16 === 0, "width must be a multiple of 16")
    .optional(),
  height: z
    .number()
    .int()
    .min(16)
    .max(4096)
    .refine((value) => value % 16 === 0, "height must be a multiple of 16")
    .optional(),
  steps: z.number().int().min(1).max(100).optional(),
  seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  batch_size: z.number().int().min(1).max(MAX_TOOL_BATCH_SIZE).optional(),
  cfg: z.number().min(0).max(20).optional(),
  resolution: z
    .number()
    .int()
    .min(0)
    .max(2048)
    .refine((value) => value === 0 || value % 32 === 0, "resolution must be 0 or a multiple of 32")
    .optional(),
  denoise: z.number().min(0.01).max(1).optional(),
  steppe_scale: z.union([z.literal(1), z.literal(2), z.literal(4)]).optional(),
  input_image_ids: z.array(z.string()).max(4).optional(),
  mask_image_id: z.string().min(1).max(200).optional(),
});

export const IMAGE_TOOL_DESCRIPTION =
  "Generate an image or reference-based image edit, waiting until the generation finishes. Returns the final generation id and status. Use workflow ids from the available workflows in the conversation. Pass input_image_ids only with attachment ids listed in the conversation as [Attached image id: ...]; those images are sent as input_images. Use an i2i workflow when supplying input_image_ids. Pass a mask attachment listed as [Mask image id: ...] as mask_image_id together with the source in input_image_ids; never put the mask id in input_image_ids, choose a workflow with supports_mask true, and never combine a mask with steppe_scale 2 or 4. denoise is ignored by reference-edit workflows and mask edits. Set steppe_scale to 2 or 4 to upscale the result with Steppe on workflows that list steppe_scales; 1 or omitted is off.";

type ToolInput = z.infer<typeof imageToolInputSchema>;

export type ImageToolResult =
  | {
      ok: true;
      generation_id: string;
      status: Generation["status"];
      workflow: string;
      seed: number;
      params: Record<string, unknown>;
      message: string;
    }
  | { ok: false; error: string };

function summarizeParams(params: Generation["params"]): Record<string, unknown> {
  return {
    width: params.width,
    height: params.height,
    steps: params.steps,
    batch_size: params.batch_size,
    ...(params.cfg !== undefined ? { cfg: params.cfg } : {}),
    ...(params.resolution !== undefined ? { resolution: params.resolution } : {}),
    ...(params.denoise !== undefined ? { denoise: params.denoise } : {}),
    ...(params.steppe_scale !== undefined ? { steppe_scale: params.steppe_scale } : {}),
  };
}

async function resolveSubmit(submit?: SubmitGeneration): Promise<SubmitGeneration> {
  if (submit) return submit;
  const { submitGeneration } = await import("../generations");
  return submitGeneration;
}

async function defaultGetGeneration(id: string): Promise<Generation | undefined> {
  const { getGeneration } = await import("../db");
  return getGeneration(id);
}

async function waitForGeneration(
  generation: Generation,
  context: ImageToolContext,
  signal?: AbortSignal,
): Promise<Generation | "aborted" | null> {
  const getGeneration = context.getGeneration ?? defaultGetGeneration;
  const interval = context.pollIntervalMs ?? GENERATION_POLL_INTERVAL_MS;
  let current = generation;
  while (current.status === "queued" || current.status === "running") {
    if (signal?.aborted) return "aborted";
    await Bun.sleep(interval);
    if (signal?.aborted) return "aborted";
    const next = await getGeneration(generation.id);
    if (!next) return null;
    current = next;
  }
  return current;
}

function successResult(generation: Generation, message: string): ImageToolResult {
  return {
    ok: true,
    generation_id: generation.id,
    status: generation.status,
    workflow: generation.workflow,
    seed: generation.seed,
    params: summarizeParams(generation.params),
    message,
  };
}

export async function* streamImageTool(
  rawArgs: unknown,
  context: ImageToolContext,
  submit?: SubmitGeneration,
  signal?: AbortSignal,
): AsyncGenerator<ImageToolResult> {
  const parsed = imageToolInputSchema.safeParse(rawArgs);
  if (!parsed.success) {
    yield { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid tool arguments" };
    return;
  }
  const args: ToolInput = parsed.data;
  const workflowId = args.workflow ?? defaultWorkflowId();
  if (!workflowId) {
    yield { ok: false, error: "No image workflow is available" };
    return;
  }
  const workflow = imageWorkflows().find((item) => item.id === workflowId);
  if (!workflow) {
    yield { ok: false, error: `Unknown image workflow: ${workflowId}` };
    return;
  }

  const inputIds = args.input_image_ids ?? [];
  let inputImages: string[] | undefined;
  if (inputIds.length > 0) {
    if (new Set(inputIds).size !== inputIds.length) {
      yield { ok: false, error: "input_image_ids must not contain duplicates" };
      return;
    }
    const missing = inputIds.find((id) => !context.attachments.has(id));
    if (missing) {
      yield { ok: false, error: `Unknown attachment id: ${missing}` };
      return;
    }
    if (!editWorkflows().some((item) => item.id === workflow.id)) {
      yield { ok: false, error: `Workflow ${workflow.id} does not accept input images` };
      return;
    }
    if (inputIds.length > workflow.max_input_images) {
      yield {
        ok: false,
        error: `Workflow ${workflow.id} supports at most ${workflow.max_input_images} input image(s)`,
      };
      return;
    }
    inputImages = inputIds.map((id) => context.attachments.get(id)!.dataUrl);
  }

  const maskId = args.mask_image_id;
  let maskAttachment: ImageToolAttachment | undefined;
  if (maskId !== undefined) {
    if (!workflow.supports_mask) {
      yield { ok: false, error: `Workflow ${workflow.id} does not support mask edits` };
      return;
    }
    if (inputIds.length === 0) {
      yield { ok: false, error: "mask_image_id requires at least one source in input_image_ids" };
      return;
    }
    if (inputIds.includes(maskId)) {
      yield { ok: false, error: "mask_image_id must not also appear in input_image_ids" };
      return;
    }
    maskAttachment = context.attachments.get(maskId);
    if (!maskAttachment) {
      yield { ok: false, error: `Unknown mask attachment id: ${maskId}` };
      return;
    }
    if (!maskAttachment.isMask) {
      yield { ok: false, error: `Attachment ${maskId} is not marked as a mask` };
      return;
    }
    if (maskAttachment.mime !== "image/png") {
      yield { ok: false, error: "mask_image_id must reference a PNG image" };
      return;
    }
  }

  const markedMaskSource = inputIds.find((id) => context.attachments.get(id)?.isMask);
  if (markedMaskSource) {
    yield {
      ok: false,
      error:
        markedMaskSource === maskId
          ? "mask_image_id must not also appear in input_image_ids"
          : `Attachment ${markedMaskSource} is marked as a mask and cannot be used in input_image_ids`,
    };
    return;
  }

  if (args.steppe_scale !== undefined && args.steppe_scale > 1 && workflow.steppe_scales.length === 0) {
    yield { ok: false, error: `Workflow ${workflow.id} does not support steppe_scale` };
    return;
  }
  if (maskId !== undefined && args.steppe_scale !== undefined && args.steppe_scale > 1) {
    yield { ok: false, error: "Mask edits cannot be combined with steppe_scale above 1" };
    return;
  }

  if (!context.limiter.tryReserve()) {
    yield { ok: false, error: "Generation limit reached for this turn" };
    return;
  }

  const input: GenerateInput = {
    prompt: args.prompt,
    workflow: workflow.id,
    ...(args.negative_prompt !== undefined ? { negative_prompt: args.negative_prompt } : {}),
    ...(args.width !== undefined ? { width: args.width } : {}),
    ...(args.height !== undefined ? { height: args.height } : {}),
    ...(args.steps !== undefined ? { steps: args.steps } : {}),
    ...(args.seed !== undefined ? { seed: args.seed } : {}),
    ...(args.batch_size !== undefined ? { batch_size: args.batch_size } : {}),
    ...(args.cfg !== undefined ? { cfg: args.cfg } : {}),
    ...(args.resolution !== undefined ? { resolution: args.resolution } : {}),
    ...(args.steppe_scale !== undefined ? { steppe_scale: args.steppe_scale } : {}),
    ...(inputImages
      ? {
          input_images: inputImages,
          ...(args.denoise !== undefined ? { denoise: args.denoise } : {}),
        }
      : {}),
    ...(maskAttachment ? { mask_image: maskAttachment.dataUrl } : {}),
  };

  let submitted: Generation;
  try {
    submitted = await (await resolveSubmit(submit))(input);
  } catch (error) {
    context.limiter.release();
    yield {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to queue generation",
    };
    return;
  }

  yield successResult(submitted, "Image generation is running.");
  let settled: Generation | "aborted" | null;
  try {
    settled = await waitForGeneration(submitted, context, signal);
  } catch (error) {
    context.limiter.release();
    yield {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to wait for the generation",
    };
    return;
  }
  if (settled === "aborted") {
    context.limiter.release();
    yield { ok: false, error: "Stopped while waiting for the generation to finish" };
    return;
  }
  if (!settled) {
    context.limiter.release();
    yield { ok: false, error: `Generation ${submitted.id} was not found while waiting` };
    return;
  }
  if (settled.status === "failed") {
    context.limiter.release();
    yield {
      ok: false,
      error: settled.error ? `Generation failed: ${settled.error}`.slice(0, 2000) : "Generation failed",
    };
    return;
  }
  yield successResult(
    settled,
    `Generation completed with ${settled.images.length} image(s). Use read_image to inspect the result.`,
  );
}

export async function executeImageTool(
  rawArgs: unknown,
  context: ImageToolContext,
  submit?: SubmitGeneration,
  signal?: AbortSignal,
): Promise<ImageToolResult> {
  let result: ImageToolResult | undefined;
  for await (const output of streamImageTool(rawArgs, context, submit, signal)) {
    result = output;
  }
  return result!;
}

export function createImageTool(context: ImageToolContext, submit?: SubmitGeneration) {
  return tool({
    description: IMAGE_TOOL_DESCRIPTION,
    inputSchema: imageToolInputSchema,
    execute: (input, options) => streamImageTool(input, context, submit, options?.abortSignal),
  });
}

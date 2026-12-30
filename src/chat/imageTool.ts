import { tool } from "ai";
import { z } from "zod";
import type { Generation } from "../db/types";
import type { GenerateInput } from "../types";
import { listWorkflows } from "../workflows";
import { MAX_GENERATIONS_PER_TURN, MAX_TOOL_BATCH_SIZE } from "./protocol";

type WorkflowSummary = ReturnType<typeof listWorkflows>[number];

export type ImageToolAttachment = { dataUrl: string; mime: string; size: number };

export type GenerationLimiter = {
  tryReserve: () => boolean;
  release: () => void;
};

export type ImageToolContext = {
  attachments: Map<string, ImageToolAttachment>;
  limiter: GenerationLimiter;
};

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
  input_image_ids: z.array(z.string()).max(4).optional(),
});

export const IMAGE_TOOL_DESCRIPTION =
  "Queue an image generation or reference-based image edit. Returns immediately with a generation id; it does not wait for ComfyUI to finish. Use workflow ids from the available workflows in the conversation. Pass input_image_ids only with attachment ids listed in the conversation; those images are sent as input_images. Use an i2i workflow when supplying input_image_ids. denoise is ignored by reference-edit workflows.";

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
  };
}

async function resolveSubmit(submit?: SubmitGeneration): Promise<SubmitGeneration> {
  if (submit) return submit;
  const { submitGeneration } = await import("../generations");
  return submitGeneration;
}

export async function executeImageTool(
  rawArgs: unknown,
  context: ImageToolContext,
  submit?: SubmitGeneration,
): Promise<ImageToolResult> {
  const parsed = imageToolInputSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid tool arguments" };
  }
  const args: ToolInput = parsed.data;
  const workflowId = args.workflow ?? defaultWorkflowId();
  if (!workflowId) {
    return { ok: false, error: "No image workflow is available" };
  }
  const workflow = imageWorkflows().find((item) => item.id === workflowId);
  if (!workflow) {
    return { ok: false, error: `Unknown image workflow: ${workflowId}` };
  }

  const inputIds = args.input_image_ids ?? [];
  let inputImages: string[] | undefined;
  if (inputIds.length > 0) {
    if (new Set(inputIds).size !== inputIds.length) {
      return { ok: false, error: "input_image_ids must not contain duplicates" };
    }
    const missing = inputIds.find((id) => !context.attachments.has(id));
    if (missing) {
      return { ok: false, error: `Unknown attachment id: ${missing}` };
    }
    if (!editWorkflows().some((item) => item.id === workflow.id)) {
      return { ok: false, error: `Workflow ${workflow.id} does not accept input images` };
    }
    if (inputIds.length > workflow.max_input_images) {
      return {
        ok: false,
        error: `Workflow ${workflow.id} supports at most ${workflow.max_input_images} input image(s)`,
      };
    }
    inputImages = inputIds.map((id) => context.attachments.get(id)!.dataUrl);
  }

  if (!context.limiter.tryReserve()) {
    return { ok: false, error: "Generation limit reached for this turn" };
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
    ...(inputImages
      ? {
          input_images: inputImages,
          ...(args.denoise !== undefined ? { denoise: args.denoise } : {}),
        }
      : {}),
  };

  try {
    const generation = await (await resolveSubmit(submit))(input);
    return {
      ok: true,
      generation_id: generation.id,
      status: generation.status,
      workflow: generation.workflow,
      seed: generation.seed,
      params: summarizeParams(generation.params),
      message: "Generation queued. The UI will display the result when it completes.",
    };
  } catch (error) {
    context.limiter.release();
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to queue generation",
    };
  }
}

export function createImageTool(context: ImageToolContext, submit?: SubmitGeneration) {
  return tool({
    description: IMAGE_TOOL_DESCRIPTION,
    inputSchema: imageToolInputSchema,
    execute: async (input) => executeImageTool(input, context, submit),
  });
}

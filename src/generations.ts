import { beginComfyWork, endComfyWork, noteComfyActivity } from "./comfyui/idle";
import { ComfyUIError, queuePrompt, uploadComfyImage, waitForPrompt, type ComfyGraph, type ComfyImage } from "./comfyui/client";
import { startComfyProgress } from "./comfyui/progress";
import { ensureComfyRunning } from "./comfyui/server";
import {
  getSketchProject,
  historyGenerationStore,
  sketchGenerationStore,
  type Generation,
  type GenerationParams,
  type GenerationStore,
} from "./db";
import type { GenerationCreateInput } from "./db/generationStore";
import { parseMaskDataUrl } from "./maskImage";
import { getWorkflow } from "./workflows";
import { batchSeeds, normalizeInput, resolveParams, ValidationError } from "./workflows/params";
import { isSketchWorkflow, SketchConflictError } from "./sketch/projects";
import type { GenerateInput } from "./types";
import type { GenerateParams, WorkflowPreset } from "./workflows/types";

type ProgressTarget = {
  jobId: string;
  store: GenerationStore;
  graph: ComfyGraph;
  index: number;
  total: number;
  value: number;
  max: number;
};

const progressTargets = new Map<string, ProgressTarget>();

startComfyProgress((state) => {
  const target = progressTargets.get(state.prompt_id);
  if (!target) return;

  const nodes = Object.values(state.nodes).filter((node) => node.max > 0);
  if (nodes.length === 0) return;

  const sampler = nodes.find((node) => {
    const type = target.graph[node.node_id]?.class_type;
    return (
      type === "KSampler" ||
      type === "SamplerCustomAdvanced" ||
      type === "DreamLite2Generate" ||
      type === "DreamLite2Edit"
    );
  });
  const batchPrefix = target.total > 1 ? `Batch ${target.index + 1}/${target.total} · ` : "";

  if (sampler) {
    const max = Math.max(0, Number(sampler.max) || 0);
    const value = Math.min(Math.max(0, Number(sampler.value) || 0), max);
    const running = nodes.find((node) => node.state === "running" && node.node_id !== sampler.node_id);
    const nodeLabel = running
      ? target.graph[running.node_id]?.class_type ?? running.node_id
      : target.graph[sampler.node_id]?.class_type ?? sampler.node_id;
    noteComfyActivity();
    if (target.total === 1) {
      target.value = value;
      target.max = max;
      target.store.updateGenerationProgress(target.jobId, value, max, nodeLabel);
    } else {
      const aggregate = target.index + (max > 0 ? value / max : 0);
      target.value = aggregate;
      target.max = target.total;
      target.store.updateGenerationProgress(
        target.jobId,
        aggregate,
        target.total,
        `${batchPrefix}${nodeLabel}`,
      );
    }
    return;
  }

  const running = nodes.find((node) => node.state === "running");
  if (running) {
    const nodeLabel = target.graph[running.node_id]?.class_type ?? running.node_id;
    noteComfyActivity();
    target.store.updateGenerationProgress(
      target.jobId,
      target.value,
      target.max,
      target.total > 1 ? `${batchPrefix}${nodeLabel}` : nodeLabel,
    );
  }
});

function toStoredParams(params: GenerateParams): GenerationParams {
  return {
    width: params.width,
    height: params.height,
    steps: params.steps,
    batch_size: params.batchSize,
    filename_prefix: params.filenamePrefix,
    ...(params.cfg !== undefined ? { cfg: params.cfg } : {}),
    ...(params.resolution !== undefined ? { resolution: params.resolution } : {}),
    ...(params.length !== undefined ? { length: params.length } : {}),
    ...(params.fps !== undefined ? { fps: params.fps } : {}),
    ...(params.steppeScale !== undefined ? { steppe_scale: params.steppeScale } : {}),
    ...(params.inputImages !== undefined ? { input_images: params.inputImages } : {}),
    ...(params.maskImage !== undefined ? { mask_image: params.maskImage } : {}),
    ...(params.denoise !== undefined ? { denoise: params.denoise } : {}),
  };
}

function isoFromMs(value: number | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function formatError(error: unknown): string {
  if (error instanceof ComfyUIError) {
    return error.details
      ? `${error.message}: ${JSON.stringify(error.details).slice(0, 2000)}`
      : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

async function runGeneration(
  id: string,
  preset: WorkflowPreset,
  params: GenerateParams,
  store: GenerationStore,
): Promise<void> {
  let currentIndex = 0;
  let currentSeed = params.seed;
  const { batchSize: total, ...buildParams } = params;
  const seeds = batchSeeds(params.seed, total);
  const images: ComfyImage[] = [];
  const queued: { promptId: string; index: number; seed: number }[] = [];
  let startedAt: string | null = null;
  let completedAt: string | null = null;

  beginComfyWork();
  try {
    await ensureComfyRunning();
    for (let index = 0; index < seeds.length; index++) {
      if (!store.getGeneration(id)) return;
      currentIndex = index;
      currentSeed = seeds[index];
      const graph = preset.build({ ...buildParams, seed: currentSeed });
      const promptId = await queuePrompt(graph);
      queued.push({ promptId, index, seed: currentSeed });
      progressTargets.set(promptId, {
        jobId: id,
        store,
        graph,
        index,
        total,
        value: total > 1 ? index : 0,
        max: total > 1 ? total : 0,
      });
      store.setGenerationPromptId(id, promptId);
    }

    for (const item of queued) {
      if (!store.getGeneration(id)) return;
      currentIndex = item.index;
      currentSeed = item.seed;
      const result = await waitForPrompt(item.promptId, {
        onStatus: (status) => {
          if (status === "in_progress") store.markGenerationStarted(id);
        },
      });
      const itemImages = result.images.map((image) => ({ ...image, seed: currentSeed }));
      images.push(...itemImages);
      store.appendGenerationImages(id, itemImages);
      if (startedAt === null) startedAt = isoFromMs(result.executionStartTime);
      const itemCompletedAt = isoFromMs(result.executionEndTime);
      if (itemCompletedAt !== null) completedAt = itemCompletedAt;
      progressTargets.delete(item.promptId);
    }
    store.completeGeneration(id, images, { startedAt, completedAt });
  } catch (error) {
    const message = formatError(error);
    store.failGeneration(
      id,
      total > 1 ? `Batch item ${currentIndex + 1}/${total} (seed ${currentSeed}) failed: ${message}` : message,
    );
  } finally {
    endComfyWork();
    for (const item of queued) progressTargets.delete(item.promptId);
  }
}

export type GenerationMeta = {
  projectId: string;
  projectRevision: number;
};

export function enqueueGeneration(
  preset: WorkflowPreset,
  params: GenerateParams,
  store: GenerationStore = historyGenerationStore,
  meta?: GenerationMeta,
): Generation {
  noteComfyActivity();
  const input: GenerationCreateInput = {
    id: crypto.randomUUID(),
    workflow: preset.id,
    prompt: params.prompt,
    negativePrompt: params.negativePrompt,
    params: toStoredParams(params),
    seed: params.seed,
    ...(meta ? { projectId: meta.projectId, projectRevision: meta.projectRevision } : {}),
  };
  const generation = store.createGeneration(input);

  void runGeneration(generation.id, preset, params, store);

  return generation;
}

export async function submitGeneration(
  input: GenerateInput,
  store: GenerationStore = historyGenerationStore,
  meta?: GenerationMeta,
): Promise<Generation> {
  const workflowId = input.workflow;
  if (typeof workflowId !== "string" || workflowId.length === 0) {
    throw new ValidationError("workflow is required");
  }

  const preset = getWorkflow(workflowId);
  if (!preset) {
    throw new ValidationError(`Unknown workflow: ${workflowId}`);
  }

  let params = resolveParams(preset, normalizeInput(input));

  try {
    await ensureComfyRunning();
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "Failed to start ComfyUI");
  }

  if (params.inputImages !== undefined || params.maskImage !== undefined) {
    try {
      const inputImages = params.inputImages
        ? await Promise.all(params.inputImages.map((image) => resolveInputImage(image)))
        : undefined;
      const maskImage = params.maskImage ? await resolveMaskImage(params.maskImage) : undefined;
      params = {
        ...params,
        ...(inputImages !== undefined ? { inputImages } : {}),
        ...(maskImage !== undefined ? { maskImage } : {}),
      };
    } catch (error) {
      if (error instanceof ValidationError) throw error;
      throw new Error(error instanceof Error ? error.message : "Failed to prepare input image");
    }
  }

  return enqueueGeneration(preset, params, store, meta);
}

export async function submitSketchGeneration(
  input: GenerateInput & { project_id?: unknown; project_revision?: unknown },
): Promise<Generation> {
  if (!isSketchWorkflow(input.workflow)) {
    throw new ValidationError("Sketch generation only supports dreamlite2 or dreamlite2-mobile");
  }
  if (typeof input.project_id !== "string" || input.project_id.length === 0) {
    throw new ValidationError("project_id is required");
  }
  if (
    typeof input.project_revision !== "number" ||
    !Number.isInteger(input.project_revision) ||
    input.project_revision < 1
  ) {
    throw new ValidationError("project_revision must be a positive integer");
  }
  const project = getSketchProject(input.project_id);
  if (!project) {
    throw new ValidationError("Sketch project not found");
  }
  if (project.workflow !== input.workflow) {
    throw new ValidationError("workflow does not match sketch project");
  }
  if (project.revision !== input.project_revision) {
    throw new SketchConflictError("Sketch project has changed; save and retry");
  }
  const images = input.input_images;
  const hasImage = Array.isArray(images) ? images.length > 0 : typeof images === "string" && images.length > 0;
  if (!hasImage) {
    throw new ValidationError("Sketch generation requires an input sketch image");
  }
  const generationInput: GenerateInput = {
    ...input,
    width: project.width,
    height: project.height,
  };
  if (project.seed === null) delete generationInput.seed;
  else generationInput.seed = project.seed;
  return submitGeneration(generationInput, sketchGenerationStore, {
    projectId: project.id,
    projectRevision: project.revision,
  });
}

const IMAGE_DATA_URL = /^data:(image\/(?:png|jpeg|jpg|webp|gif|bmp));base64,([A-Za-z0-9+/=\s]+)$/i;
const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/bmp": "bmp",
};

function isComfyInputFilename(value: string): boolean {
  return (
    value.length <= 512 &&
    !value.includes("..") &&
    /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value)
  );
}

async function resolveMaskImage(value: string): Promise<string> {
  if (!value.startsWith("data:")) {
    if (!isComfyInputFilename(value)) {
      throw new ValidationError("mask_image must be a ComfyUI input filename or a PNG data URL");
    }
    return value;
  }
  let bytes: Uint8Array;
  try {
    bytes = parseMaskDataUrl(value);
  } catch (error) {
    throw new ValidationError(error instanceof Error ? error.message : "Invalid mask_image");
  }
  const filename = `studio_mask_${crypto.randomUUID()}.png`;
  return uploadComfyImage(filename, bytes, "image/png");
}

async function resolveInputImage(value: string): Promise<string> {
  if (!value.startsWith("data:")) {
    if (!isComfyInputFilename(value)) {
      throw new ValidationError("input_image must be a ComfyUI input filename or a base64 image data URL");
    }
    return value;
  }

  const match = IMAGE_DATA_URL.exec(value);
  if (!match) {
    throw new ValidationError("input_image must be a base64 image data URL (png, jpeg, webp, gif or bmp)");
  }
  const contentType = match[1].toLowerCase();
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length === 0) {
    throw new ValidationError("input_image data is empty");
  }
  if (bytes.length > 20 * 1024 * 1024) {
    throw new ValidationError("input_image must be at most 20 MB");
  }
  const filename = `studio_${crypto.randomUUID()}.${IMAGE_EXTENSIONS[contentType]}`;
  return uploadComfyImage(filename, bytes, contentType);
}

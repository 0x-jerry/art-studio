import { join } from "node:path";
import { tool } from "ai";
import { z } from "zod";
import type { Generation } from "../db/types";
import { env } from "../env";
import { isSafeFilename, isVideoFilename } from "../media";
import { isSafeGenerationId } from "./protocol";

const MAX_MODEL_IMAGE_EDGE = 768;
const MODEL_IMAGE_WEBP_QUALITY = 85;
// Generated images can be up to 4x Steppe upscales; cap decode memory while still resizing them down.
const MAX_MODEL_SOURCE_PIXELS = 64_000_000;

const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
};

export const readImageToolInputSchema = z.object({
  generation_id: z.string().refine(isSafeGenerationId, "invalid generation_id"),
  image_index: z.number().int().min(0).max(100).optional(),
});

export const READ_IMAGE_TOOL_DESCRIPTION =
  "Read a completed generated image by its generation_id returned by generate_image. Returns immediately; if the generation is still queued or running, it reports that instead of waiting. Use image_index (0-based, default 0) for batches.";

export type ReadImageToolOutput =
  | {
      ok: true;
      generation_id: string;
      status: "queued" | "running";
      message: string;
    }
  | {
      ok: true;
      generation_id: string;
      status: "completed";
      image_index: number;
      filename: string;
      mime: string;
      message: string;
    }
  | { ok: false; error: string };

export type LoadedGenerationImage = {
  bytes: Uint8Array;
  mime: string;
  filename: string;
};

export type ReadImageToolContext = {
  getGeneration?: (id: string) => Generation | undefined | Promise<Generation | undefined>;
  loadImage?: (generation: Generation, imageIndex: number) => Promise<LoadedGenerationImage>;
};

class ReadImageError extends Error {}

function imageMime(filename: string): string | null {
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_MIME_BY_EXTENSION[extension] ?? null;
}

export async function loadGenerationImage(
  generation: Generation,
  imageIndex: number,
  outputDir = env.COMFYUI_OUTPUT_DIR,
): Promise<LoadedGenerationImage> {
  const image = generation.images[imageIndex];
  if (!image) {
    throw new ReadImageError(
      generation.images.length === 0
        ? "Generation has no images"
        : `image_index must be between 0 and ${generation.images.length - 1}`,
    );
  }
  if (isVideoFilename(image.filename)) {
    throw new ReadImageError("Generation output is a video, not an image");
  }
  if (!isSafeFilename(image.filename)) {
    throw new ReadImageError("Generation image filename is invalid");
  }
  const mime = imageMime(image.filename);
  if (!mime) {
    throw new ReadImageError("Generation image format is not supported");
  }
  const file = Bun.file(join(outputDir, image.filename));
  if (!(await file.exists())) {
    throw new ReadImageError("Generated image file is missing");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { bytes, mime, filename: image.filename };
}

export async function prepareImageForModel(
  bytes: Uint8Array,
  mime: string,
): Promise<{ bytes: Uint8Array; mime: string }> {
  try {
    const image = new Bun.Image(bytes, { maxPixels: MAX_MODEL_SOURCE_PIXELS });
    const { width, height } = await image.metadata();
    if (Math.max(width, height) <= MAX_MODEL_IMAGE_EDGE) return { bytes, mime };
    const resized = await image
      .resize(MAX_MODEL_IMAGE_EDGE, MAX_MODEL_IMAGE_EDGE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: MODEL_IMAGE_WEBP_QUALITY })
      .bytes();
    return { bytes: resized, mime: "image/webp" };
  } catch {
    return { bytes, mime };
  }
}

async function defaultGetGeneration(id: string): Promise<Generation | undefined> {
  const { getGeneration } = await import("../db");
  return getGeneration(id);
}

function defaultLoadImage(generation: Generation, imageIndex: number): Promise<LoadedGenerationImage> {
  return loadGenerationImage(generation, imageIndex);
}

function errorMessage(error: unknown): string {
  return error instanceof ReadImageError ? error.message : "Could not read generated image";
}

export async function executeReadImageTool(
  rawArgs: unknown,
  context: ReadImageToolContext = {},
): Promise<ReadImageToolOutput> {
  const parsed = readImageToolInputSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid tool arguments" };
  }
  const { generation_id, image_index = 0 } = parsed.data;
  const getGeneration = context.getGeneration ?? defaultGetGeneration;
  const loadImage = context.loadImage ?? defaultLoadImage;

  const generation = await getGeneration(generation_id);
  if (!generation) return { ok: false, error: "Generation not found" };
  if (generation.status === "queued" || generation.status === "running") {
    return {
      ok: true,
      generation_id: generation.id,
      status: generation.status,
      message: `Image is still ${generation.status}. Do not retry read_image immediately; tell the user it is still generating and the result will appear in the conversation when ready.`,
    };
  }
  if (generation.status === "failed") {
    return {
      ok: false,
      error: generation.error ? `Generation failed: ${generation.error}`.slice(0, 2000) : "Generation failed",
    };
  }
  try {
    const loaded = await loadImage(generation, image_index);
    return {
      ok: true,
      generation_id: generation.id,
      status: "completed",
      image_index,
      filename: loaded.filename,
      mime: loaded.mime,
      message: "Image loaded for inspection.",
    };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

export async function toReadImageModelOutput(
  output: ReadImageToolOutput,
  context: ReadImageToolContext = {},
): Promise<
  | { type: "text"; value: string }
  | { type: "error-text"; value: string }
  | {
      type: "content";
      value: Array<
        | { type: "text"; text: string }
        | { type: "file"; data: { type: "data"; data: Uint8Array }; mediaType: string }
      >;
    }
> {
  if (!output.ok) return { type: "text", value: `Could not read image: ${output.error}` };
  if (output.status !== "completed") return { type: "text", value: output.message };

  const getGeneration = context.getGeneration ?? defaultGetGeneration;
  const loadImage = context.loadImage ?? defaultLoadImage;
  try {
    const generation = await getGeneration(output.generation_id);
    if (!generation || generation.status !== "completed") {
      return { type: "error-text", value: "Generated image is no longer available" };
    }
    const loaded = await loadImage(generation, output.image_index);
    const prepared = await prepareImageForModel(loaded.bytes, loaded.mime);
    return {
      type: "content",
      value: [
        {
          type: "text",
          text: `Image ${output.image_index + 1} from generation ${output.generation_id} (${loaded.filename}). Inspect it to answer the user.`,
        },
        {
          type: "file",
          data: { type: "data", data: prepared.bytes },
          mediaType: prepared.mime,
        },
      ],
    };
  } catch (error) {
    return { type: "error-text", value: errorMessage(error) };
  }
}

export function createReadImageTool(context: ReadImageToolContext = {}) {
  return tool({
    description: READ_IMAGE_TOOL_DESCRIPTION,
    inputSchema: readImageToolInputSchema,
    execute: (input) => executeReadImageTool(input, context),
    toModelOutput: ({ output }) => toReadImageModelOutput(output, context),
  });
}

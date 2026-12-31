import type { GenerateInput, NormalizedGenerateInput } from "../types";
import type { GenerateParams, WorkflowPreset } from "./types";

export class ValidationError extends Error {}

function readString(value: unknown, field: string, maxLength: number): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new ValidationError(`${field} must be a string`);
  if (value.length > maxLength) throw new ValidationError(`${field} must be at most ${maxLength} characters`);
  return value;
}

function readInteger(value: unknown, field: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new ValidationError(`${field} must be an integer`);
  }
  if (value < min || value > max) {
    throw new ValidationError(`${field} must be between ${min} and ${max}`);
  }
  return value;
}

function readNumber(value: unknown, field: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ValidationError(`${field} must be a number`);
  }
  if (value < min || value > max) {
    throw new ValidationError(`${field} must be between ${min} and ${max}`);
  }
  return value;
}

export function normalizeInput(input: GenerateInput): NormalizedGenerateInput {
  const { input_images, ...rest } = input;
  if (input_images === undefined) return rest;
  return { ...rest, input_images: Array.isArray(input_images) ? input_images : [input_images] };
}

function readInputImages(
  input: NormalizedGenerateInput,
  maxImages: number,
): string[] | undefined {
  const values = input.input_images;
  if (values === undefined || values.length === 0) return undefined;
  if (values.length > maxImages) {
    throw new ValidationError(`This workflow supports at most ${maxImages} input image(s)`);
  }
  return values.map((value, index) => {
    const image = readString(value, `input_images[${index}]`, 25_000_000);
    if (image === undefined || image.trim().length === 0) {
      throw new ValidationError(`input_images[${index}] must be a non-empty string`);
    }
    return image;
  });
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function batchSeeds(seed: number, batchSize: number): number[] {
  return Array.from({ length: batchSize }, (_, index) => seed + index);
}

export function resolveParams(
  preset: WorkflowPreset,
  input: NormalizedGenerateInput,
): GenerateParams {
  const prompt = readString(input.prompt, "prompt", 10000);
  if (prompt === undefined || prompt.trim().length === 0) {
    throw new ValidationError("prompt is required");
  }

  const inputImages = readInputImages(input, preset.maxInputImages);
  const rawMaskImage = readString(input.mask_image, "mask_image", 30_000_000);
  if (rawMaskImage !== undefined && rawMaskImage.trim().length === 0) {
    throw new ValidationError("mask_image must be a non-empty string");
  }
  const maskImage = rawMaskImage;
  const defaults =
    typeof preset.defaults === "function" ? preset.defaults(input) : preset.defaults;

  const width = readInteger(input.width, "width", 16, 4096) ?? defaults.width;
  const height = readInteger(input.height, "height", 16, 4096) ?? defaults.height;
  if (width % 16 !== 0 || height % 16 !== 0) {
    throw new ValidationError("width and height must be multiples of 16");
  }

  const resolution = readInteger(input.resolution, "resolution", 0, 2048) ?? defaults.resolution;
  if (resolution !== undefined && resolution % 32 !== 0) {
    throw new ValidationError("resolution must be 0 or a multiple of 32");
  }

  const length = readInteger(input.length, "length", 1, 4096) ?? defaults.length;
  const fps = readNumber(input.fps, "fps", 1, 120) ?? defaults.fps;

  const filenamePrefix = readString(input.filename_prefix, "filename_prefix", 100) ?? defaults.filenamePrefix;
  if (!/^[A-Za-z0-9._-]+$/.test(filenamePrefix)) {
    throw new ValidationError("filename_prefix may only contain letters, numbers, dots, underscores and hyphens");
  }

  const requestedDenoise =
    inputImages && maskImage === undefined
      ? readNumber(input.denoise, "denoise", 0.01, 1)
      : undefined;
  const denoise = inputImages
    ? maskImage !== undefined
      ? 1.0
      : preset.supportsDenoise === false
        ? 1.0
        : (requestedDenoise ?? defaults.denoise ?? 0.75)
    : undefined;

  const steppeScaleInput = readInteger(input.steppe_scale, "steppe_scale", 1, 4);
  if (steppeScaleInput !== undefined && steppeScaleInput !== 1 && steppeScaleInput !== 2 && steppeScaleInput !== 4) {
    throw new ValidationError("steppe_scale must be 1, 2 or 4");
  }
  if (steppeScaleInput !== undefined && steppeScaleInput > 1 && !preset.steppe) {
    throw new ValidationError(`Workflow ${preset.id} does not support steppe_scale`);
  }
  if (maskImage !== undefined) {
    if (inputImages === undefined) {
      throw new ValidationError("mask_image requires at least one input image");
    }
    if (preset.supportsMask !== true) {
      throw new ValidationError(`Workflow ${preset.id} does not support mask_image`);
    }
    if (steppeScaleInput === 2 || steppeScaleInput === 4) {
      throw new ValidationError("mask_image cannot be combined with steppe_scale");
    }
  }

  const seed = readInteger(input.seed, "seed", 0, Number.MAX_SAFE_INTEGER) ?? randomSeed();
  const batchSize = readInteger(input.batch_size, "batch_size", 1, 8) ?? 1;
  if (batchSize > 1 && seed > Number.MAX_SAFE_INTEGER - (batchSize - 1)) {
    throw new ValidationError("seed + batch_size exceeds the maximum supported seed");
  }

  return {
    prompt,
    negativePrompt: readString(input.negative_prompt, "negative_prompt", 4000) ?? defaults.negativePrompt,
    width,
    height,
    steps: readInteger(input.steps, "steps", 1, 100) ?? defaults.steps,
    seed,
    batchSize,
    filenamePrefix,
    cfg: readNumber(input.cfg, "cfg", 0, 20) ?? defaults.cfg,
    resolution,
    ...(length !== undefined ? { length } : {}),
    ...(fps !== undefined ? { fps } : {}),
    ...(inputImages !== undefined ? { inputImages } : {}),
    ...(maskImage !== undefined ? { maskImage } : {}),
    ...(denoise !== undefined ? { denoise } : {}),
    ...(steppeScaleInput === 2 || steppeScaleInput === 4 ? { steppeScale: steppeScaleInput } : {}),
  };
}

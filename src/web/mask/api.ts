import type { Generation } from "../types";
import { submitGenerationRequest, waitForGeneration } from "../generation/api";
import { exportMaskPng, maskCanvasSize, type MaskStroke } from "./index";

const MAX_ASSET_BYTES = 20 * 1024 * 1024;

export type MaskEditPayload = {
  workflow: string;
  prompt: string;
  width: number;
  height: number;
  input_images: string[];
  mask_image: string;
};

export function buildMaskEditPayload(input: {
  workflow: string;
  prompt: string;
  width: number;
  height: number;
  sourceDataUrl: string;
  maskDataUrl: string;
}): MaskEditPayload {
  const size = maskCanvasSize(input.width, input.height);
  return {
    workflow: input.workflow,
    prompt: input.prompt,
    width: size.width,
    height: size.height,
    input_images: [input.sourceDataUrl],
    mask_image: input.maskDataUrl,
  };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Failed to read image data"));
    };
    reader.onerror = () => reject(new Error("Failed to read image data"));
    reader.readAsDataURL(blob);
  });
}

export async function submitMaskEdit(input: {
  src: string;
  image: HTMLImageElement;
  strokes: readonly MaskStroke[];
  workflow: string;
  prompt: string;
  signal?: AbortSignal;
}): Promise<Generation> {
  const response = await fetch(input.src, { signal: input.signal });
  if (!response.ok) throw new Error("Failed to load the source image");
  const sourceBlob = await response.blob();
  if (sourceBlob.size > MAX_ASSET_BYTES) throw new Error("Source image must be at most 20 MB");
  const maskBlob = await exportMaskPng(input.image, input.strokes);
  if (maskBlob.size > MAX_ASSET_BYTES) throw new Error("Mask image must be at most 20 MB");
  const [sourceDataUrl, maskDataUrl] = await Promise.all([
    blobToDataUrl(sourceBlob),
    blobToDataUrl(maskBlob),
  ]);
  const payload = buildMaskEditPayload({
    workflow: input.workflow,
    prompt: input.prompt,
    width: input.image.naturalWidth,
    height: input.image.naturalHeight,
    sourceDataUrl,
    maskDataUrl,
  });
  return submitGenerationRequest(payload, { signal: input.signal });
}

export async function waitForMaskGeneration(
  id: string,
  onUpdate: (generation: Generation) => void,
  signal?: AbortSignal,
): Promise<Generation> {
  return waitForGeneration(id, onUpdate, signal);
}

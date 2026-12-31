import type { Generation } from "../types";
import { exportMaskPng, maskCanvasSize, type MaskStroke } from "./index";

const MAX_ASSET_BYTES = 20 * 1024 * 1024;
const POLL_INTERVAL_MS = 1000;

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
  const submitted = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: input.signal,
  });
  const data = (await submitted.json().catch(() => null)) as
    | (Generation & { error?: string })
    | null;
  if (!submitted.ok) {
    throw new Error(data?.error ?? "Failed to queue mask edit");
  }
  if (!data || typeof data.id !== "string") {
    throw new Error("Server returned an invalid generation");
  }
  return data;
}

export async function waitForMaskGeneration(
  id: string,
  onUpdate: (generation: Generation) => void,
  signal?: AbortSignal,
): Promise<Generation> {
  while (true) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const response = await fetch(`/api/generations/${encodeURIComponent(id)}`, {
      cache: "no-store",
      signal,
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(data?.error ?? "Failed to read generation status");
    }
    const generation = (await response.json()) as Generation;
    onUpdate(generation);
    if (generation.status === "completed" || generation.status === "failed") {
      return generation;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

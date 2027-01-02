import type { Generation } from "../types";
import type { SketchAspectRatio } from "../../sketch/projects";
import { submitGenerationRequest, waitForGeneration } from "../generation/api";
import {
  buildSketchPayload,
  exportSketchPng,
  sketchHasInk,
  type SketchStroke,
  type SketchWorkflowId,
} from "./index";

async function readError(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return typeof data?.error === "string" ? data.error : fallback;
}

export async function submitSketchGeneration(input: {
  workflow: SketchWorkflowId;
  projectId: string;
  projectRevision: number;
  description: string;
  width: number;
  height: number;
  seed: number | null;
  strokes: readonly SketchStroke[];
  signal?: AbortSignal;
}): Promise<Generation> {
  if (!sketchHasInk(input.strokes)) throw new Error("Draw something first");
  const sketchDataUrl = await exportSketchPng(input.strokes, input.width, input.height);
  const payload = buildSketchPayload({
    projectId: input.projectId,
    projectRevision: input.projectRevision,
    workflow: input.workflow,
    description: input.description,
    width: input.width,
    height: input.height,
    seed: input.seed,
    sketchDataUrl,
  });
  return submitGenerationRequest(payload, {
    endpoint: "/api/sketch/generate",
    signal: input.signal,
  });
}

export async function waitForSketchGeneration(
  id: string,
  onUpdate: (generation: Generation) => void,
  signal?: AbortSignal,
): Promise<Generation> {
  return waitForGeneration(id, onUpdate, signal, "/api/sketch/generations");
}

export async function optimizeSketchPrompt(
  description: string,
  workflow: SketchWorkflowId,
  sketchDataUrl: string,
  aspectRatio: SketchAspectRatio,
  direction: string,
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetch("/api/sketch/optimize-prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      description,
      workflow,
      sketch: sketchDataUrl,
      aspect_ratio: aspectRatio,
      ...(direction ? { direction } : {}),
    }),
    signal,
  });
  if (!response.ok) {
    const message = await readError(response, "Failed to optimize prompt");
    if (response.status === 503) {
      throw new Error(`${message} Configure it on the Settings page.`);
    }
    throw new Error(message);
  }
  const data = (await response.json()) as { prompt?: unknown };
  if (typeof data.prompt !== "string" || !data.prompt.trim()) {
    throw new Error("LLM returned an empty prompt");
  }
  return data.prompt.trim();
}

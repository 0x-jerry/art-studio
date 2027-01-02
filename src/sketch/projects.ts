import type { Generation } from "../db/types";

export type SketchPoint = { x: number; y: number };
export type SketchStrokeMode = "pen" | "erase";
export type SketchStroke = {
  mode: SketchStrokeMode;
  width: number;
  points: SketchPoint[];
};
export type SketchWorkflowId = "dreamlite2" | "dreamlite2-mobile";
export const SKETCH_WORKFLOWS: readonly SketchWorkflowId[] = ["dreamlite2", "dreamlite2-mobile"];
export const DEFAULT_SKETCH_TITLE = "Untitled sketch";
export const SKETCH_ASPECT_RATIOS = [
  { id: "1:1", width: 1024, height: 1024 },
  { id: "4:3", width: 1024, height: 768 },
  { id: "3:4", width: 768, height: 1024 },
  { id: "3:2", width: 1152, height: 768 },
  { id: "2:3", width: 768, height: 1152 },
  { id: "16:9", width: 1280, height: 720 },
  { id: "9:16", width: 720, height: 1280 },
  { id: "21:9", width: 1344, height: 576 },
] as const;
export type SketchAspectRatio = (typeof SKETCH_ASPECT_RATIOS)[number]["id"];
export const DEFAULT_SKETCH_ASPECT_RATIO: SketchAspectRatio = "1:1";
export const DEFAULT_SKETCH_WIDTH = 1024;
export const DEFAULT_SKETCH_HEIGHT = 1024;
export const MIN_SKETCH_SIZE = 16;
export const MAX_SKETCH_SIZE = 4096;
export const DEFAULT_SKETCH_PROMPT =
  "A detailed, polished illustration that preserves the sketch's composition and main shapes.";
export const MAX_SKETCH_TITLE = 120;
export const MAX_SKETCH_DESCRIPTION = 9000;
export const MAX_SKETCH_STROKES = 2000;
export const MAX_SKETCH_POINTS = 200000;
export const MAX_STROKE_WIDTH = 64;

export type SketchProject = {
  id: string;
  title: string;
  description: string;
  workflow: SketchWorkflowId;
  aspect_ratio: SketchAspectRatio;
  width: number;
  height: number;
  seed: number | null;
  strokes: SketchStroke[];
  revision: number;
  created_at: string;
  updated_at: string;
};

export type SketchProjectSummary = Omit<SketchProject, "strokes">;

export type SketchProjectDetail = {
  project: SketchProject;
  latest_generation: Generation | null;
};

export type SketchProjectRow = {
  id: string;
  title: string;
  description: string;
  workflow: string;
  aspect_ratio: string;
  width: number;
  height: number;
  seed: number | null;
  strokes: string;
  revision: number;
  created_at: string;
  updated_at: string;
};

export class SketchValidationError extends Error {}
export class SketchConflictError extends Error {}

export function isSketchWorkflow(value: unknown): value is SketchWorkflowId {
  return typeof value === "string" && (SKETCH_WORKFLOWS as readonly string[]).includes(value);
}

export function isSketchAspectRatio(value: unknown): value is SketchAspectRatio {
  return (
    typeof value === "string" &&
    (SKETCH_ASPECT_RATIOS as readonly { id: string }[]).some((ratio) => ratio.id === value)
  );
}

export function sketchAspectRatioDimensions(aspectRatio: SketchAspectRatio): {
  width: number;
  height: number;
} {
  const ratio = SKETCH_ASPECT_RATIOS.find((item) => item.id === aspectRatio) ?? SKETCH_ASPECT_RATIOS[0];
  return { width: ratio.width, height: ratio.height };
}

export function closestSketchAspectRatio(width: number, height: number): SketchAspectRatio {
  if (width <= 0 || height <= 0) return DEFAULT_SKETCH_ASPECT_RATIO;
  const target = width / height;
  let closest: SketchAspectRatio = SKETCH_ASPECT_RATIOS[0].id;
  let smallestDiff = Number.POSITIVE_INFINITY;
  for (const ratio of SKETCH_ASPECT_RATIOS) {
    const diff = Math.abs(ratio.width / ratio.height - target);
    if (diff < smallestDiff) {
      smallestDiff = diff;
      closest = ratio.id;
    }
  }
  return closest;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function normalizeSketchStrokes(value: unknown): SketchStroke[] {
  if (!Array.isArray(value)) throw new SketchValidationError("strokes must be an array");
  if (value.length > MAX_SKETCH_STROKES) {
    throw new SketchValidationError(`strokes must contain at most ${MAX_SKETCH_STROKES} entries`);
  }
  let totalPoints = 0;
  const strokes: SketchStroke[] = [];
  for (let strokeIndex = 0; strokeIndex < value.length; strokeIndex++) {
    const raw = value[strokeIndex];
    if (!isRecord(raw)) throw new SketchValidationError(`strokes[${strokeIndex}] must be an object`);
    if (raw.mode !== "pen" && raw.mode !== "erase") {
      throw new SketchValidationError(`strokes[${strokeIndex}].mode must be pen or erase`);
    }
    if (typeof raw.width !== "number" || !Number.isFinite(raw.width)) {
      throw new SketchValidationError(`strokes[${strokeIndex}].width must be a number`);
    }
    if (raw.width < 1 || raw.width > MAX_STROKE_WIDTH) {
      throw new SketchValidationError(
        `strokes[${strokeIndex}].width must be between 1 and ${MAX_STROKE_WIDTH}`,
      );
    }
    if (!Array.isArray(raw.points) || raw.points.length === 0) {
      throw new SketchValidationError(`strokes[${strokeIndex}].points must be a non-empty array`);
    }
    totalPoints += raw.points.length;
    if (totalPoints > MAX_SKETCH_POINTS) {
      throw new SketchValidationError(`strokes must contain at most ${MAX_SKETCH_POINTS} points`);
    }
    const points: SketchPoint[] = [];
    for (let pointIndex = 0; pointIndex < raw.points.length; pointIndex++) {
      const point = raw.points[pointIndex];
      if (!isRecord(point)) {
        throw new SketchValidationError(
          `strokes[${strokeIndex}].points[${pointIndex}] must be an object`,
        );
      }
      if (
        typeof point.x !== "number" ||
        !Number.isFinite(point.x) ||
        typeof point.y !== "number" ||
        !Number.isFinite(point.y) ||
        point.x < 0 ||
        point.x > 1 ||
        point.y < 0 ||
        point.y > 1
      ) {
        throw new SketchValidationError(
          `strokes[${strokeIndex}].points[${pointIndex}] must contain x and y between 0 and 1`,
        );
      }
      points.push({ x: round(point.x, 5), y: round(point.y, 5) });
    }
    strokes.push({ mode: raw.mode, width: round(raw.width, 2), points });
  }
  return strokes;
}

export function parseStoredStrokes(value: string): SketchStroke[] {
  try {
    return normalizeSketchStrokes(JSON.parse(value));
  } catch {
    return [];
  }
}

export function normalizeSketchProjectInput(
  input: unknown,
  existing?: SketchProject,
): Pick<
  SketchProject,
  "title" | "description" | "workflow" | "aspect_ratio" | "width" | "height" | "seed" | "strokes"
> {
  if (!isRecord(input)) throw new SketchValidationError("Request body must be a JSON object");

  let title = existing?.title ?? DEFAULT_SKETCH_TITLE;
  if (input.title !== undefined) {
    if (typeof input.title !== "string") throw new SketchValidationError("title must be a string");
    const trimmed = input.title.trim();
    if (trimmed.length > MAX_SKETCH_TITLE) {
      throw new SketchValidationError(`title must be at most ${MAX_SKETCH_TITLE} characters`);
    }
    title = trimmed || DEFAULT_SKETCH_TITLE;
  }

  let description = existing?.description ?? "";
  if (input.description !== undefined) {
    if (typeof input.description !== "string") {
      throw new SketchValidationError("description must be a string");
    }
    if (input.description.length > MAX_SKETCH_DESCRIPTION) {
      throw new SketchValidationError(
        `description must be at most ${MAX_SKETCH_DESCRIPTION} characters`,
      );
    }
    description = input.description;
  }

  let workflow = existing?.workflow ?? "dreamlite2";
  if (input.workflow !== undefined) {
    if (!isSketchWorkflow(input.workflow)) {
      throw new SketchValidationError("workflow must be dreamlite2 or dreamlite2-mobile");
    }
    workflow = input.workflow;
  }

  let aspect_ratio = existing?.aspect_ratio ?? DEFAULT_SKETCH_ASPECT_RATIO;
  if (input.aspect_ratio !== undefined) {
    if (!isSketchAspectRatio(input.aspect_ratio)) {
      throw new SketchValidationError(
        `aspect_ratio must be one of ${SKETCH_ASPECT_RATIOS.map((ratio) => ratio.id).join(", ")}`,
      );
    }
    aspect_ratio = input.aspect_ratio;
  }
  const { width, height } = sketchAspectRatioDimensions(aspect_ratio);

  let seed = existing?.seed ?? null;
  if (input.seed !== undefined) {
    if (input.seed === null) {
      seed = null;
    } else if (
      typeof input.seed !== "number" ||
      !Number.isInteger(input.seed) ||
      input.seed < 0 ||
      input.seed > Number.MAX_SAFE_INTEGER
    ) {
      throw new SketchValidationError("seed must be null or an integer between 0 and 2^53 - 1");
    } else {
      seed = input.seed;
    }
  }

  const strokes =
    input.strokes !== undefined
      ? normalizeSketchStrokes(input.strokes)
      : existing?.strokes ?? [];

  return { title, description, workflow, aspect_ratio, width, height, seed, strokes };
}

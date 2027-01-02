import {
  isSketchWorkflow,
  type SketchPoint,
  type SketchStroke,
  type SketchWorkflowId,
} from "../../sketch/projects";

export {
  DEFAULT_SKETCH_PROMPT,
  SKETCH_WORKFLOWS,
  type SketchPoint,
  type SketchStroke,
  type SketchStrokeMode,
  type SketchWorkflowId,
} from "../../sketch/projects";

export type SketchTool = "pen" | "erase";

export type SketchHistory = {
  past: SketchStroke[][];
  present: SketchStroke[];
  future: SketchStroke[][];
};

export function createSketchHistory(strokes: readonly SketchStroke[] = []): SketchHistory {
  return { past: [], present: [...strokes], future: [] };
}

export function addSketchStroke(history: SketchHistory, stroke: SketchStroke): SketchHistory {
  if (stroke.points.length === 0) return history;
  return {
    past: [...history.past, history.present],
    present: [...history.present, stroke],
    future: [],
  };
}

export function undoSketch(history: SketchHistory): SketchHistory {
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoSketch(history: SketchHistory): SketchHistory {
  const next = history.future[0];
  if (!next) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}

export function clearSketch(history: SketchHistory): SketchHistory {
  if (history.present.length === 0) return history;
  return {
    past: [...history.past, history.present],
    present: [],
    future: [],
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function normalizeSketchPoint(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, "left" | "top" | "width" | "height">,
): SketchPoint {
  const width = rect.width > 0 ? rect.width : 1;
  const height = rect.height > 0 ? rect.height : 1;
  return {
    x: Math.round(clamp01((clientX - rect.left) / width) * 100000) / 100000,
    y: Math.round(clamp01((clientY - rect.top) / height) * 100000) / 100000,
  };
}

export function hasSketchMarks(strokes: readonly SketchStroke[]): boolean {
  return strokes.some((stroke) => stroke.mode === "pen" && stroke.points.length > 0);
}

const PEN_COLOR = "#111827";
const PAPER_COLOR = "#ffffff";
const LOGICAL_SIZE = 1024;

function traceStroke(
  ctx: CanvasRenderingContext2D,
  stroke: SketchStroke,
  width: number,
  height: number,
): void {
  if (stroke.points.length === 0) return;
  ctx.lineWidth = Math.max(0.5, stroke.width * (Math.min(width, height) / LOGICAL_SIZE));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = stroke.mode === "erase" ? PAPER_COLOR : PEN_COLOR;
  ctx.beginPath();
  const first = stroke.points[0];
  ctx.moveTo(first.x * width, first.y * height);
  if (stroke.points.length === 1) {
    ctx.lineTo(first.x * width + 0.01, first.y * height + 0.01);
  } else {
    for (let index = 1; index < stroke.points.length; index++) {
      const point = stroke.points[index];
      ctx.lineTo(point.x * width, point.y * height);
    }
  }
  ctx.stroke();
}

export function renderSketch(
  ctx: CanvasRenderingContext2D,
  strokes: readonly SketchStroke[],
  width: number,
  height: number,
): void {
  ctx.save();
  ctx.fillStyle = PAPER_COLOR;
  ctx.fillRect(0, 0, width, height);
  for (const stroke of strokes) traceStroke(ctx, stroke, width, height);
  ctx.restore();
}

export function sketchHasInk(strokes: readonly SketchStroke[]): boolean {
  if (!hasSketchMarks(strokes)) return false;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return true;
  renderSketch(ctx, strokes, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let index = 0; index < data.length; index += 4) {
    if (data[index] < 248 || data[index + 1] < 248 || data[index + 2] < 248) return true;
  }
  return false;
}

export async function exportSketchPng(
  strokes: readonly SketchStroke[],
  width = LOGICAL_SIZE,
  height = width,
): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  renderSketch(ctx, strokes, width, height);
  const dataUrl = canvas.toDataURL("image/png");
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const bytes = Math.floor((base64.length * 3) / 4) - padding;
  if (bytes > 20 * 1024 * 1024) throw new Error("Sketch image must be at most 20 MB");
  return dataUrl;
}

export function buildSketchPrompt(description: string): string {
  const trimmed = description.trim();
  if (!trimmed) throw new Error("Description is required");
  const prompt = `Transform this hand-drawn sketch into a finished image. ${trimmed}`;
  if (prompt.length > 10000) throw new Error("Prompt must be at most 10000 characters");
  return prompt;
}

export function buildSketchPayload(input: {
  projectId: string;
  projectRevision: number;
  workflow: SketchWorkflowId;
  description: string;
  width: number;
  height: number;
  seed: number | null;
  sketchDataUrl: string;
}) {
  if (!isSketchWorkflow(input.workflow)) {
    throw new Error("workflow must be dreamlite2 or dreamlite2-mobile");
  }
  if (!input.projectId) throw new Error("projectId is required");
  if (!Number.isInteger(input.projectRevision) || input.projectRevision < 1) {
    throw new Error("projectRevision must be a positive integer");
  }
  for (const [field, value] of [
    ["width", input.width],
    ["height", input.height],
  ] as const) {
    if (!Number.isInteger(value) || value < 16 || value > 4096 || value % 16 !== 0) {
      throw new Error(`${field} must be a multiple of 16 between 16 and 4096`);
    }
  }
  if (
    input.seed !== null &&
    (!Number.isInteger(input.seed) || input.seed < 0 || input.seed > Number.MAX_SAFE_INTEGER)
  ) {
    throw new Error("seed must be null or an integer between 0 and 2^53 - 1");
  }
  if (!input.sketchDataUrl.startsWith("data:image/png;base64,")) {
    throw new Error("Sketch image must be a PNG data URL");
  }
  return {
    project_id: input.projectId,
    project_revision: input.projectRevision,
    workflow: input.workflow,
    prompt: buildSketchPrompt(input.description),
    width: input.width,
    height: input.height,
    ...(input.seed !== null ? { seed: input.seed } : {}),
    input_images: [input.sketchDataUrl],
  };
}

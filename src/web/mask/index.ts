import type { Point } from "../annotation";

export type MaskTool = "paint" | "erase" | "pan";

export type MaskStroke = {
  mode: Exclude<MaskTool, "pan">;
  width: number;
  points: Point[];
};

function traceStroke(
  ctx: CanvasRenderingContext2D,
  stroke: MaskStroke,
  width: number,
  height: number,
): void {
  if (stroke.points.length === 0) return;
  ctx.lineWidth = Math.max(1, stroke.width * width);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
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

export function renderMaskExport(
  ctx: CanvasRenderingContext2D,
  strokes: readonly MaskStroke[],
  width: number,
  height: number,
): void {
  ctx.save();
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  for (const stroke of strokes) {
    ctx.strokeStyle = stroke.mode === "paint" ? "#fff" : "#000";
    traceStroke(ctx, stroke, width, height);
  }
  ctx.restore();
}

export function renderMaskPreview(
  ctx: CanvasRenderingContext2D,
  strokes: readonly MaskStroke[],
  width: number,
  height: number,
  color: string,
): void {
  ctx.clearRect(0, 0, width, height);
  for (const stroke of strokes) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalCompositeOperation = stroke.mode === "erase" ? "destination-out" : "source-over";
    traceStroke(ctx, stroke, width, height);
    ctx.restore();
  }
}

export function hasMaskPaint(
  data: Uint8ClampedArray,
): boolean {
  for (let index = 0; index < data.length; index += 4) {
    if (data[index] > 0 || data[index + 1] > 0 || data[index + 2] > 0) return true;
  }
  return false;
}

export function maskCanvasSize(width: number, height: number): { width: number; height: number } {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const round = (value: number) => Math.max(16, Math.round(value / 16) * 16);
  let nextWidth = round(safeWidth);
  let nextHeight = round(safeHeight);
  if (nextWidth > 4096 || nextHeight > 4096) {
    const scale = Math.min(4096 / nextWidth, 4096 / nextHeight);
    nextWidth = Math.max(16, Math.min(4096, Math.floor((nextWidth * scale) / 16) * 16));
    nextHeight = Math.max(16, Math.min(4096, Math.floor((nextHeight * scale) / 16) * 16));
  }
  return { width: nextWidth, height: nextHeight };
}

export function maskHasPaint(
  strokes: readonly MaskStroke[],
  width: number,
  height: number,
): boolean {
  if (strokes.length === 0) return false;
  const scale = Math.min(1, 256 / Math.max(width, height));
  const sampleWidth = Math.max(1, Math.round(width * scale));
  const sampleHeight = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = sampleWidth;
  canvas.height = sampleHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return strokes.some((stroke) => stroke.mode === "paint");
  renderMaskExport(ctx, strokes, sampleWidth, sampleHeight);
  return hasMaskPaint(ctx.getImageData(0, 0, sampleWidth, sampleHeight).data);
}

export function exportMaskPng(
  image: HTMLImageElement,
  strokes: readonly MaskStroke[],
): Promise<Blob> {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height) return Promise.reject(new Error("Image is not loaded"));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas is not available"));
  renderMaskExport(ctx, strokes, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Failed to export mask"))),
      "image/png",
    );
  });
}

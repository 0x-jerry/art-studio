export type AnnotationTool = "pen" | "rectangle" | "ellipse" | "arrow" | "text" | "move" | "pan";

export type Point = { x: number; y: number };

export type Annotation =
  | { kind: "pen"; color: string; width: number; points: Point[] }
  | {
      kind: "rectangle" | "ellipse" | "arrow";
      color: string;
      width: number;
      start: Point;
      end: Point;
    }
  | { kind: "text"; color: string; size: number; at: Point; text: string };

export function arrowHeadPoints(
  start: Point,
  end: Point,
  strokeWidth: number,
): [Point, Point] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return [end, end];
  const angle = Math.atan2(dy, dx);
  const headLength = Math.min(length * 0.45, Math.max(strokeWidth * 3, 12));
  const spread = 0.44;
  return [
    {
      x: end.x - headLength * Math.cos(angle - spread),
      y: end.y - headLength * Math.sin(angle - spread),
    },
    {
      x: end.x - headLength * Math.cos(angle + spread),
      y: end.y - headLength * Math.sin(angle + spread),
    },
  ];
}

export function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  annotation: Annotation,
  width: number,
  height: number,
): void {
  const toPixel = (point: Point): Point => ({ x: point.x * width, y: point.y * height });

  ctx.strokeStyle = annotation.color;
  ctx.fillStyle = annotation.color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (annotation.kind === "text") {
    const size = Math.max(1, annotation.size * width);
    const at = toPixel(annotation.at);
    ctx.font = `600 ${size}px Inter, "Segoe UI", system-ui, sans-serif`;
    ctx.textBaseline = "top";
    ctx.fillText(annotation.text, at.x, at.y);
    return;
  }

  const lineWidth = Math.max(0.5, annotation.width * width);
  ctx.lineWidth = lineWidth;
  ctx.beginPath();

  if (annotation.kind === "pen") {
    const points = annotation.points;
    if (points.length === 0) return;
    const first = toPixel(points[0]);
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < points.length; i++) {
      const point = toPixel(points[i]);
      ctx.lineTo(point.x, point.y);
    }
    if (points.length === 1) ctx.lineTo(first.x + 0.01, first.y + 0.01);
    ctx.stroke();
    return;
  }

  const start = toPixel(annotation.start);
  const end = toPixel(annotation.end);

  if (annotation.kind === "rectangle") {
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    ctx.strokeRect(x, y, w, h);
    return;
  }

  if (annotation.kind === "ellipse") {
    const rx = Math.abs(end.x - start.x) / 2;
    const ry = Math.abs(end.y - start.y) / 2;
    if (rx < 0.5 || ry < 0.5) return;
    ctx.ellipse((start.x + end.x) / 2, (start.y + end.y) / 2, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  const [wingA, wingB] = arrowHeadPoints(start, end, lineWidth);
  ctx.moveTo(wingA.x, wingA.y);
  ctx.lineTo(end.x, end.y);
  ctx.lineTo(wingB.x, wingB.y);
  ctx.stroke();
}

function exportAnnotatedBlob(
  image: HTMLImageElement,
  annotations: readonly Annotation[],
  format: "image/webp" | "image/png",
  quality?: number,
): Promise<Blob> {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height) return Promise.reject(new Error("Image is not loaded"));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas is not available"));

  ctx.drawImage(image, 0, 0, width, height);
  for (const annotation of annotations) drawAnnotation(ctx, annotation, width, height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Failed to export image"))),
      format,
      quality,
    );
  });
}

export function exportAnnotatedWebp(
  image: HTMLImageElement,
  annotations: readonly Annotation[],
): Promise<Blob> {
  return exportAnnotatedBlob(image, annotations, "image/webp", 0.95);
}

export function exportAnnotatedPng(
  image: HTMLImageElement,
  annotations: readonly Annotation[],
): Promise<Blob> {
  return exportAnnotatedBlob(image, annotations, "image/png");
}

export function editedFilename(filename: string): string {
  const base = filename.replace(/\.[^.]+$/, "");
  return `${base}-edited.webp`;
}

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

export function annotationBounds(
  ctx: CanvasRenderingContext2D,
  annotation: Annotation,
  width: number,
  height: number,
): Bounds {
  const toPixel = (point: Point): Point => ({ x: point.x * width, y: point.y * height });

  if (annotation.kind === "text") {
    const size = Math.max(1, annotation.size * width);
    ctx.font = `600 ${size}px Inter, "Segoe UI", system-ui, sans-serif`;
    const at = toPixel(annotation.at);
    const measured = ctx.measureText(annotation.text).width;
    return { left: at.x, top: at.y, right: at.x + measured, bottom: at.y + size };
  }

  const pad = Math.max(0.5, (annotation.width * width) / 2);
  if (annotation.kind === "pen") {
    if (annotation.points.length === 0) return { left: 0, top: 0, right: 0, bottom: 0 };
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const raw of annotation.points) {
      const point = toPixel(raw);
      left = Math.min(left, point.x);
      top = Math.min(top, point.y);
      right = Math.max(right, point.x);
      bottom = Math.max(bottom, point.y);
    }
    return { left: left - pad, top: top - pad, right: right + pad, bottom: bottom + pad };
  }

  const start = toPixel(annotation.start);
  const end = toPixel(annotation.end);
  const bounds: Bounds = {
    left: Math.min(start.x, end.x) - pad,
    top: Math.min(start.y, end.y) - pad,
    right: Math.max(start.x, end.x) + pad,
    bottom: Math.max(start.y, end.y) + pad,
  };
  if (annotation.kind === "arrow") {
    const [wingA, wingB] = arrowHeadPoints(start, end, pad * 2);
    return {
      left: Math.min(bounds.left, wingA.x, wingB.x),
      top: Math.min(bounds.top, wingA.y, wingB.y),
      right: Math.max(bounds.right, wingA.x, wingB.x),
      bottom: Math.max(bounds.bottom, wingA.y, wingB.y),
    };
  }
  return bounds;
}

export function hitTestAnnotation(
  ctx: CanvasRenderingContext2D,
  annotation: Annotation,
  point: Point,
  width: number,
  height: number,
  tolerance = 8,
): boolean {
  const p = { x: point.x * width, y: point.y * height };

  if (annotation.kind === "text" || annotation.kind === "rectangle") {
    const b = annotationBounds(ctx, annotation, width, height);
    return (
      p.x >= b.left - tolerance &&
      p.x <= b.right + tolerance &&
      p.y >= b.top - tolerance &&
      p.y <= b.bottom + tolerance
    );
  }

  const lineWidth = Math.max(0.5, annotation.width * width);
  const reach = tolerance + lineWidth / 2;

  if (annotation.kind === "ellipse") {
    const start = { x: annotation.start.x * width, y: annotation.start.y * height };
    const end = { x: annotation.end.x * width, y: annotation.end.y * height };
    const cx = (start.x + end.x) / 2;
    const cy = (start.y + end.y) / 2;
    const rx = Math.abs(end.x - start.x) / 2 + reach;
    const ry = Math.abs(end.y - start.y) / 2 + reach;
    if (rx <= 0 || ry <= 0) return false;
    return ((p.x - cx) / rx) ** 2 + ((p.y - cy) / ry) ** 2 <= 1;
  }

  if (annotation.kind === "pen") {
    const points = annotation.points.map((raw) => ({ x: raw.x * width, y: raw.y * height }));
    if (points.length === 0) return false;
    if (points.length === 1) return Math.hypot(p.x - points[0].x, p.y - points[0].y) <= reach;
    for (let i = 1; i < points.length; i++) {
      if (distanceToSegment(p, points[i - 1], points[i]) <= reach) return true;
    }
    return false;
  }

  const start = { x: annotation.start.x * width, y: annotation.start.y * height };
  const end = { x: annotation.end.x * width, y: annotation.end.y * height };
  const [wingA, wingB] = arrowHeadPoints(start, end, lineWidth);
  return (
    distanceToSegment(p, start, end) <= reach ||
    distanceToSegment(p, wingA, end) <= reach ||
    distanceToSegment(p, wingB, end) <= reach
  );
}

export function topmostAnnotationAt(
  ctx: CanvasRenderingContext2D,
  annotations: readonly Annotation[],
  point: Point,
  width: number,
  height: number,
): number {
  for (let index = annotations.length - 1; index >= 0; index--) {
    if (hitTestAnnotation(ctx, annotations[index], point, width, height)) return index;
  }
  return -1;
}

export function translateAnnotation(annotation: Annotation, dx: number, dy: number): Annotation {
  const move = (point: Point): Point => ({ x: point.x + dx, y: point.y + dy });
  if (annotation.kind === "pen") return { ...annotation, points: annotation.points.map(move) };
  if (annotation.kind === "text") return { ...annotation, at: move(annotation.at) };
  return { ...annotation, start: move(annotation.start), end: move(annotation.end) };
}

export function drawSelectionBox(
  ctx: CanvasRenderingContext2D,
  annotation: Annotation,
  width: number,
  height: number,
  color: string,
): void {
  const bounds = annotationBounds(ctx, annotation, width, height);
  const padding = 5;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(
    bounds.left - padding,
    bounds.top - padding,
    bounds.right - bounds.left + padding * 2,
    bounds.bottom - bounds.top + padding * 2,
  );
  ctx.restore();
}

export function pointFromEvent(
  event: { clientX: number; clientY: number },
  rect: { left: number; top: number; width: number; height: number },
): Point {
  return {
    x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
    y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
  };
}

export function topmostTextAt(
  ctx: CanvasRenderingContext2D,
  annotations: readonly Annotation[],
  point: Point,
  width: number,
  height: number,
): number {
  for (let index = annotations.length - 1; index >= 0; index--) {
    if (
      annotations[index].kind === "text" &&
      hitTestAnnotation(ctx, annotations[index], point, width, height)
    ) {
      return index;
    }
  }
  return -1;
}

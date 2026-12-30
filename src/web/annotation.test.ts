import { expect, test } from "bun:test";
import {
  annotationBounds,
  arrowHeadPoints,
  drawAnnotation,
  drawSelectionBox,
  editedFilename,
  hitTestAnnotation,
  pointFromEvent,
  topmostAnnotationAt,
  topmostTextAt,
  translateAnnotation,
  type Annotation,
} from "./annotation";

interface Call {
  method: string;
  args: unknown[];
}

function mockContext() {
  const calls: Call[] = [];
  const record = (method: string, ...args: unknown[]) => calls.push({ method, args });
  const ctx = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 0,
    lineCap: "",
    lineJoin: "",
    font: "",
    textBaseline: "",
    beginPath: () => record("beginPath"),
    moveTo: (x: number, y: number) => record("moveTo", x, y),
    lineTo: (x: number, y: number) => record("lineTo", x, y),
    stroke: () => record("stroke"),
    strokeRect: (x: number, y: number, w: number, h: number) => record("strokeRect", x, y, w, h),
    ellipse: (...args: number[]) => record("ellipse", ...args),
    fillText: (text: string, x: number, y: number) => record("fillText", text, x, y),
    measureText: (text: string) => ({ width: text.length * 10 }),
    save: () => record("save"),
    restore: () => record("restore"),
    setLineDash: (pattern: number[]) => record("setLineDash", pattern),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

test("pen scales normalized points and stroke width to canvas dimensions", () => {
  const { ctx, calls } = mockContext();
  const annotation: Annotation = {
    kind: "pen",
    color: "#e5484d",
    width: 0.05,
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.5, y: 0.8 },
    ],
  };
  drawAnnotation(ctx, annotation, 200, 100);
  expect(ctx.lineWidth).toBe(10);
  expect(ctx.strokeStyle).toBe("#e5484d");
  expect(calls.filter((call) => call.method === "moveTo" || call.method === "lineTo").map((call) => call.args)).toEqual([
    [20, 20],
    [100, 80],
  ]);
});

test("rectangle and ellipse handle reversed drags", () => {
  const rect = mockContext();
  drawAnnotation(
    rect.ctx,
    {
      kind: "rectangle",
      color: "#fff",
      width: 0.02,
      start: { x: 0.8, y: 0.7 },
      end: { x: 0.2, y: 0.3 },
    },
    100,
    100,
  );
  expect(rect.calls.find((call) => call.method === "strokeRect")?.args).toEqual([20, 30, 60, 40]);

  const ellipse = mockContext();
  drawAnnotation(
    ellipse.ctx,
    {
      kind: "ellipse",
      color: "#fff",
      width: 0.02,
      start: { x: 0.8, y: 0.7 },
      end: { x: 0.2, y: 0.3 },
    },
    100,
    100,
  );
  expect(ellipse.calls.find((call) => call.method === "ellipse")?.args).toEqual([
    50, 50, 30, 20, 0, 0, Math.PI * 2,
  ]);
});

test("arrow draws shaft and symmetric arrowhead wings", () => {
  const { ctx, calls } = mockContext();
  drawAnnotation(
    ctx,
    {
      kind: "arrow",
      color: "#3b82f6",
      width: 0.02,
      start: { x: 0.1, y: 0.5 },
      end: { x: 0.9, y: 0.5 },
    },
    100,
    100,
  );
  const path = calls
    .filter((call) => call.method === "moveTo" || call.method === "lineTo")
    .map((call) => [call.method, ...call.args]);
  const [wingA, wingB] = arrowHeadPoints({ x: 10, y: 50 }, { x: 90, y: 50 }, 2);
  expect(path).toEqual([
    ["moveTo", 10, 50],
    ["lineTo", 90, 50],
    ["moveTo", wingA.x, wingA.y],
    ["lineTo", 90, 50],
    ["lineTo", wingB.x, wingB.y],
  ]);
  expect(wingA.x).toBeCloseTo(wingB.x);
  expect(wingA.y - 50).toBeCloseTo(50 - wingB.y);
  expect(Math.hypot(wingA.x - 90, wingA.y - 50)).toBeCloseTo(12);
});

test("text scales font size with canvas width", () => {
  const { ctx, calls } = mockContext();
  drawAnnotation(
    ctx,
    { kind: "text", color: "#fff", size: 0.2, at: { x: 0.25, y: 0.4 }, text: "Hello" },
    200,
    100,
  );
  expect(ctx.font).toContain("40px");
  expect(ctx.textBaseline).toBe("top");
  expect(calls.find((call) => call.method === "fillText")?.args).toEqual(["Hello", 50, 40]);
});

test("editedFilename replaces the extension with -edited.webp", () => {
  expect(editedFilename("COMFY_00001.png")).toBe("COMFY_00001-edited.webp");
  expect(editedFilename("a.b.webp")).toBe("a.b-edited.webp");
  expect(editedFilename("noext")).toBe("noext-edited.webp");
});

test("hit testing finds the topmost annotation under a point", () => {
  const { ctx } = mockContext();
  const annotations: Annotation[] = [
    {
      kind: "rectangle",
      color: "#fff",
      width: 0.02,
      start: { x: 0.1, y: 0.1 },
      end: { x: 0.6, y: 0.6 },
    },
    {
      kind: "pen",
      color: "#e5484d",
      width: 0.02,
      points: [
        { x: 0.2, y: 0.4 },
        { x: 0.5, y: 0.4 },
      ],
    },
    { kind: "text", color: "#fff", size: 0.1, at: { x: 0.1, y: 0.1 }, text: "Hi" },
  ];
  expect(topmostAnnotationAt(ctx, annotations, { x: 0.2, y: 0.15 }, 100, 100)).toBe(2);
  expect(topmostAnnotationAt(ctx, annotations, { x: 0.3, y: 0.4 }, 100, 100)).toBe(1);
  expect(topmostAnnotationAt(ctx, annotations, { x: 0.5, y: 0.5 }, 100, 100)).toBe(0);
  expect(topmostAnnotationAt(ctx, annotations, { x: 0.9, y: 0.9 }, 100, 100)).toBe(-1);
});

test("hit testing supports ellipse interiors and pen proximity", () => {
  const { ctx } = mockContext();
  const ellipse: Annotation = {
    kind: "ellipse",
    color: "#fff",
    width: 0.02,
    start: { x: 0.2, y: 0.3 },
    end: { x: 0.8, y: 0.7 },
  };
  expect(hitTestAnnotation(ctx, ellipse, { x: 0.5, y: 0.5 }, 100, 100)).toBe(true);
  expect(hitTestAnnotation(ctx, ellipse, { x: 0.05, y: 0.05 }, 100, 100)).toBe(false);

  const pen: Annotation = {
    kind: "pen",
    color: "#fff",
    width: 0.02,
    points: [
      { x: 0.1, y: 0.1 },
      { x: 0.5, y: 0.1 },
    ],
  };
  expect(hitTestAnnotation(ctx, pen, { x: 0.3, y: 0.12 }, 100, 100)).toBe(true);
  expect(hitTestAnnotation(ctx, pen, { x: 0.3, y: 0.4 }, 100, 100)).toBe(false);
});

test("translation moves every annotation kind by the normalized delta", () => {
  const pen: Annotation = {
    kind: "pen",
    color: "#fff",
    width: 0.02,
    points: [{ x: 0.1, y: 0.2 }],
  };
  const arrow: Annotation = {
    kind: "arrow",
    color: "#fff",
    width: 0.02,
    start: { x: 0.1, y: 0.2 },
    end: { x: 0.3, y: 0.4 },
  };
  const text: Annotation = { kind: "text", color: "#fff", size: 0.1, at: { x: 0.1, y: 0.2 }, text: "A" };
  const movedPen = translateAnnotation(pen, 0.2, -0.1);
  const movedArrow = translateAnnotation(arrow, 0.2, -0.1);
  const movedText = translateAnnotation(text, 0.2, -0.1);
  expect(movedPen.kind).toBe("pen");
  if (movedPen.kind === "pen") {
    expect(movedPen.points[0].x).toBeCloseTo(0.3);
    expect(movedPen.points[0].y).toBeCloseTo(0.1);
  }
  expect(movedArrow.kind).toBe("arrow");
  if (movedArrow.kind !== "pen" && movedArrow.kind !== "text") {
    expect(movedArrow.start.x).toBeCloseTo(0.3);
    expect(movedArrow.start.y).toBeCloseTo(0.1);
    expect(movedArrow.end.x).toBeCloseTo(0.5);
    expect(movedArrow.end.y).toBeCloseTo(0.3);
  }
  expect(movedText.kind).toBe("text");
  if (movedText.kind === "text") {
    expect(movedText.at.x).toBeCloseTo(0.3);
    expect(movedText.at.y).toBeCloseTo(0.1);
  }
});

test("selection box surrounds the annotation bounds", () => {
  const { ctx, calls } = mockContext();
  const text: Annotation = { kind: "text", color: "#fff", size: 0.1, at: { x: 0.2, y: 0.3 }, text: "Hi" };
  expect(annotationBounds(ctx, text, 100, 100)).toEqual({ left: 20, top: 30, right: 40, bottom: 40 });
  drawSelectionBox(ctx, text, 100, 100, "#3448f5");
  expect(calls.find((call) => call.method === "setLineDash")?.args).toEqual([[5, 4]]);
  expect(calls.find((call) => call.method === "strokeRect")?.args).toEqual([15, 25, 30, 20]);
});

test("pointFromEvent normalizes and clamps canvas coordinates", () => {
  const rect = { left: 10, top: 20, width: 100, height: 50 };
  expect(pointFromEvent({ clientX: 60, clientY: 45 }, rect)).toEqual({ x: 0.5, y: 0.5 });
  expect(pointFromEvent({ clientX: -50, clientY: 200 }, rect)).toEqual({ x: 0, y: 1 });
});

test("topmostTextAt ignores non-text annotations", () => {
  const { ctx } = mockContext();
  const annotations: Annotation[] = [
    { kind: "text", color: "#fff", size: 0.1, at: { x: 0.1, y: 0.1 }, text: "Hi" },
    {
      kind: "rectangle",
      color: "#fff",
      width: 0.02,
      start: { x: 0.05, y: 0.05 },
      end: { x: 0.5, y: 0.5 },
    },
  ];
  expect(topmostTextAt(ctx, annotations, { x: 0.2, y: 0.15 }, 100, 100)).toBe(0);
  expect(topmostTextAt(ctx, annotations, { x: 0.4, y: 0.4 }, 100, 100)).toBe(-1);
});

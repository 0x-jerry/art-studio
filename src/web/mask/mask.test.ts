import { expect, test } from "bun:test";
import { hasMaskPaint, maskCanvasSize, renderMaskExport, renderMaskPreview, type MaskStroke } from "./index";

interface Call {
  method: string;
  args: unknown[];
}

function mockContext() {
  const calls: Call[] = [];
  const record = (method: string, ...args: unknown[]) => calls.push({ method, args });
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    lineCap: "",
    lineJoin: "",
    globalCompositeOperation: "source-over",
    fillRect: (...args: number[]) => record("fillRect", ...args),
    clearRect: (...args: number[]) => record("clearRect", ...args),
    beginPath: () => record("beginPath"),
    moveTo: (x: number, y: number) => record("moveTo", x, y),
    lineTo: (x: number, y: number) => record("lineTo", x, y),
    stroke: () => record("stroke"),
    save: () => record("save"),
    restore: () => record("restore"),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const strokes: MaskStroke[] = [
  { mode: "paint", width: 0.1, points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }] },
  { mode: "erase", width: 0.05, points: [{ x: 0.5, y: 0.5 }] },
];

test("mask export paints white on black and replays erasers", () => {
  const { ctx, calls } = mockContext();
  renderMaskExport(ctx, strokes, 200, 100);
  expect(calls[0]).toEqual({ method: "save", args: [] });
  expect(calls.find((call) => call.method === "fillRect")?.args).toEqual([0, 0, 200, 100]);
  expect(ctx.fillStyle).toBe("#000");
  expect(calls.filter((call) => call.method === "stroke")).toHaveLength(2);
  expect(calls.filter((call) => call.method === "moveTo" || call.method === "lineTo").map((call) => call.args)).toEqual([
    [40, 20],
    [160, 80],
    [100, 50],
    [100.01, 50.01],
  ]);
  expect(ctx.lineWidth).toBe(10);
});

test("preview uses transparent background and destination-out erasers", () => {
  const { ctx, calls } = mockContext();
  renderMaskPreview(ctx, strokes, 200, 100, "#f00");
  expect(calls.some((call) => call.method === "clearRect")).toBe(true);
  expect(calls.some((call) => call.method === "fillRect")).toBe(false);
  expect(calls.filter((call) => call.method === "save").length).toBe(2);
  expect(ctx.strokeStyle).toBe("#f00");
});

test("mask paint detection ignores an all-black image", () => {
  expect(hasMaskPaint(new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255]))).toBe(false);
  expect(hasMaskPaint(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]))).toBe(true);
});

test("mask canvas size rounds to 16 and caps at 4096", () => {
  expect(maskCanvasSize(1024, 576)).toEqual({ width: 1024, height: 576 });
  expect(maskCanvasSize(1000, 1000)).toEqual({ width: 1008, height: 1008 });
  expect(maskCanvasSize(8000, 4000)).toEqual({ width: 4096, height: 2048 });
  expect(maskCanvasSize(1, 1)).toEqual({ width: 16, height: 16 });
});

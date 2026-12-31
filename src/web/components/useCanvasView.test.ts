import { expect, test } from "bun:test";
import { MAX_CANVAS_ZOOM, MIN_CANVAS_ZOOM, canvasRenderScale, zoomViewAt } from "./useCanvasView";

const rect = { left: 0, top: 0, width: 400, height: 200 };
const center = { x: 200, y: 100 };

test("zoom view keeps the cursor point fixed and clamps zoom", () => {
  const start = { zoom: 1, pan: { x: 0, y: 0 } };
  const next = zoomViewAt(start, 2, rect, 300, 100);
  expect(next).toEqual({ zoom: 2, pan: { x: -100, y: 0 } });

  const cursorInImage = (300 - center.x - next.pan.x) / next.zoom;
  expect(cursorInImage).toBe(100);

  expect(zoomViewAt(next, MAX_CANVAS_ZOOM + 5, rect, 300, 100).zoom).toBe(MAX_CANVAS_ZOOM);
  expect(zoomViewAt(next, MIN_CANVAS_ZOOM - 1, rect, 300, 100)).toEqual({
    zoom: MIN_CANVAS_ZOOM,
    pan: { x: 0, y: 0 },
  });
});

test("render scale increases with zoom and caps backing dimensions", () => {
  const display = { width: 800, height: 600 };
  expect(canvasRenderScale(display, 1, 1)).toBe(1);
  expect(canvasRenderScale(display, 2, 1)).toBe(2);
  expect(canvasRenderScale(display, 2, 2)).toBe(4);
  expect(canvasRenderScale(display, 8, 1) * 800).toBeLessThanOrEqual(4096);
});

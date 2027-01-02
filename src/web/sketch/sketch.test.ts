import { expect, test } from "bun:test";
import {
  addSketchStroke,
  buildSketchPayload,
  buildSketchPrompt,
  clearSketch,
  createSketchHistory,
  hasSketchMarks,
  normalizeSketchPoint,
  redoSketch,
  undoSketch,
} from "./index";
import { createLatestRunner } from "./latestRunner";

const stroke = (x: number) => ({
  mode: "pen" as const,
  width: 6,
  points: [{ x, y: 0.5 }],
});

test("sketch history supports add, undo, redo and undoable clear", () => {
  let history = createSketchHistory();
  history = addSketchStroke(history, stroke(0.1));
  history = addSketchStroke(history, stroke(0.2));
  expect(history.present).toHaveLength(2);
  history = undoSketch(history);
  expect(history.present).toHaveLength(1);
  history = addSketchStroke(history, stroke(0.3));
  expect(history.future).toHaveLength(0);
  history = clearSketch(history);
  expect(history.present).toHaveLength(0);
  history = undoSketch(history);
  expect(history.present).toHaveLength(2);
  history = redoSketch(history);
  expect(history.present).toHaveLength(0);
  expect(undoSketch(createSketchHistory())).toEqual(createSketchHistory());
});

test("normalizes points and detects sketch marks", () => {
  expect(
    normalizeSketchPoint(150, 50, { left: 100, top: 0, width: 200, height: 100 }),
  ).toEqual({ x: 0.25, y: 0.5 });
  expect(normalizeSketchPoint(-50, 500, { left: 0, top: 0, width: 100, height: 100 })).toEqual({
    x: 0,
    y: 1,
  });
  expect(hasSketchMarks([])).toBe(false);
  expect(hasSketchMarks([{ mode: "erase", width: 6, points: [{ x: 0, y: 0 }] }])).toBe(false);
  expect(hasSketchMarks([stroke(0.5)])).toBe(true);
});

test("builds wrapped prompt and sketch payload for allowed workflows", () => {
  expect(buildSketchPrompt("  a cat  ")).toBe(
    "Transform this hand-drawn sketch into a finished image. a cat",
  );
  expect(() => buildSketchPrompt("   ")).toThrow("Description is required");
  expect(
    buildSketchPayload({
      projectId: "project-1",
      projectRevision: 3,
      workflow: "dreamlite2-mobile",
      description: "a cat",
      width: 768,
      height: 1024,
      seed: 42,
      sketchDataUrl: "data:image/png;base64,AAAA",
    }),
  ).toEqual({
    project_id: "project-1",
    project_revision: 3,
    workflow: "dreamlite2-mobile",
    prompt: "Transform this hand-drawn sketch into a finished image. a cat",
    width: 768,
    height: 1024,
    seed: 42,
    input_images: ["data:image/png;base64,AAAA"],
  });
  expect(
    buildSketchPayload({
      projectId: "project-1",
      projectRevision: 1,
      workflow: "dreamlite2",
      description: "a cat",
      width: 1024,
      height: 1024,
      seed: null,
      sketchDataUrl: "data:image/png;base64,AAAA",
    }),
  ).not.toHaveProperty("seed");
  expect(() =>
    buildSketchPayload({
      projectId: "project-1",
      projectRevision: 1,
      workflow: "qwen-turbo" as never,
      description: "a cat",
      width: 1024,
      height: 1024,
      seed: null,
      sketchDataUrl: "data:image/png;base64,AAAA",
    }),
  ).toThrow("dreamlite2");
  expect(() =>
    buildSketchPayload({
      projectId: "project-1",
      projectRevision: 1,
      workflow: "dreamlite2",
      description: "a cat",
      width: 1000,
      height: 1024,
      seed: null,
      sketchDataUrl: "data:image/png;base64,AAAA",
    }),
  ).toThrow("multiple of 16");
});

test("latest runner keeps one active task and coalesces pending triggers", async () => {
  let active = 0;
  let maxActive = 0;
  let runs = 0;
  let release: (() => void) | null = null;
  const runner = createLatestRunner(async () => {
    runs++;
    active++;
    maxActive = Math.max(maxActive, active);
    if (runs === 1) {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
    active--;
  });
  const first = runner.trigger();
  await Promise.resolve();
  await runner.trigger();
  await runner.trigger();
  await runner.trigger();
  expect(runs).toBe(1);
  expect(maxActive).toBe(1);
  release!();
  await first;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(runs).toBe(2);
  expect(maxActive).toBe(1);
});

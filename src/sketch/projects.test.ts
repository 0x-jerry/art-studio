import { expect, test } from "bun:test";
import {
  closestSketchAspectRatio,
  DEFAULT_SKETCH_ASPECT_RATIO,
  DEFAULT_SKETCH_HEIGHT,
  DEFAULT_SKETCH_TITLE,
  DEFAULT_SKETCH_WIDTH,
  MAX_SKETCH_DESCRIPTION,
  normalizeSketchProjectInput,
  normalizeSketchStrokes,
  SketchValidationError,
} from "./projects";

test("normalizes valid sketch strokes and rounds precision", () => {
  expect(
    normalizeSketchStrokes([
      { mode: "pen", width: 6.1234, points: [{ x: 0.123456, y: 0.987654 }] },
      { mode: "erase", width: 12, points: [{ x: 0, y: 1 }] },
    ]),
  ).toEqual([
    { mode: "pen", width: 6.12, points: [{ x: 0.12346, y: 0.98765 }] },
    { mode: "erase", width: 12, points: [{ x: 0, y: 1 }] },
  ]);
});

test("rejects invalid sketch stroke shapes and limits", () => {
  expect(() => normalizeSketchStrokes("nope")).toThrow(SketchValidationError);
  expect(() => normalizeSketchStrokes([{ mode: "bad", width: 4, points: [{ x: 0, y: 0 }] }])).toThrow(
    SketchValidationError,
  );
  expect(() => normalizeSketchStrokes([{ mode: "pen", width: 0, points: [{ x: 0, y: 0 }] }])).toThrow(
    SketchValidationError,
  );
  expect(() => normalizeSketchStrokes([{ mode: "pen", width: 4, points: [] }])).toThrow(
    SketchValidationError,
  );
  expect(() => normalizeSketchStrokes([{ mode: "pen", width: 4, points: [{ x: 1.2, y: 0 }] }])).toThrow(
    SketchValidationError,
  );
  expect(() => normalizeSketchStrokes([{ mode: "pen", width: 4, points: [{ x: 0, y: 0 }] }].concat(
    Array.from({ length: 2000 }, () => ({ mode: "pen", width: 4, points: [{ x: 0, y: 0 }] })),
  ))).toThrow(SketchValidationError);
});

test("applies defaults and validates project fields", () => {
  expect(normalizeSketchProjectInput({})).toEqual({
    title: DEFAULT_SKETCH_TITLE,
    description: "",
    workflow: "dreamlite2",
    aspect_ratio: DEFAULT_SKETCH_ASPECT_RATIO,
    width: DEFAULT_SKETCH_WIDTH,
    height: DEFAULT_SKETCH_HEIGHT,
    seed: null,
    strokes: [],
  });
  expect(
    normalizeSketchProjectInput({
      title: "  My sketch  ",
      description: "a cat",
      workflow: "dreamlite2-mobile",
      strokes: [{ mode: "pen", width: 6, points: [{ x: 0.5, y: 0.5 }] }],
    }),
  ).toMatchObject({ title: "My sketch", description: "a cat", workflow: "dreamlite2-mobile" });
  expect(
    normalizeSketchProjectInput({ aspect_ratio: "9:16", seed: 42 }),
  ).toMatchObject({ aspect_ratio: "9:16", width: 720, height: 1280, seed: 42 });
  expect(normalizeSketchProjectInput({ seed: null })).toMatchObject({ seed: null });
  expect(() => normalizeSketchProjectInput({ workflow: "qwen-turbo" })).toThrow(SketchValidationError);
  expect(() => normalizeSketchProjectInput({ aspect_ratio: "5:4" })).toThrow(SketchValidationError);
  expect(closestSketchAspectRatio(768, 1280)).toBe("9:16");
  expect(() => normalizeSketchProjectInput({ seed: -1 })).toThrow(SketchValidationError);
  expect(() => normalizeSketchProjectInput({ title: "x".repeat(121) })).toThrow(SketchValidationError);
  expect(() =>
    normalizeSketchProjectInput({ description: "x".repeat(MAX_SKETCH_DESCRIPTION + 1) }),
  ).toThrow(SketchValidationError);
});

import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildOptimizationSystemPrompt,
  normalizeOptimizedPrompt,
  optimizeSketchPrompt,
  PromptOptimizerError,
  validatePromptOptimizeInput,
} from "./promptOptimizer";
import { SketchValidationError } from "./projects";

test("validates prompt optimization input", () => {
  expect(validatePromptOptimizeInput({ description: "  a cat  " })).toEqual({ description: "a cat" });
  expect(validatePromptOptimizeInput({ description: "a cat", workflow: "dreamlite2-mobile" })).toEqual({
    description: "a cat",
    workflow: "dreamlite2-mobile",
  });
  const sketch = "data:image/png;base64,iVBORw0KGgo=";
  expect(validatePromptOptimizeInput({ description: "a cat", sketch })).toEqual({
    description: "a cat",
    sketch,
  });
  expect(validatePromptOptimizeInput({ description: "a cat", direction: "  warm sunset  " })).toEqual({
    description: "a cat",
    direction: "warm sunset",
  });
  expect(validatePromptOptimizeInput({ description: "a cat", direction: "   " })).toEqual({
    description: "a cat",
  });
  expect(() => validatePromptOptimizeInput({ description: "x", direction: 42 })).toThrow(
    SketchValidationError,
  );
  expect(() =>
    validatePromptOptimizeInput({ description: "x", direction: "y".repeat(2001) }),
  ).toThrow(SketchValidationError);
  expect(validatePromptOptimizeInput({ description: "a cat", aspect_ratio: "16:9" })).toEqual({
    description: "a cat",
    aspect_ratio: "16:9",
  });
  expect(() => validatePromptOptimizeInput({ description: "x", aspect_ratio: "5:4" })).toThrow(
    SketchValidationError,
  );
  expect(() => validatePromptOptimizeInput({ description: "   " })).toThrow(SketchValidationError);
  expect(() => validatePromptOptimizeInput({ description: "x", workflow: "qwen-turbo" })).toThrow(
    SketchValidationError,
  );
  expect(() => validatePromptOptimizeInput({ description: "x", sketch: "data:image/jpeg;base64,AAAA" })).toThrow(
    SketchValidationError,
  );
  expect(() => validatePromptOptimizeInput({ description: "x", sketch: "data:image/png;base64,AAAA" })).toThrow(
    SketchValidationError,
  );
});

test("normalizes code-fenced output and rejects empty or overly long output", () => {
  expect(normalizeOptimizedPrompt("```\na cat\n```")).toBe("a cat");
  expect(normalizeOptimizedPrompt("  a cat  ")).toBe("a cat");
  expect(() => normalizeOptimizedPrompt("   ")).toThrow(PromptOptimizerError);
  expect(() => normalizeOptimizedPrompt("x".repeat(4001))).toThrow(PromptOptimizerError);
  expect(buildOptimizationSystemPrompt("dreamlite2-mobile")).toContain("DreamLite2 Mobile");
  expect(buildOptimizationSystemPrompt("dreamlite2", "warm sunset")).toContain("warm sunset");
  expect(buildOptimizationSystemPrompt("dreamlite2", undefined, "16:9")).toContain("16:9");
});

test("returns 503 without config and calls the model once with normalized output", async () => {
  const dir = mkdtempSync(join(tmpdir(), "artstudio-optimizer-"));
  const path = join(dir, "chat-config.json");
  try {
    await expect(
      optimizeSketchPrompt({ description: "a cat" }, { configPath: path }),
    ).rejects.toMatchObject({ status: 503 });

    writeFileSync(
      path,
      JSON.stringify({ baseUrl: "http://127.0.0.1:9/v1", model: "test-model" }),
    );
    let calls = 0;
    const sketch = "data:image/png;base64,iVBORw0KGgo=";
    const result = await optimizeSketchPrompt(
      {
        description: "a cat",
        workflow: "dreamlite2",
        sketch,
        direction: "warm sunset",
        aspect_ratio: "16:9",
      },
      {
        configPath: path,
        generate: async (options) => {
          calls++;
          expect(options.prompt).toContain("a cat");
          expect(options.prompt).toContain("16:9");
          expect(options.prompt).toContain("1280×720");
          expect(options.sketch).toBe(sketch);
          expect(options.system).toContain("warm sunset");
          expect(options.system).toContain("16:9");
          expect(options.maxOutputTokens).toBe(1200);
          return { text: "```\nA fluffy cat on a sofa, soft light\n```" };
        },
      },
    );
    expect(calls).toBe(1);
    expect(result).toEqual({ prompt: "A fluffy cat on a sofa, soft light" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

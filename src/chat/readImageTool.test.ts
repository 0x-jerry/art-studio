import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Generation } from "../db/types";
import {
  executeReadImageTool,
  loadGenerationImage,
  prepareImageForModel,
  toReadImageModelOutput,
  type ReadImageToolContext,
} from "./readImageTool";

const GENERATION_ID = "123e4567-e89b-42d3-a456-426614174002";

function makeGeneration(
  status: Generation["status"],
  overrides: Partial<Generation> = {},
): Generation {
  return {
    id: GENERATION_ID,
    prompt_id: null,
    workflow: "qwen-turbo",
    prompt: "a fox",
    negative_prompt: "",
    params: {
      width: 1024,
      height: 1024,
      steps: 8,
      batch_size: 1,
      filename_prefix: "chat",
    },
    status,
    progress: { value: status === "completed" ? 1 : 0, max: 1, node: null, percent: status === "completed" ? 100 : 0 },
    seed: 42,
    images: status === "completed" ? [{ filename: "result.png", subfolder: "", type: "output" }] : [],
    error: null,
    created_at: "2026-01-01T00:00:00.000Z",
    started_at: null,
    completed_at: status === "completed" ? "2026-01-01T00:00:01.000Z" : null,
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const LOADED = { bytes: new Uint8Array([1, 2, 3]), mime: "image/png", filename: "result.png" };

test("returns a generating notice immediately for queued or running generations", async () => {
  for (const status of ["queued", "running"] as const) {
    let generationCalls = 0;
    let imageCalls = 0;
    const context: ReadImageToolContext = {
      getGeneration: () => {
        generationCalls++;
        return makeGeneration(status);
      },
      loadImage: async () => {
        imageCalls++;
        return LOADED;
      },
    };
    const result = await executeReadImageTool({ generation_id: GENERATION_ID }, context);
    expect(result).toMatchObject({
      ok: true,
      generation_id: GENERATION_ID,
      status,
    });
    if (result.ok) expect(result.message).toContain(`still ${status}`);
    expect(generationCalls).toBe(1);
    expect(imageCalls).toBe(0);
  }
});

test("reads a completed generation and reports errors for missing or failed ones", async () => {
  let loadedIndex = -1;
  const completed = makeGeneration("completed");
  const result = await executeReadImageTool(
    { generation_id: GENERATION_ID, image_index: 1 },
    {
      getGeneration: () => completed,
      loadImage: async (_generation, imageIndex) => {
        loadedIndex = imageIndex;
        return LOADED;
      },
    },
  );
  expect(result).toEqual({
    ok: true,
    generation_id: GENERATION_ID,
    status: "completed",
    image_index: 1,
    filename: "result.png",
    mime: "image/png",
    message: "Image loaded for inspection.",
  });
  expect(loadedIndex).toBe(1);

  expect(
    await executeReadImageTool({ generation_id: GENERATION_ID }, { getGeneration: () => undefined }),
  ).toEqual({ ok: false, error: "Generation not found" });

  const failed = makeGeneration("failed", { error: "boom" });
  expect(
    await executeReadImageTool({ generation_id: GENERATION_ID }, { getGeneration: () => failed }),
  ).toEqual({ ok: false, error: "Generation failed: boom" });
});

test("validates tool input and rejects invalid image selections", async () => {
  expect((await executeReadImageTool({ generation_id: "not-a-generation" })).ok).toBe(false);
  expect((await executeReadImageTool({ generation_id: GENERATION_ID, image_index: -1 })).ok).toBe(false);

  const completed = makeGeneration("completed");
  expect(
    await executeReadImageTool(
      { generation_id: GENERATION_ID, image_index: 2 },
      { getGeneration: () => completed, loadImage: (generation, index) => loadGenerationImage(generation, index, "unused") },
    ),
  ).toEqual({ ok: false, error: "image_index must be between 0 and 0" });

  const video = makeGeneration("completed", {
    images: [{ filename: "clip.mp4", subfolder: "", type: "output" }],
  });
  expect(
    await executeReadImageTool(
      { generation_id: GENERATION_ID },
      { getGeneration: () => video, loadImage: (generation, index) => loadGenerationImage(generation, index, "unused") },
    ),
  ).toEqual({ ok: false, error: "Generation output is a video, not an image" });
});

test("reads generated image bytes from the output directory", async () => {
  const dir = mkdtempSync(join(tmpdir(), "artstudio-read-image-"));
  try {
    writeFileSync(join(dir, "result.png"), new Uint8Array([137, 80, 78, 71]));
    const loaded = await loadGenerationImage(makeGeneration("completed"), 0, dir);
    expect(loaded).toEqual({
      bytes: new Uint8Array([137, 80, 78, 71]),
      mime: "image/png",
      filename: "result.png",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("maps completed images to multipart model output and pending results to text", async () => {
  const completed = makeGeneration("completed");
  const output = await executeReadImageTool(
    { generation_id: GENERATION_ID },
    { getGeneration: () => completed, loadImage: async () => LOADED },
  );
  const modelOutput = await toReadImageModelOutput(output, {
    getGeneration: () => completed,
    loadImage: async () => LOADED,
  });
  expect(modelOutput.type).toBe("content");
  if (modelOutput.type !== "content") return;
  expect(modelOutput.value).toHaveLength(2);
  expect(modelOutput.value[0]).toMatchObject({ type: "text" });
  expect(modelOutput.value[1]).toEqual({
    type: "file",
    data: { type: "data", data: LOADED.bytes },
    mediaType: "image/png",
  });

  const pending = await executeReadImageTool(
    { generation_id: GENERATION_ID },
    { getGeneration: () => makeGeneration("running") },
  );
  const pendingOutput = await toReadImageModelOutput(pending);
  expect(pendingOutput.type).toBe("text");
  if (pendingOutput.type === "text") expect(pendingOutput.value).toContain("still running");

  const failed = await toReadImageModelOutput({ ok: false, error: "Generation not found" });
  expect(failed).toEqual({ type: "text", value: "Could not read image: Generation not found" });
});

test("downscales large images for the model and keeps smaller ones untouched", async () => {
  const pixelPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/l7Z6WQAAAABJRU5ErkJggg==",
    "base64",
  );
  const large = await new Bun.Image(pixelPng).resize(2048, 1024).png().bytes();
  const prepared = await prepareImageForModel(large, "image/png");
  expect(prepared.mime).toBe("image/webp");
  expect(prepared.bytes.length).toBeLessThan(large.length);
  const metadata = await new Bun.Image(prepared.bytes).metadata();
  expect(metadata.width).toBe(768);
  expect(metadata.height).toBe(384);

  const unchanged = await prepareImageForModel(new Uint8Array([1, 2, 3]), "image/png");
  expect(unchanged).toEqual({ bytes: new Uint8Array([1, 2, 3]), mime: "image/png" });
});

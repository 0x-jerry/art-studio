import { expect, test } from "bun:test";
import type { Generation } from "../db/types";
import type { GenerateInput } from "../types";
import {
  createGenerationLimiter,
  defaultWorkflowId,
  executeImageTool,
  imageWorkflows,
  streamImageTool,
  type ImageToolContext,
} from "./imageTool";

const GENERATION_ID = "123e4567-e89b-42d3-a456-426614174002";
const ATTACHMENT_A = "123e4567-e89b-42d3-a456-426614174000.png";
const ATTACHMENT_B = "123e4567-e89b-42d3-a456-426614174001.jpg";

function makeGeneration(
  input: GenerateInput,
  seed = 42,
  status: Generation["status"] = "completed",
  error: string | null = null,
): Generation {
  return {
    id: GENERATION_ID,
    prompt_id: null,
    workflow: input.workflow ?? "qwen-turbo",
    prompt: input.prompt ?? "",
    negative_prompt: input.negative_prompt ?? "",
    params: {
      width: input.width ?? 1024,
      height: input.height ?? 1024,
      steps: input.steps ?? 8,
      batch_size: input.batch_size ?? 1,
      filename_prefix: input.filename_prefix ?? "chat",
      ...(input.cfg !== undefined ? { cfg: input.cfg } : {}),
      ...(input.resolution !== undefined ? { resolution: input.resolution } : {}),
      ...(input.steppe_scale !== undefined ? { steppe_scale: input.steppe_scale } : {}),
      ...(input.input_images ? { input_images: [].concat(input.input_images) } : {}),
      ...(input.denoise !== undefined ? { denoise: input.denoise } : {}),
    },
    status,
    progress: {
      value: status === "completed" ? 1 : 0,
      max: 1,
      node: null,
      percent: status === "completed" ? 100 : 0,
    },
    seed: input.seed ?? seed,
    images:
      status === "completed"
        ? [{ filename: "result.png", subfolder: "", type: "output", url: "/api/image?filename=result.png" }]
        : [],
    error,
    created_at: "2026-01-01T00:00:00.000Z",
    started_at: null,
    completed_at: status === "completed" ? "2026-01-01T00:00:01.000Z" : null,
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function context(limit = 4, overrides: Partial<ImageToolContext> = {}): ImageToolContext {
  return {
    attachments: new Map([
      [ATTACHMENT_A, { dataUrl: "data:image/png;base64,AAA", mime: "image/png", size: 3 }],
      [ATTACHMENT_B, { dataUrl: "data:image/jpeg;base64,BBB", mime: "image/jpeg", size: 3 }],
    ]),
    limiter: createGenerationLimiter(limit),
    ...overrides,
  };
}

test("exposes only image workflows and prefers qwen-turbo", () => {
  const workflows = imageWorkflows();
  expect(workflows.some((workflow) => workflow.id === "qwen-turbo")).toBe(true);
  expect(workflows.some((workflow) => workflow.id === "wan22-5b")).toBe(false);
  expect(defaultWorkflowId()).toBe("qwen-turbo");
});

test("defaults workflow and strips unknown fields", async () => {
  const calls: GenerateInput[] = [];
  const result = await executeImageTool(
    { prompt: "  a cozy room  ", filename_prefix: "hack", length: 100 },
    context(),
    async (input) => {
      calls.push(input);
      return makeGeneration(input);
    },
  );
  expect(result.ok).toBe(true);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toEqual({ prompt: "a cozy room", workflow: "qwen-turbo" });
});

test("rejects invalid workflows and parameter bounds without queueing", async () => {
  let calls = 0;
  const submit = async (input: GenerateInput) => {
    calls++;
    return makeGeneration(input);
  };
  expect((await executeImageTool({ prompt: "x", workflow: "wan22-5b" }, context(), submit)).ok).toBe(false);
  expect((await executeImageTool({ prompt: "x", width: 513 }, context(), submit)).ok).toBe(false);
  expect((await executeImageTool({ prompt: "x", batch_size: 5 }, context(), submit)).ok).toBe(false);
  expect((await executeImageTool({ prompt: "" }, context(), submit)).ok).toBe(false);
  expect(calls).toBe(0);
});

test("maps attachment ids to data URLs and forwards edit parameters", async () => {
  const calls: GenerateInput[] = [];
  const result = await executeImageTool(
    {
      prompt: "watercolor edit",
      workflow: "qwen-turbo",
      input_image_ids: [ATTACHMENT_A, ATTACHMENT_B],
      denoise: 0.5,
      resolution: 1024,
      seed: 7,
    },
    context(),
    async (input) => {
      calls.push(input);
      return makeGeneration(input, 7);
    },
  );
  expect(result).toMatchObject({ ok: true, generation_id: GENERATION_ID, seed: 7 });
  expect(calls[0].input_images).toEqual([
    "data:image/png;base64,AAA",
    "data:image/jpeg;base64,BBB",
  ]);
  expect(calls[0].denoise).toBe(0.5);
  expect(calls[0].resolution).toBe(1024);
});

test("omits input_images and denoise when no attachment is referenced", async () => {
  const calls: GenerateInput[] = [];
  await executeImageTool({ prompt: "plain", denoise: 0.5 }, context(), async (input) => {
    calls.push(input);
    return makeGeneration(input);
  });
  expect(calls[0].input_images).toBeUndefined();
  expect(calls[0].denoise).toBeUndefined();
});

test("rejects unknown, duplicate and excessive attachment ids", async () => {
  const submit = async (input: GenerateInput) => makeGeneration(input);
  expect((await executeImageTool({ prompt: "x", input_image_ids: ["missing"] }, context(), submit)).ok).toBe(false);
  expect(
    (await executeImageTool({ prompt: "x", input_image_ids: [ATTACHMENT_A, ATTACHMENT_A] }, context(), submit)).ok,
  ).toBe(false);
  expect(
    (
      await executeImageTool(
        { prompt: "x", workflow: "moss-turbo", input_image_ids: [ATTACHMENT_A, ATTACHMENT_B] },
        context(),
        submit,
      )
    ).ok,
  ).toBe(false);
});

test("reserves generation slots synchronously and releases failures", async () => {
  const ctx = context(1);
  let shouldFail = true;
  let calls = 0;
  const submit = async (input: GenerateInput) => {
    calls++;
    if (shouldFail) throw new Error("queue failed");
    return makeGeneration(input);
  };
  const failed = await executeImageTool({ prompt: "first" }, ctx, submit);
  expect(failed).toEqual({ ok: false, error: "queue failed" });
  shouldFail = false;
  expect((await executeImageTool({ prompt: "second" }, ctx, submit)).ok).toBe(true);
  expect((await executeImageTool({ prompt: "third" }, ctx, submit)).ok).toBe(false);
  expect(calls).toBe(2);
});

test("forwards steppe_scale on supported workflows and rejects unsupported ones", async () => {
  const calls: GenerateInput[] = [];
  const submit = async (input: GenerateInput) => {
    calls.push(input);
    return makeGeneration(input);
  };
  const ok = await executeImageTool({ prompt: "x", workflow: "qwen-turbo", steppe_scale: 2 }, context(), submit);
  expect(ok).toMatchObject({ ok: true, params: { steppe_scale: 2 } });
  expect(calls[0].steppe_scale).toBe(2);
  const rejected = await executeImageTool({ prompt: "x", workflow: "wan22-5b", steppe_scale: 2 }, context(), submit);
  expect(rejected).toEqual({ ok: false, error: "Unknown image workflow: wan22-5b" });
  expect(calls).toHaveLength(1);
});

test("waits for queued and running generations to complete", async () => {
  const input: GenerateInput = { prompt: "a fox", workflow: "qwen-turbo" };
  const statuses: Generation["status"][] = ["queued", "running", "completed"];
  let polls = 0;
  const ctx = context(4, {
    pollIntervalMs: 1,
    getGeneration: () => {
      const status = statuses[Math.min(polls, statuses.length - 1)];
      polls++;
      return makeGeneration(input, 42, status);
    },
  });
  const result = await executeImageTool({ prompt: "a fox" }, ctx, async () =>
    makeGeneration(input, 42, "queued"),
  );
  expect(polls).toBe(3);
  expect(result).toMatchObject({
    ok: true,
    generation_id: GENERATION_ID,
    status: "completed",
    message: "Generation completed with 1 image(s). Use read_image to inspect the result.",
  });
});

test("reports failed generations and releases the slot", async () => {
  const input: GenerateInput = { prompt: "a fox" };
  let failed = true;
  const ctx = context(1, {
    pollIntervalMs: 1,
    getGeneration: () => makeGeneration(input, 42, failed ? "failed" : "completed", failed ? "boom" : null),
  });
  const submit = async () => makeGeneration(input, 42, "queued");
  const result = await executeImageTool({ prompt: "a fox" }, ctx, submit);
  expect(result).toEqual({ ok: false, error: "Generation failed: boom" });
  failed = false;
  expect((await executeImageTool({ prompt: "a fox" }, ctx, submit)).ok).toBe(true);
});

test("stops waiting when the turn is aborted", async () => {
  const input: GenerateInput = { prompt: "a fox" };
  const controller = new AbortController();
  let polls = 0;
  const ctx = context(4, {
    pollIntervalMs: 1,
    getGeneration: () => {
      polls++;
      controller.abort();
      return makeGeneration(input, 42, "running");
    },
  });
  const result = await executeImageTool(
    { prompt: "a fox" },
    ctx,
    async () => makeGeneration(input, 42, "queued"),
    controller.signal,
  );
  expect(result).toEqual({ ok: false, error: "Stopped while waiting for the generation to finish" });
  expect(polls).toBe(1);
});

test("streams the generation id before waiting for completion", async () => {
  const input: GenerateInput = { prompt: "a fox", workflow: "qwen-turbo" };
  let polls = 0;
  const ctx = context(4, {
    pollIntervalMs: 1,
    getGeneration: () => makeGeneration(input, 42, ++polls < 2 ? "running" : "completed"),
  });
  const outputs = [];
  for await (const output of streamImageTool({ prompt: "a fox" }, ctx, async () =>
    makeGeneration(input, 42, "queued"),
  )) {
    outputs.push(output);
  }
  expect(outputs).toHaveLength(2);
  expect(outputs[0]).toMatchObject({ ok: true, generation_id: GENERATION_ID, status: "queued" });
  expect(outputs[1]).toMatchObject({ ok: true, generation_id: GENERATION_ID, status: "completed" });
});

const MASK_ID = "123e4567-e89b-42d3-a456-426614174003.png";
const JPEG_MASK_ID = "123e4567-e89b-42d3-a456-426614174004.jpg";

function maskContext() {
  const ctx = context();
  ctx.attachments.set(MASK_ID, {
    dataUrl: "data:image/png;base64,MASK",
    mime: "image/png",
    size: 4,
    isMask: true,
  });
  ctx.attachments.set(JPEG_MASK_ID, {
    dataUrl: "data:image/jpeg;base64,MASK",
    mime: "image/jpeg",
    size: 4,
    isMask: true,
  });
  return ctx;
}

test("forwards a marked PNG mask separately from source input images", async () => {
  const calls: GenerateInput[] = [];
  const result = await executeImageTool(
    {
      prompt: "replace the sign",
      workflow: "qwen-turbo",
      input_image_ids: [ATTACHMENT_A],
      mask_image_id: MASK_ID,
    },
    maskContext(),
    async (input) => {
      calls.push(input);
      return makeGeneration(input);
    },
  );
  expect(result.ok).toBe(true);
  expect(calls[0].input_images).toEqual(["data:image/png;base64,AAA"]);
  expect(calls[0].mask_image).toBe("data:image/png;base64,MASK");
});

test("rejects invalid mask attachment combinations", async () => {
  let calls = 0;
  const submit = async (input: GenerateInput) => {
    calls++;
    return makeGeneration(input);
  };
  const run = (args: Record<string, unknown>) => executeImageTool(args, maskContext(), submit);
  expect((await run({ prompt: "x", input_image_ids: [ATTACHMENT_A], mask_image_id: "missing" })).ok).toBe(false);
  expect((await run({ prompt: "x", input_image_ids: [ATTACHMENT_A], mask_image_id: ATTACHMENT_A })).ok).toBe(false);
  expect((await run({ prompt: "x", input_image_ids: [ATTACHMENT_A], mask_image_id: JPEG_MASK_ID })).ok).toBe(false);
  expect((await run({ prompt: "x", mask_image_id: MASK_ID })).ok).toBe(false);
  expect(
    (await run({ prompt: "x", input_image_ids: [ATTACHMENT_A, MASK_ID], mask_image_id: MASK_ID })).ok,
  ).toBe(false);
  expect((await run({ prompt: "x", input_image_ids: [MASK_ID] })).ok).toBe(false);
  expect(
    (
      await run({
        prompt: "x",
        workflow: "qwen-turbo",
        input_image_ids: [ATTACHMENT_A],
        mask_image_id: MASK_ID,
        steppe_scale: 2,
      })
    ).ok,
  ).toBe(false);
  expect(calls).toBe(0);
});

import { expect, test } from "bun:test";
import { dreamlite2, dreamlite2Mobile } from "./dreamlite2";
import { flux3Klein } from "./flux3-klein";
import { ideogram46 } from "./ideogram-46";
import { mossTurbo } from "./moss-turbo";
import { batchSeeds, normalizeInput, resolveParams, ValidationError } from "./params";
import { qwenBase } from "./qwen-base";
import { qwenTurbo } from "./qwen-turbo";
import { wan225b } from "./wan22-5b";
import { zImageTurbo } from "./z-image-turbo";
import { listWorkflows } from "./index";

const presets = [dreamlite2, dreamlite2Mobile, qwenTurbo, qwenBase, ideogram46, flux3Klein, mossTurbo, zImageTurbo, wan225b];

test("workflow defaults do not control batch size", () => {
  for (const workflow of listWorkflows()) {
    expect("batch_size" in workflow.defaults).toBe(false);
  }
  expect(resolveParams(qwenTurbo, { prompt: "test" }).batchSize).toBe(1);
});

test("batchSeeds increments the seed by one per item", () => {
  expect(batchSeeds(42, 3)).toEqual([42, 43, 44]);
  expect(batchSeeds(42, 1)).toEqual([42]);
});

test("rejects a batch whose last seed would exceed the safe integer range", () => {
  expect(() =>
    resolveParams(qwenTurbo, {
      prompt: "test",
      seed: Number.MAX_SAFE_INTEGER,
      batch_size: 2,
    }),
  ).toThrow(ValidationError);
});

test.each(presets.map((preset) => [preset.id, preset] as const))(
  "%s builds a single-item graph with the requested seed",
  (_id, preset) => {
    const params = resolveParams(
      preset,
      normalizeInput({ prompt: "test", seed: 100, batch_size: 3 }),
    );
    const graph = preset.build(params);
    const seedInputs: number[] = [];

    for (const node of Object.values(graph)) {
      if ("batch_size" in node.inputs) expect(node.inputs.batch_size).toBe(1);
      if ("amount" in node.inputs) expect(node.inputs.amount).toBe(1);
      if (typeof node.inputs.seed === "number") seedInputs.push(node.inputs.seed);
      if (typeof node.inputs.noise_seed === "number") seedInputs.push(node.inputs.noise_seed);
    }

    expect(seedInputs).toEqual([100]);
  },
);

test("steppe graphs reuse the item seed and keep batch sizes at one", () => {
  for (const preset of presets.filter((item) => item.steppe)) {
    const params = resolveParams(
      preset,
      normalizeInput({ prompt: "test", seed: 100, batch_size: 3, steppe_scale: 2 }),
    );
    const graph = preset.build(params);
    const seedInputs: number[] = [];
    for (const node of Object.values(graph)) {
      if ("batch_size" in node.inputs) expect(node.inputs.batch_size).toBe(1);
      if ("amount" in node.inputs) expect(node.inputs.amount).toBe(1);
      if (typeof node.inputs.seed === "number") seedInputs.push(node.inputs.seed);
      if (typeof node.inputs.noise_seed === "number") seedInputs.push(node.inputs.noise_seed);
    }
    expect(seedInputs).toEqual([100, 100, 100]);
  }
});

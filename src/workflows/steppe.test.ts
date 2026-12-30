import { expect, test } from "bun:test";
import { flux3Klein } from "./flux3-klein";
import { ideogram46 } from "./ideogram-46";
import { mossTurbo } from "./moss-turbo";
import { normalizeInput, resolveParams, ValidationError } from "./params";
import { qwenBase } from "./qwen-base";
import { qwenTurbo } from "./qwen-turbo";
import { wan225b } from "./wan22-5b";
import { zImageTurbo } from "./z-image-turbo";

const supported = [qwenTurbo, qwenBase, flux3Klein, ideogram46, mossTurbo, zImageTurbo];

test("supported workflows expose Steppe scales and default graphs stay unchanged", () => {
  for (const preset of supported) {
    expect(preset.steppe).toBeDefined();
    const params = resolveParams(preset, { prompt: "test" });
    expect(params.steppeScale).toBeUndefined();
    const graph = preset.build(params);
    const classes = Object.values(graph).map((node) => node.class_type);
    expect(classes.some((type) => type.startsWith("Steppe"))).toBe(false);
    expect(classes).toContain("VAEDecode");
    expect(classes.filter((type) => type === "SaveImage")).toHaveLength(1);
  }
});

test("Steppe graph wires translator, upscale and decode for each workflow", () => {
  const cases: [typeof qwenTurbo, string, boolean][] = [
    [qwenTurbo, "steppe_qwen_image_2_1_to_ayvae_2d_100M_1step.safetensors", true],
    [qwenBase, "steppe_qwen_image_2_1_to_ayvae_2d_100M_1step.safetensors", true],
    [flux3Klein, "steppe_flux_2_to_ayvae_2d_100M_1step.safetensors", false],
    [ideogram46, "steppe_flux_2_to_ayvae_2d_100M_1step.safetensors", false],
    [mossTurbo, "steppe_flux_2_to_ayvae_2d_100M_1step.safetensors", false],
    [zImageTurbo, "steppe_flux_1_to_ayvae_2d_100M_1step.safetensors", false],
  ];

  for (const [preset, translator, alpha] of cases) {
    const params = resolveParams(preset, { prompt: "test", seed: 42, steppe_scale: 2 });
    const graph = preset.build(params);
    const classes = Object.values(graph).map((node) => node.class_type);
    expect(classes).not.toContain("VAEDecode");
    expect(classes.filter((type) => type === "SaveImage")).toHaveLength(1);
    expect(classes.filter((type) => type.startsWith("Steppe"))).toHaveLength(6);

    const translatorNode = Object.values(graph).find((node) => node.class_type === "SteppeLoadTranslator");
    expect(translatorNode?.inputs.model_name).toBe(translator);
    const upscaleNode = Object.values(graph).find((node) => node.class_type === "SteppeUpscaleLatent");
    expect(upscaleNode?.inputs).toMatchObject({
      spatial: true,
      temporal: false,
      repeats: 1,
      seed: 42,
    });
    const translateNode = Object.values(graph).find((node) => node.class_type === "SteppeTranslateLatent");
    expect(translateNode?.inputs.seed).toBe(42);
    const decodeNode = Object.values(graph).find((node) => node.class_type === "SteppeAyVAEDecode");
    expect(decodeNode?.inputs.decode_alpha).toBe(alpha);
    const saveNode = Object.values(graph).find((node) => node.class_type === "SaveImage");
    expect(saveNode?.inputs.filename_prefix).toBe(params.filenamePrefix);

    const seeds = Object.values(graph).flatMap((node) => {
      const values: unknown[] = [node.inputs.seed, node.inputs.noise_seed];
      return values.filter((seed): seed is number => typeof seed === "number");
    });
    expect(seeds).toEqual([42, 42, 42]);
  }
});

test("4x sets two upscale passes and reference edits still target the sampled latent", () => {
  const params32 = resolveParams(qwenTurbo, {
    prompt: "test",
    steppe_scale: 4,
    seed: 7,
    input_images: ["ref.png"],
  });
  const graph = qwenTurbo.build(params32);
  const upscaleNode = Object.values(graph).find((node) => node.class_type === "SteppeUpscaleLatent");
  expect(upscaleNode?.inputs.repeats).toBe(2);
  const translateNode = Object.values(graph).find((node) => node.class_type === "SteppeTranslateLatent");
  expect(translateNode?.inputs.latent).toEqual(["5", 0]);
  expect(Object.values(graph).some((node) => node.class_type === "LoadImage")).toBe(true);
});

test("Steppe translates the same latent the native VAE decode consumes", () => {
  for (const preset of supported) {
    const base = resolveParams(preset, { prompt: "test", seed: 42 });
    const plainGraph = preset.build(base);
    const decodeNode = Object.values(plainGraph).find((node) => node.class_type === "VAEDecode");
    const steppeGraph = preset.build(resolveParams(preset, { prompt: "test", seed: 42, steppe_scale: 2 }));
    const translateNode = Object.values(steppeGraph).find((node) => node.class_type === "SteppeTranslateLatent");
    expect(translateNode?.inputs.latent).toEqual(decodeNode?.inputs.samples);
  }
});

test("steppe_scale validation rejects bad values and unsupported workflows", () => {
  expect(resolveParams(qwenTurbo, { prompt: "test", steppe_scale: 1 }).steppeScale).toBeUndefined();
  expect(resolveParams(qwenTurbo, { prompt: "test", steppe_scale: 2 }).steppeScale).toBe(2);
  expect(resolveParams(qwenTurbo, { prompt: "test", steppe_scale: 4 }).steppeScale).toBe(4);

  for (const bad of [0, 3, 5, 1.5]) {
    expect(() => resolveParams(qwenTurbo, { prompt: "test", steppe_scale: bad })).toThrow(ValidationError);
  }
  expect(wan225b.steppe).toBeUndefined();
  expect(() => resolveParams(wan225b, { prompt: "test", steppe_scale: 2 })).toThrow(ValidationError);
  expect(resolveParams(wan225b, { prompt: "test", steppe_scale: 1 }).steppeScale).toBeUndefined();
});

test("normalized input keeps steppe_scale", () => {
  const params = resolveParams(qwenTurbo, normalizeInput({ prompt: "test", steppe_scale: 2 }));
  expect(params.steppeScale).toBe(2);
});

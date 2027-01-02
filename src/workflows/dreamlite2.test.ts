import { expect, test } from "bun:test";
import { dreamlite2, dreamlite2Mobile } from "./dreamlite2";
import { normalizeInput, resolveParams, ValidationError } from "./params";
import type { WorkflowPreset } from "./types";

function graphFor(preset: WorkflowPreset, input: Parameters<typeof normalizeInput>[0]) {
  return preset.build(resolveParams(preset, normalizeInput(input)));
}

test("dreamlite2 builds a base T2I graph with rounded dimensions and model defaults", () => {
  const params = resolveParams(dreamlite2, normalizeInput({ prompt: "a cat", seed: 42, width: 496, height: 288 }));
  expect(params.steps).toBe(20);
  expect(params.cfg).toBe(7.5);

  const graph = dreamlite2.build(params);
  expect(graph["1"]).toEqual({
    class_type: "DreamLite2TransformerLoader",
    inputs: { model_name: "DreamLite2-base.safetensors", weight_dtype: "default" },
  });
  expect(graph["1te"]).toEqual({
    class_type: "DreamLite2TextEncoderLoader",
    inputs: { text_encoder_name: "DreamLite2-Qwen3.5-0.8B.safetensors", weight_dtype: "default" },
  });
  expect(graph["1vae"]).toEqual({
    class_type: "DreamLite2VaeLoader",
    inputs: { vae_name: "DreamLite2-TAEF2.safetensors" },
  });
  expect(graph["2"]).toEqual({
    class_type: "DreamLite2Generate",
    inputs: {
      transformer: ["1", 0],
      text_encoder: ["1te", 0],
      vae: ["1vae", 0],
      prompt: "a cat",
      negative_prompt: "",
      width: 512,
      height: 288,
      steps: 20,
      guidance_scale: 7.5,
      seed: 42,
    },
  });
  expect(graph["3"]).toEqual({
    class_type: "SaveImage",
    inputs: { filename_prefix: "dreamlite2", images: ["2", 0] },
  });
});

test("dreamlite2 edit uses the first image as source and honors width and height", () => {
  const graph = graphFor(dreamlite2, {
    prompt: "make it blue",
    seed: 7,
    width: 1280,
    height: 720,
    input_images: ["source.png"],
  });
  expect(graph["2"].class_type).toBe("DreamLite2Edit");
  expect(graph["2"].inputs).toEqual({
    transformer: ["1", 0],
    text_encoder: ["1te", 0],
    vae: ["1vae", 0],
    image: ["img1", 0],
    prompt: "make it blue",
    negative_prompt: "",
    width: 1280,
    height: 736,
    steps: 20,
    text_guidance_scale: 4.0,
    image_guidance_scale: 1.5,
    seed: 7,
  });
  expect(Object.keys(graph).some((id) => id.startsWith("reference_images."))).toBe(false);
});

test("dreamlite2 edit uses default width and height when omitted", () => {
  const graph = graphFor(dreamlite2, {
    prompt: "make it blue",
    seed: 7,
    input_images: ["source.png"],
  });
  expect(graph["2"].inputs.width).toBe(1024);
  expect(graph["2"].inputs.height).toBe(1024);
});

test("dreamlite2 compose wires ordered reference images and honors cfg as text guidance", () => {
  const graph = graphFor(dreamlite2, {
    prompt: "compose them",
    cfg: 6,
    input_images: ["one.png", "two.png", "three.png"],
  });
  expect(graph["2"].inputs.image).toEqual(["img1", 0]);
  expect(graph["2"].inputs["reference_images.reference_image_0"]).toEqual(["img2", 0]);
  expect(graph["2"].inputs["reference_images.reference_image_1"]).toEqual(["img3", 0]);
  expect(graph["2"].inputs.text_guidance_scale).toBe(6);
  expect(graph["2"].inputs.image_guidance_scale).toBe(1.5);
});

test("dreamlite2 accepts nine inputs and rejects a tenth", () => {
  const nine = Array.from({ length: 9 }, (_, index) => `img${index}.png`);
  const graph = graphFor(dreamlite2, { prompt: "compose", input_images: nine });
  expect(graph["2"].inputs["reference_images.reference_image_7"]).toEqual(["img9", 0]);
  expect(graph["2"].inputs["reference_images.reference_image_8"]).toBeUndefined();

  const ten = [...nine, "extra.png"];
  expect(() => resolveParams(dreamlite2, normalizeInput({ prompt: "compose", input_images: ten }))).toThrow(
    ValidationError,
  );
});

test("dreamlite2 mobile uses the mobile checkpoint and 4-step CFG-free defaults", () => {
  expect(dreamlite2Mobile.defaults).toMatchObject({
    width: 1024,
    height: 1024,
    steps: 4,
    cfg: 1.0,
    filenamePrefix: "dreamlite2_mobile",
  });
  const t2i = graphFor(dreamlite2Mobile, { prompt: "a dog", seed: 9 });
  expect(t2i["1"].inputs.model_name).toBe("DreamLite2-mobile.safetensors");
  expect(t2i["2"].class_type).toBe("DreamLite2Generate");
  expect(t2i["2"].inputs.steps).toBe(4);
  expect(t2i["2"].inputs.guidance_scale).toBe(1.0);

  const edit = graphFor(dreamlite2Mobile, { prompt: "edit it", input_images: ["source.png"] });
  expect(edit["2"].class_type).toBe("DreamLite2Edit");
  expect(edit["2"].inputs.steps).toBe(4);
});

test("dreamlite2 rejects masks and Steppe and ignores denoise for edits", () => {
  for (const preset of [dreamlite2, dreamlite2Mobile]) {
    expect(preset.supportsMask).toBe(false);
    expect(preset.steppe).toBeUndefined();
    expect(() =>
      resolveParams(
        preset,
        normalizeInput({
          prompt: "test",
          input_images: ["source.png"],
          mask_image: "data:image/png;base64,AAAA",
        }),
      ),
    ).toThrow(ValidationError);
    expect(() =>
      resolveParams(preset, normalizeInput({ prompt: "test", steppe_scale: 2 })),
    ).toThrow(ValidationError);
    const params = resolveParams(
      preset,
      normalizeInput({ prompt: "test", input_images: ["source.png"], denoise: 0.4 }),
    );
    expect(params.denoise).toBe(1.0);
  }
});

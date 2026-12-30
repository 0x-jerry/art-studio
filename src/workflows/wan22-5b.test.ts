import { expect, test } from "bun:test";
import { normalizeInput, resolveParams } from "./params";
import { wan225b } from "./wan22-5b";

const base = {
  prompt: "a cat surfing",
  negativePrompt: "",
  width: 854,
  height: 480,
  steps: 20,
  seed: 1,
  filenamePrefix: "wan22_5b",
  cfg: 5,
  length: 50,
  fps: 24,
};

test("wan22 5b t2v uses the base model and normalizes size and length", () => {
  const graph = wan225b.build(base);
  const latent = graph["8"].inputs;
  expect(latent.width).toBe(864);
  expect(latent.height).toBe(480);
  expect(latent.length).toBe(49);
  expect(latent.start_image).toBeUndefined();
  expect(graph["9"]).toBeUndefined();
  expect(graph["7"].inputs.model).toEqual(["1", 0]);
  expect(graph["10"].inputs.sampler_name).toBe("uni_pc");
  expect(graph["13"].class_type).toBe("SaveVideo");
  expect(graph["12"].inputs.fps).toBe(24);
});

test("wan22 5b i2v uses the base model without the LoRA and wires the first input image as the start frame", () => {
  const graph = wan225b.build({ ...base, inputImages: ["cat.png"] });
  expect(graph["9"]).toEqual({ class_type: "LoadImage", inputs: { image: "cat.png" } });
  expect(graph["14"]).toEqual({
    class_type: "ResizeAndPadImage",
    inputs: {
      image: ["9", 0],
      target_width: 864,
      target_height: 480,
      padding_color: "black",
      interpolation: "lanczos",
    },
  });
  expect(graph["8"].inputs.start_image).toEqual(["14", 0]);
  expect(graph["7"].inputs.model).toEqual(["1", 0]);
  expect(graph["2"]).toBeUndefined();
  expect(graph["10"].inputs.sampler_name).toBe("uni_pc");
});

test("resolveParams picks t2v and i2v defaults", () => {
  const t2v = resolveParams(wan225b, { prompt: "a cat surfing" });
  expect(t2v.steps).toBe(20);
  expect(t2v.cfg).toBe(5);
  expect(t2v.length).toBe(49);
  expect(t2v.fps).toBe(24);

  const i2v = resolveParams(wan225b, { prompt: "a cat surfing", input_images: ["cat.png"] });
  expect(i2v.steps).toBe(20);
  expect(i2v.cfg).toBe(5);

  const i2vString = resolveParams(
    wan225b,
    normalizeInput({ prompt: "a cat surfing", input_images: "cat.png" }),
  );
  expect(i2vString.steps).toBe(20);
  expect(i2vString.inputImages).toEqual(["cat.png"]);
});

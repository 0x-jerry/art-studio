import { expect, test } from "bun:test";
import { flux3Klein } from "./flux3-klein";
import { ideogram46 } from "./ideogram-46";
import { listWorkflows } from "./index";
import { mossTurbo } from "./moss-turbo";
import { normalizeInput, resolveParams, ValidationError } from "./params";
import { qwenBase } from "./qwen-base";
import { qwenTurbo } from "./qwen-turbo";
import { wan225b } from "./wan22-5b";
import { zImageTurbo } from "./z-image-turbo";

const imagePresets = [qwenTurbo, qwenBase, flux3Klein, ideogram46, zImageTurbo, mossTurbo];

function maskParams(preset: (typeof imagePresets)[number], width = 512, height = 512) {
  return resolveParams(
    preset,
    normalizeInput({
      prompt: "replace the masked area",
      input_images: ["source.png"],
      mask_image: "mask.png",
      width,
      height,
      denoise: 0.5,
      seed: 42,
    }),
  );
}

test("mask validation requires an input image, a capable workflow and no Steppe", () => {
  expect(() =>
    resolveParams(qwenTurbo, { prompt: "test", mask_image: "mask.png" }),
  ).toThrow(ValidationError);
  expect(() =>
    resolveParams(wan225b, {
      prompt: "test",
      input_images: ["source.png"],
      mask_image: "mask.png",
    }),
  ).toThrow(ValidationError);
  expect(() =>
    resolveParams(qwenTurbo, {
      prompt: "test",
      input_images: ["source.png"],
      mask_image: "mask.png",
      steppe_scale: 2,
    }),
  ).toThrow(ValidationError);
  expect(() =>
    resolveParams(qwenTurbo, {
      prompt: "test",
      input_images: ["source.png"],
      mask_image: "  ",
    }),
  ).toThrow(ValidationError);
  expect(wan225b.supportsMask).toBeUndefined();
});

test("mask edits force denoise to 1.0", () => {
  for (const preset of imagePresets) {
    const params = maskParams(preset);
    expect(params.maskImage).toBe("mask.png");
    expect(params.denoise).toBe(1.0);
  }
});

test("workflow listing exposes supports_mask", () => {
  const workflows = listWorkflows();
  for (const workflow of workflows) {
    if (workflow.id === "wan22-5b") expect(workflow.supports_mask).toBe(false);
    else expect(workflow.supports_mask).toBe(true);
  }
});

test("masked graphs encode the canvas, apply a latent mask and save only the composite", () => {
  for (const preset of imagePresets) {
    const params = maskParams(preset);
    const graph = preset.build(params);
    const entries = Object.entries(graph);
    const byClass = (type: string) => entries.filter(([, node]) => node.class_type === type);
    const nodeId = (type: string) => {
      const found = byClass(type);
      expect(found.length).toBeGreaterThan(0);
      return found[0][0];
    };

    expect(byClass("ImageToMask")).toHaveLength(2);
    expect(byClass("MaskToImage")).toHaveLength(1);
    expect(byClass("JoinImageWithAlpha")).toHaveLength(1);
    expect(byClass("SetLatentNoiseMask")).toHaveLength(1);
    expect(byClass("ImageCompositeMasked")).toHaveLength(1);
    expect(byClass("SaveImage")).toHaveLength(1);
    expect(byClass("LoadImage").length).toBeGreaterThanOrEqual(2);

    const maskToMask = graph["mask_mask_to_mask"];
    expect(maskToMask.inputs.channel).toBe("red");
    const maskResize = graph[(maskToMask.inputs.image as [string, number])[0]];
    expect(maskResize.class_type).toBe("ResizeAndPadImage");
    expect(maskResize.inputs).toMatchObject({
      target_width: 512,
      target_height: 512,
      padding_color: "black",
      interpolation: "bilinear",
    });

    const joinAlpha = graph["mask_source_rgba"];
    expect(joinAlpha.class_type).toBe("JoinImageWithAlpha");
    expect(joinAlpha.inputs).toEqual({
      image: ["mask_source", 0],
      alpha: ["mask_source_alpha_to_mask", 0],
    });

    const noise = byClass("SetLatentNoiseMask")[0];
    expect(noise[1].inputs.mask).toEqual(["mask_mask_to_mask", 0]);
    const encode = graph[(noise[1].inputs.samples as [string, number])[0]];
    expect(encode.class_type).toBe("VAEEncode");
    const sourceResize = graph[(encode.inputs.pixels as [string, number])[0]];
    expect(sourceResize.class_type).toBe("ResizeAndPadImage");
    expect(sourceResize.inputs).toMatchObject({
      target_width: 512,
      target_height: 512,
      padding_color: "black",
      interpolation: "lanczos",
    });

    const composite = byClass("ImageCompositeMasked")[0];
    expect(composite[1].inputs).toMatchObject({
      destination: ["mask_source_rgba", 0],
      mask: ["mask_mask_to_mask", 0],
      x: 0,
      y: 0,
      resize_source: false,
    });
    const save = byClass("SaveImage")[0];
    expect(save[1].inputs.images).toEqual([composite[0], 0]);

    const sampler = entries.find(([, node]) =>
      node.class_type === "KSampler" || node.class_type === "SamplerCustomAdvanced",
    );
    expect(sampler).toBeDefined();
    expect(sampler![1].inputs.latent_image).toEqual([noise[0], 0]);
    if (sampler![1].class_type === "KSampler") {
      expect(sampler![1].inputs.denoise).toBe(1.0);
    }
  }
});

test("Qwen masked edits use the resized source and disable encoder resizing", () => {
  for (const preset of [qwenTurbo, qwenBase]) {
    const params = maskParams(preset);
    const graph = preset.build(params);
    const encode = Object.values(graph).find((node) => node.class_type === "TextEncodeQwenImage21");
    expect(encode?.inputs.resolution).toBe(0);
    const imageRef = encode?.inputs["images.image_1"] as [string, number];
    expect(graph[imageRef[0]].class_type).toBe("ResizeAndPadImage");
    expect(graph[imageRef[0]].inputs.target_width).toBe(512);
    expect(graph[imageRef[0]].inputs.target_height).toBe(512);
  }
});

test("unmasked graphs keep their existing node classes", () => {
  for (const preset of imagePresets) {
    const graph = preset.build(
      resolveParams(preset, { prompt: "test", input_images: ["source.png"], seed: 42 }),
    );
    const classes = Object.values(graph).map((node) => node.class_type);
    expect(classes).not.toContain("ImageToMask");
    expect(classes).not.toContain("SetLatentNoiseMask");
    expect(classes).not.toContain("ImageCompositeMasked");
  }
});

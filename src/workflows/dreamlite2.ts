import type { ComfyGraph, ComfyNode } from "../comfyui/client";
import type { WorkflowBuildParams, WorkflowPreset } from "./types";

const BASE_TRANSFORMER = "DreamLite2-base.safetensors";
const MOBILE_TRANSFORMER = "DreamLite2-mobile.safetensors";
const TEXT_ENCODER = "DreamLite2-Qwen3.5-0.8B.safetensors";
const VAE = "DreamLite2-TAEF2.safetensors";
const WEIGHT_DTYPE = "default";

function roundUp32(value: number): number {
  return Math.ceil(value / 32) * 32;
}

function buildDreamLite2Graph(transformerName: string, params: WorkflowBuildParams): ComfyGraph {
  const inputImages = params.inputImages ?? [];
  const loaders: Record<string, ComfyNode> = {
    "1": {
      class_type: "DreamLite2TransformerLoader",
      inputs: { model_name: transformerName, weight_dtype: WEIGHT_DTYPE },
    },
    "1te": {
      class_type: "DreamLite2TextEncoderLoader",
      inputs: { text_encoder_name: TEXT_ENCODER, weight_dtype: WEIGHT_DTYPE },
    },
    "1vae": {
      class_type: "DreamLite2VaeLoader",
      inputs: { vae_name: VAE },
    },
  };

  if (inputImages.length === 0) {
    return {
      ...loaders,
      "2": {
        class_type: "DreamLite2Generate",
        inputs: {
          transformer: ["1", 0],
          text_encoder: ["1te", 0],
          vae: ["1vae", 0],
          prompt: params.prompt,
          negative_prompt: params.negativePrompt,
          width: roundUp32(params.width),
          height: roundUp32(params.height),
          steps: params.steps,
          guidance_scale: params.cfg ?? 7.5,
          seed: params.seed,
        },
      },
      "3": {
        class_type: "SaveImage",
        inputs: { filename_prefix: params.filenamePrefix, images: ["2", 0] },
      },
    };
  }

  const imageNodes: Record<string, ComfyNode> = Object.fromEntries(
    inputImages.map((image, index) => [
      `img${index + 1}`,
      { class_type: "LoadImage", inputs: { image } } satisfies ComfyNode,
    ]),
  );
  const references = Object.fromEntries(
    inputImages.slice(1).map((_, index) => [
      `reference_images.reference_image_${index}`,
      [`img${index + 2}`, 0],
    ]),
  );

  return {
    ...loaders,
    ...imageNodes,
    "2": {
      class_type: "DreamLite2Edit",
      inputs: {
        transformer: ["1", 0],
        text_encoder: ["1te", 0],
        vae: ["1vae", 0],
        image: ["img1", 0],
        prompt: params.prompt,
        negative_prompt: params.negativePrompt,
        width: roundUp32(params.width),
        height: roundUp32(params.height),
        steps: params.steps,
        text_guidance_scale: params.cfg ?? 4.0,
        image_guidance_scale: 1.5,
        seed: params.seed,
        ...references,
      },
    },
    "3": {
      class_type: "SaveImage",
      inputs: { filename_prefix: params.filenamePrefix, images: ["2", 0] },
    },
  };
}

export const dreamlite2: WorkflowPreset = {
  id: "dreamlite2",
  name: "DreamLite2 Base",
  description:
    "DreamLite2 Base text-to-image and instruction editing/compose. Accepts a source image plus up to 8 ordered references; edit output uses width/height snapped to the nearest model bucket. cfg sets T2I guidance and edit text guidance (image guidance is fixed at 1.5). No denoise, mask or Steppe. Requires the ComfyUI-DreamLite2 custom node and split component models (transformer plus shared text encoder and VAE); weights are CC BY-NC 4.0 (non-commercial).",
  tags: ["t2i", "i2i"],
  maxInputImages: 9,
  supportsDenoise: false,
  supportsMask: false,
  i2iOutputSize: "reference",
  defaults: (input) => ({
    width: 1024,
    height: 1024,
    steps: 20,
    negativePrompt: "",
    filenamePrefix: "dreamlite2",
    cfg: input.input_images && input.input_images.length > 0 ? 4.0 : 7.5,
  }),
  build(params) {
    return buildDreamLite2Graph(BASE_TRANSFORMER, params);
  },
};

export const dreamlite2Mobile: WorkflowPreset = {
  id: "dreamlite2-mobile",
  name: "DreamLite2 Mobile",
  description:
    "DreamLite2 Mobile CFG-free text-to-image and instruction editing/compose at 4 steps. Accepts a source image plus up to 8 ordered references; edit output uses width/height snapped to the nearest model bucket. No denoise, mask or Steppe. Requires the ComfyUI-DreamLite2 custom node and split component models (transformer plus shared text encoder and VAE); weights are CC BY-NC 4.0 (non-commercial).",
  tags: ["t2i", "i2i"],
  maxInputImages: 9,
  supportsDenoise: false,
  supportsMask: false,
  i2iOutputSize: "reference",
  defaults: {
    width: 1024,
    height: 1024,
    steps: 4,
    negativePrompt: "",
    filenamePrefix: "dreamlite2_mobile",
    cfg: 1.0,
  },
  build(params) {
    return buildDreamLite2Graph(MOBILE_TRANSFORMER, params);
  },
};

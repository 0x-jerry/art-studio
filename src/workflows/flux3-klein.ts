import type { ComfyNode } from "../comfyui/client";
import { buildSteppeOutput } from "./steppe";
import type { WorkflowPreset } from "./types";

const steppe = {
  translator: "steppe_flux_2_to_ayvae_2d_100M_1step.safetensors",
  alpha: false,
};

export const flux3Klein: WorkflowPreset = {
  id: "flux3-klein",
  name: "FLUX.3 Klein",
  description: "Fast painterly fantasy and concept-art drafts. Default run: ~7s warm / ~28s cold on RTX 3060. Reference edits ignore denoise and use the requested width/height. Optional Steppe 2×/4× upscaling via steppe_scale; first run downloads models and 4× is memory-heavy.",
  tags: ["t2i", "i2i"],
  maxInputImages: 4,
  supportsDenoise: false,
  steppe,
  defaults: {
    width: 1344,
    height: 768,
    steps: 4,
    negativePrompt: "",
    filenamePrefix: "flux3_klein",
    denoise: 1.0,
  },
  build(params) {
    const referenceNodes: Record<string, ComfyNode> = {};
    let conditioning: [string, number] = ["3", 0];
    for (const [index, image] of (params.inputImages ?? []).entries()) {
      const n = index + 1;
      referenceNodes[`img${n}`] = { class_type: "LoadImage", inputs: { image } };
      referenceNodes[`rsz${n}`] = {
        class_type: "ResizeAndPadImage",
        inputs: {
          image: [`img${n}`, 0],
          target_width: params.width,
          target_height: params.height,
          padding_color: "black",
          interpolation: "lanczos",
        },
      };
      referenceNodes[`enc${n}`] = {
        class_type: "VAEEncode",
        inputs: { pixels: [`rsz${n}`, 0], vae: ["10", 0] },
      };
      referenceNodes[`ref${n}`] = {
        class_type: "ReferenceLatent",
        inputs: { conditioning, latent: [`enc${n}`, 0] },
      };
      conditioning = [`ref${n}`, 0];
    }
    const finalNodes = params.steppeScale
      ? buildSteppeOutput({
          seed: params.seed,
          latent: ["9", 0],
          scale: params.steppeScale,
          translator: steppe.translator,
          alpha: steppe.alpha,
          filenamePrefix: params.filenamePrefix,
        })
      : {
          "11": {
            class_type: "VAEDecode",
            inputs: { samples: ["9", 0], vae: ["10", 0] },
          },
          "12": {
            class_type: "SaveImage",
            inputs: { filename_prefix: params.filenamePrefix, images: ["11", 0] },
          },
        };

    return {
      "1": {
        class_type: "UnetLoaderGGUFDynamicVRAM",
        inputs: { unet_name: "flux3_image_klein_sd-Q4_CR_L.gguf" },
      },
      "2": {
        class_type: "CLIPLoader",
        inputs: { clip_name: "qwen3vl_4b_int8_convrot.safetensors", type: "flux3", device: "default" },
      },
      "3": {
        class_type: "CLIPTextEncode",
        inputs: { text: params.prompt, clip: ["2", 0] },
      },
      ...referenceNodes,
      "4": {
        class_type: "EmptyFlux2LatentImage",
        inputs: { width: params.width, height: params.height, batch_size: 1 },
      },
      "5": {
        class_type: "Flux2Scheduler",
        inputs: { steps: params.steps, width: params.width, height: params.height },
      },
      "6": {
        class_type: "KSamplerSelect",
        inputs: { sampler_name: "euler" },
      },
      "7": {
        class_type: "BasicGuider",
        inputs: { model: ["1", 0], conditioning },
      },
      "8": {
        class_type: "RandomNoise",
        inputs: { noise_seed: params.seed },
      },
      "9": {
        class_type: "SamplerCustomAdvanced",
        inputs: {
          noise: ["8", 0],
          guider: ["7", 0],
          sampler: ["6", 0],
          sigmas: ["5", 0],
          latent_image: ["4", 0],
        },
      },
      "10": {
        class_type: "VAELoader",
        inputs: { vae_name: "flux2-vae.safetensors" },
      },
      ...finalNodes,
    };
  },
};

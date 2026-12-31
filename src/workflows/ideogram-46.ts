import type { ComfyNode } from "../comfyui/client";
import { addMaskCanvas, addMaskedComposite, addMaskedLatent } from "./mask";
import { buildSteppeOutput } from "./steppe";
import type { WorkflowPreset } from "./types";

const steppe = {
  translator: "steppe_flux_2_to_ayvae_2d_100M_1step.safetensors",
  alpha: false,
};

export const ideogram46: WorkflowPreset = {
  id: "ideogram-4.6",
  name: "Ideogram 4.6 Dev",
  description: "Poster and layout generation with precise text and JSON-style captions. Default run: ~60s warm / ~60s cold on RTX 3060. Reference edits ignore denoise and use the requested width/height. Optional Steppe 2×/4× upscaling via steppe_scale; first run downloads models and 4× is memory-heavy.",
  tags: ["t2i", "i2i"],
  maxInputImages: 4,
  supportsDenoise: false,
  supportsMask: true,
  steppe,
  defaults: {
    width: 1024,
    height: 1024,
    steps: 12,
    negativePrompt: "",
    filenamePrefix: "ideogram_46",
    denoise: 1.0,
  },
  build(params) {
    const inputImages = params.inputImages ?? [];
    const mask =
      params.maskImage && inputImages.length > 0
        ? addMaskCanvas({
            source: ["img1", 0],
            sourceAlpha: ["img1", 1],
            maskImage: params.maskImage,
            width: params.width,
            height: params.height,
          })
        : null;
    const referenceNodes: Record<string, ComfyNode> = {};
    for (const [index, image] of inputImages.entries()) {
      referenceNodes[`img${index + 1}`] = { class_type: "LoadImage", inputs: { image } };
    }
    let conditioning: [string, number] = ["3", 0];
    for (const [index] of inputImages.entries()) {
      const n = index + 1;
      let resized: [string, number];
      if (mask && index === 0) {
        resized = mask.sourceCanvas;
      } else {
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
        resized = [`rsz${n}`, 0];
      }
      referenceNodes[`enc${n}`] = {
        class_type: "VAEEncode",
        inputs: { pixels: resized, vae: ["10", 0] },
      };
      referenceNodes[`ref${n}`] = {
        class_type: "ReferenceLatent",
        inputs: { conditioning, latent: [`enc${n}`, 0] },
      };
      conditioning = [`ref${n}`, 0];
    }
    const latentRef: [string, number] = mask
      ? addMaskedLatent({
          nodes: mask.nodes,
          sourceCanvas: mask.sourceCanvas,
          mask: mask.mask,
          vae: ["10", 0],
        })
      : ["4", 0];
    const finalNodes = mask
      ? {
          "11": {
            class_type: "VAEDecode",
            inputs: { samples: ["9", 0], vae: ["10", 0] },
          },
          "12": {
            class_type: "SaveImage",
            inputs: {
              filename_prefix: params.filenamePrefix,
              images: addMaskedComposite({
                nodes: mask.nodes,
                sourceCanvas: mask.compositeSource,
                generated: ["11", 0],
                mask: mask.mask,
              }),
            },
          },
        }
      : params.steppeScale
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
        inputs: { unet_name: "ideogram_4.6_dev-Q4_CR_L.gguf" },
      },
      "2": {
        class_type: "CLIPLoader",
        inputs: { clip_name: "qwen3vl_8b_w4a8.safetensors", type: "ideogram4", device: "default" },
      },
      "3": {
        class_type: "CLIPTextEncode",
        inputs: { text: params.prompt, clip: ["2", 0] },
      },
      ...referenceNodes,
      ...(mask ? mask.nodes : {}),
      ...(mask
        ? {}
        : {
            "4": {
              class_type: "EmptyFlux2LatentImage",
              inputs: { width: params.width, height: params.height, batch_size: 1 },
            },
          }),
      "5": {
        class_type: "Ideogram4Scheduler",
        inputs: {
          steps: params.steps,
          width: params.width,
          height: params.height,
          mu: 1.25,
          std: 2.25,
          alpha: 0.25,
        },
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
          latent_image: latentRef,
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

import type { ComfyNode } from "../comfyui/client";
import { addMaskCanvas, addMaskedComposite, addMaskedLatent } from "./mask";
import { buildSteppeOutput } from "./steppe";
import type { WorkflowPreset } from "./types";

const steppe = {
  translator: "steppe_flux_1_to_ayvae_2d_100M_1step.safetensors",
  alpha: false,
};

export const zImageTurbo: WorkflowPreset = {
  id: "z-image-turbo",
  name: "Z-Image Turbo",
  description: "Quick anime and illustration drafts. Default run: ~17s warm / ~70s cold on RTX 3060. Image edits use denoise and the requested width/height. Optional Steppe 2×/4× upscaling via steppe_scale; first run downloads models and 4× is memory-heavy.",
  tags: ["t2i", "i2i"],
  maxInputImages: 1,
  supportsMask: true,
  steppe,
  defaults: {
    width: 960,
    height: 544,
    steps: 9,
    negativePrompt: "blurry ugly bad",
    filenamePrefix: "z_image_turbo",
    cfg: 1.0,
    denoise: 0.75,
  },
  build(params) {
    const inputImage = params.inputImages?.[0];
    const mask =
      params.maskImage && inputImage
        ? addMaskCanvas({
            source: ["11", 0],
            sourceAlpha: ["11", 1],
            maskImage: params.maskImage,
            width: params.width,
            height: params.height,
          })
        : null;
    const inputNodes: Record<string, ComfyNode> = {};
    let latentRef: [string, number];
    if (inputImage) {
      inputNodes["11"] = { class_type: "LoadImage", inputs: { image: inputImage } };
      if (mask) {
        Object.assign(inputNodes, mask.nodes);
        latentRef = addMaskedLatent({
          nodes: inputNodes,
          sourceCanvas: mask.sourceCanvas,
          mask: mask.mask,
          vae: ["8", 0],
        });
      } else {
        inputNodes["12"] = {
          class_type: "ResizeAndPadImage",
          inputs: {
            image: ["11", 0],
            target_width: params.width,
            target_height: params.height,
            padding_color: "black",
            interpolation: "lanczos",
          },
        };
        inputNodes["13"] = {
          class_type: "VAEEncode",
          inputs: { pixels: ["12", 0], vae: ["8", 0] },
        };
        inputNodes["14"] = {
          class_type: "RepeatLatentBatch",
          inputs: { samples: ["13", 0], amount: 1 },
        };
        latentRef = ["14", 0];
      }
    } else {
      inputNodes["5"] = {
        class_type: "EmptySD3LatentImage",
        inputs: { width: params.width, height: params.height, batch_size: 1 },
      };
      latentRef = ["5", 0];
    }
    const finalNodes = mask
      ? {
          "9": {
            class_type: "VAEDecode",
            inputs: { samples: ["7", 0], vae: ["8", 0] },
          },
          "10": {
            class_type: "SaveImage",
            inputs: {
              filename_prefix: params.filenamePrefix,
              images: addMaskedComposite({
                nodes: inputNodes,
                sourceCanvas: mask.compositeSource,
                generated: ["9", 0],
                mask: mask.mask,
              }),
            },
          },
        }
      : params.steppeScale
        ? buildSteppeOutput({
            seed: params.seed,
            latent: ["7", 0],
            scale: params.steppeScale,
            translator: steppe.translator,
            alpha: steppe.alpha,
            filenamePrefix: params.filenamePrefix,
          })
        : {
            "9": {
              class_type: "VAEDecode",
              inputs: { samples: ["7", 0], vae: ["8", 0] },
            },
            "10": {
              class_type: "SaveImage",
              inputs: { filename_prefix: params.filenamePrefix, images: ["9", 0] },
            },
          };
    return {
      "1": {
        class_type: "UnetLoaderGGUF",
        inputs: { unet_name: "z_image_turbo-Q4_K_M.gguf" },
      },
      "2": {
        class_type: "CLIPLoaderGGUF",
        inputs: { clip_name: "Qwen3-4B-Q4_K_M.gguf", type: "lumina2" },
      },
      "3": {
        class_type: "CLIPTextEncode",
        inputs: { text: params.prompt, clip: ["2", 0] },
      },
      "4": {
        class_type: "CLIPTextEncode",
        inputs: { text: params.negativePrompt, clip: ["2", 0] },
      },
      ...inputNodes,
      "6": {
        class_type: "ModelSamplingAuraFlow",
        inputs: { model: ["1", 0], shift: 3.0, sampling: "flow" },
      },
      "7": {
        class_type: "KSampler",
        inputs: {
          seed: params.seed,
          steps: params.steps,
          cfg: params.cfg ?? 1.0,
          sampler_name: "euler",
          scheduler: "simple",
          denoise: mask ? 1.0 : inputImage ? (params.denoise ?? 0.75) : 1.0,
          model: ["6", 0],
          positive: ["3", 0],
          negative: ["4", 0],
          latent_image: latentRef,
        },
      },
      "8": {
        class_type: "VAELoader",
        inputs: { vae_name: "flux-vae.safetensors" },
      },
      ...finalNodes,
    };
  },
};

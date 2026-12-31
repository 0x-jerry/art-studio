import type { ComfyNode } from "../comfyui/client";
import { addMaskCanvas, addMaskedComposite, addMaskedLatent } from "./mask";
import { buildSteppeOutput } from "./steppe";
import type { WorkflowPreset } from "./types";

const steppe = {
  translator: "steppe_flux_2_to_ayvae_2d_100M_1step.safetensors",
  alpha: false,
};

export const mossTurbo: WorkflowPreset = {
  id: "moss-turbo",
  name: "MOSS Image SFT Turbo",
  description: "Dense panoramic world-building with real negative-prompt support. Default run: ~25s warm / ~55s cold on RTX 3060. Optional Steppe 2×/4× upscaling via steppe_scale; first run downloads models and 4× is memory-heavy.",
  tags: ["t2i", "i2i"],
  maxInputImages: 1,
  supportsMask: true,
  steppe,
  defaults: {
    width: 1344,
    height: 768,
    steps: 8,
    negativePrompt: "nsfw, worst quality, bad anatomy, watermark, jpeg artifact",
    filenamePrefix: "moss_turbo",
    cfg: 1.0,
    denoise: 0.75,
  },
  build(params) {
    const inputImage = params.inputImages?.[0];
    const mask =
      params.maskImage && inputImage
        ? addMaskCanvas({
            source: ["9", 0],
            sourceAlpha: ["9", 1],
            maskImage: params.maskImage,
            width: params.width,
            height: params.height,
          })
        : null;
    const inputNodes: Record<string, ComfyNode> = {};
    let latentRef: [string, number];
    if (inputImage) {
      inputNodes["9"] = { class_type: "LoadImage", inputs: { image: inputImage } };
      if (mask) {
        Object.assign(inputNodes, mask.nodes);
        latentRef = addMaskedLatent({
          nodes: inputNodes,
          sourceCanvas: mask.sourceCanvas,
          mask: mask.mask,
          vae: ["6", 0],
        });
      } else {
        inputNodes["10"] = {
          class_type: "ResizeAndPadImage",
          inputs: {
            image: ["9", 0],
            target_width: params.width,
            target_height: params.height,
            padding_color: "black",
            interpolation: "lanczos",
          },
        };
        inputNodes["11"] = {
          class_type: "VAEEncode",
          inputs: { pixels: ["10", 0], vae: ["6", 0] },
        };
        inputNodes["12"] = {
          class_type: "RepeatLatentBatch",
          inputs: { samples: ["11", 0], amount: 1 },
        };
        latentRef = ["12", 0];
      }
    } else {
      inputNodes["4"] = {
        class_type: "EmptyFlux2LatentImage",
        inputs: { width: params.width, height: params.height, batch_size: 1 },
      };
      latentRef = ["4", 0];
    }
    const finalNodes = mask
      ? {
          "7": {
            class_type: "VAEDecode",
            inputs: { samples: ["5", 0], vae: ["6", 0] },
          },
          "8": {
            class_type: "SaveImage",
            inputs: {
              filename_prefix: params.filenamePrefix,
              images: addMaskedComposite({
                nodes: inputNodes,
                sourceCanvas: mask.compositeSource,
                generated: ["7", 0],
                mask: mask.mask,
              }),
            },
          },
        }
      : params.steppeScale
        ? buildSteppeOutput({
            seed: params.seed,
            latent: ["5", 0],
            scale: params.steppeScale,
            translator: steppe.translator,
            alpha: steppe.alpha,
            filenamePrefix: params.filenamePrefix,
          })
        : {
            "7": {
              class_type: "VAEDecode",
              inputs: { samples: ["5", 0], vae: ["6", 0] },
            },
            "8": {
              class_type: "SaveImage",
              inputs: { filename_prefix: params.filenamePrefix, images: ["7", 0] },
            },
          };
    return {
      "1": {
        class_type: "UnetLoaderGGUFDynamicVRAM",
        inputs: { unet_name: "moss_image_sft_turbo-Q4_K_M.gguf" },
      },
      "2": {
        class_type: "CLIPLoader",
        inputs: { clip_name: "qwen3.5_9b_int8_convrot.safetensors", type: "moss_image", device: "default" },
      },
      "3": {
        class_type: "CLIPTextEncode",
        inputs: { text: params.prompt, clip: ["2", 0] },
      },
      "3b": {
        class_type: "CLIPTextEncode",
        inputs: { text: params.negativePrompt, clip: ["2", 0] },
      },
      ...inputNodes,
      "5": {
        class_type: "KSampler",
        inputs: {
          seed: params.seed,
          steps: params.steps,
          cfg: params.cfg ?? 1.0,
          sampler_name: "er_sde",
          scheduler: "simple",
          denoise: mask ? 1.0 : inputImage ? (params.denoise ?? 0.75) : 1.0,
          model: ["1", 0],
          positive: ["3", 0],
          negative: ["3b", 0],
          latent_image: latentRef,
        },
      },
      "6": {
        class_type: "VAELoader",
        inputs: { vae_name: "flux2-vae.safetensors" },
      },
      ...finalNodes,
    };
  },
};

import { addMaskCanvas, addMaskedComposite, addMaskedLatent } from "./mask";
import { buildSteppeOutput } from "./steppe";
import type { WorkflowPreset } from "./types";

const steppe = {
  translator: "steppe_qwen_image_2_1_to_ayvae_2d_100M_1step.safetensors",
  alpha: true,
};

export const qwenTurbo: WorkflowPreset = {
  id: "qwen-turbo",
  name: "Qwen Image 2.1 Turbo",
  description: "Fast all-round text-to-image with strong typography and prompt following. RGBA VAE: for a transparent PNG, prompt 'This is an RGBA image with transparency. <scene>. The image has alpha channel and the background is transparent.' with cfg 1, empty negative_prompt, and no backdrop/shadow/frame mention. Default run: ~20s warm / ~45s cold on RTX 3060. Reference edits ignore denoise and width/height; output follows the first reference image, sized by resolution (0 keeps native size). Optional Steppe 2×/4× upscaling via steppe_scale; first run downloads models and 4× is memory-heavy.",
  tags: ["t2i", "i2i"],
  maxInputImages: 16,
  supportsDenoise: false,
  supportsMask: true,
  i2iOutputSize: "reference",
  steppe,
  defaults: {
    width: 1024,
    height: 576,
    steps: 8,
    negativePrompt: "",
    filenamePrefix: "qwen_turbo",
    cfg: 1.0,
    resolution: 1024,
    denoise: 1.0,
  },
  build(params) {
    const inputImages = params.inputImages ?? [];
    const hasInputImages = inputImages.length > 0;
    const mask =
      params.maskImage && hasInputImages
        ? addMaskCanvas({
            source: ["img1", 0],
            sourceAlpha: ["img1", 1],
            maskImage: params.maskImage,
            width: params.width,
            height: params.height,
          })
        : null;
    const sourceRefs: [string, number][] = inputImages.map((_, index) =>
      mask && index === 0 ? mask.sourceCanvas : [`img${index + 1}`, 0],
    );
    const latentRef: [string, number] = mask
      ? addMaskedLatent({
          nodes: mask.nodes,
          sourceCanvas: mask.sourceCanvas,
          mask: mask.mask,
          vae: ["6", 0],
        })
      : hasInputImages
        ? ["10", 0]
        : ["4", 0];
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
                nodes: mask.nodes,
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
        inputs: { unet_name: "qwen_image_2.1_turbo_Q4_K_M.gguf" },
      },
      "2": {
        class_type: "CLIPLoader",
        inputs: { clip_name: "qwen3vl_8b_w4a8.safetensors", type: "qwen_image", device: "default" },
      },
      ...(hasInputImages
        ? Object.fromEntries(
            inputImages.map((image, index) => [
              `img${index + 1}`,
              { class_type: "LoadImage", inputs: { image } },
            ]),
          )
        : {}),
      ...(mask ? mask.nodes : {}),
      "3": {
        class_type: "TextEncodeQwenImage21",
        inputs: {
          prompt: params.prompt,
          negative_prompt: params.negativePrompt,
          resolution: mask ? 0 : (params.resolution ?? 1024),
          clip: ["2", 0],
          ...(hasInputImages
            ? {
                vae: ["6", 0],
                ...Object.fromEntries(
                  inputImages.map((_, index) => [`images.image_${index + 1}`, sourceRefs[index]]),
                ),
              }
            : {}),
        },
      },
      ...(hasInputImages
        ? {
            "10": {
              class_type: "RepeatLatentBatch",
              inputs: { samples: ["3", 2], amount: 1 },
            },
          }
        : {
            "4": {
              class_type: "EmptyLatentImage",
              inputs: { width: params.width, height: params.height, batch_size: 1 },
            },
          }),
      "5": {
        class_type: "KSampler",
        inputs: {
          seed: params.seed,
          steps: params.steps,
          cfg: params.cfg ?? 1.0,
          sampler_name: "euler",
          scheduler: "simple",
          denoise: 1.0,
          model: ["1", 0],
          positive: ["3", 0],
          negative: ["3", 1],
          latent_image: latentRef,
        },
      },
      "6": {
        class_type: "VAELoader",
        inputs: { vae_name: "qwen_image_2.1_vae_bf16.safetensors" },
      },
      ...finalNodes,
    };
  },
};

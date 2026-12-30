import type { ComfyGraph } from "../comfyui/client";
import type { SteppeScale } from "./types";

type NodeRef = [string, number];

export const STEPPE_AYVAE = "ayvae_2d.safetensors";
export const STEPPE_UPSCALER = "steppe_ayvae_recursive_500M_1step.safetensors";

export function buildSteppeOutput(input: {
  seed: number;
  latent: NodeRef;
  scale: SteppeScale;
  translator: string;
  alpha: boolean;
  filenamePrefix: string;
}): ComfyGraph {
  return {
    steppe_ayvae: {
      class_type: "SteppeLoadAyVAE",
      inputs: { vae_name: STEPPE_AYVAE, dtype: "auto" },
    },
    steppe_translator: {
      class_type: "SteppeLoadTranslator",
      inputs: { model_name: input.translator, dtype: "auto", compile: false },
    },
    steppe_upscaler: {
      class_type: "SteppeLoadUpscaler",
      inputs: { model_name: STEPPE_UPSCALER, dtype: "auto", compile: false },
    },
    steppe_translate: {
      class_type: "SteppeTranslateLatent",
      inputs: {
        translator: ["steppe_translator", 0],
        latent: input.latent,
        hff: -1,
        guidance: 1,
        steps: 0,
        seed: input.seed,
      },
    },
    steppe_upscale: {
      class_type: "SteppeUpscaleLatent",
      inputs: {
        upscaler: ["steppe_upscaler", 0],
        latent: ["steppe_translate", 0],
        spatial: true,
        temporal: false,
        hff: -1,
        guidance: 1,
        steps: 0,
        seed: input.seed,
        repeats: input.scale === 4 ? 2 : 1,
      },
    },
    steppe_decode: {
      class_type: "SteppeAyVAEDecode",
      inputs: {
        ayvae: ["steppe_ayvae", 0],
        samples: ["steppe_upscale", 0],
        effort: "high",
        decode_alpha: input.alpha,
        tiled: true,
        tile_size: 0,
        compile: false,
        preview: false,
      },
    },
    steppe_save: {
      class_type: "SaveImage",
      inputs: { filename_prefix: input.filenamePrefix, images: ["steppe_decode", 0] },
    },
  };
}

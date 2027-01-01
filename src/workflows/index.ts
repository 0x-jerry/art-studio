import { dreamlite2, dreamlite2Mobile } from "./dreamlite2";
import { flux3Klein } from "./flux3-klein";
import { ideogram46 } from "./ideogram-46";
import { mossTurbo } from "./moss-turbo";
import { qwenBase } from "./qwen-base";
import { qwenTurbo } from "./qwen-turbo";
import type { WorkflowPreset } from "./types";
import { wan225b } from "./wan22-5b";
import { zImageTurbo } from "./z-image-turbo";

const presets: WorkflowPreset[] = [
  dreamlite2,
  dreamlite2Mobile,
  qwenTurbo,
  qwenBase,
  ideogram46,
  flux3Klein,
  mossTurbo,
  zImageTurbo,
  wan225b,
];

const registry = new Map(presets.map((preset) => [preset.id, preset]));

export function getWorkflow(id: string): WorkflowPreset | undefined {
  return registry.get(id);
}

export function listWorkflows() {
  return presets.map((preset) => {
    const defaults =
      typeof preset.defaults === "function" ? preset.defaults({}) : preset.defaults;
    return {
      id: preset.id,
      name: preset.name,
      description: preset.description,
      tags: preset.tags,
      max_input_images: preset.maxInputImages,
      supports_denoise: preset.supportsDenoise !== false,
      supports_mask: preset.supportsMask === true,
      i2i_output_size: preset.i2iOutputSize ?? "requested",
      steppe_scales: preset.steppe ? [2, 4] : [],
      defaults: {
        width: defaults.width,
        height: defaults.height,
        steps: defaults.steps,
        negative_prompt: defaults.negativePrompt,
        ...(defaults.cfg !== undefined ? { cfg: defaults.cfg } : {}),
        ...(defaults.resolution !== undefined ? { resolution: defaults.resolution } : {}),
        ...(defaults.denoise !== undefined ? { denoise: defaults.denoise } : {}),
        ...(defaults.length !== undefined ? { length: defaults.length } : {}),
        ...(defaults.fps !== undefined ? { fps: defaults.fps } : {}),
      },
    };
  });
}

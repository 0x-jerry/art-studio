import type { WorkflowPreset } from "./types";

export const wan225b: WorkflowPreset = {
  id: "wan22-5b",
  name: "Wan2.2 TI2V 5B",
  description:
    "Text-to-video and image-to-video (20 steps, CFG 5) with Wan2.2 TI2V 5B GGUF at 24 fps. First input image becomes the start frame, fit-contained into the target size. Length must be 4n+1 frames.",
  tags: ["t2v", "i2v"],
  maxInputImages: 1,
  supportsDenoise: false,
  defaults() {
    return {
      width: 960,
      height: 544,
      steps: 20,
      negativePrompt:
        "overexposed, static, blurry details, subtitles, worst quality, low quality, jpeg artifacts, ugly, deformed, disfigured, malformed limbs, fused fingers, still frame, messy background",
      filenamePrefix: "wan22_5b",
      cfg: 5,
      length: 49,
      fps: 24,
    };
  },
  build(params) {
    const inputImage = params.inputImages?.[0];
    // Wan22 latent requires 32px-aligned dimensions and 4n+1 frames.
    const width = Math.round(params.width / 32) * 32;
    const height = Math.round(params.height / 32) * 32;
    const length = 1 + 4 * Math.floor((Math.max(1, params.length ?? 49) - 1) / 4);
    return {
      "1": {
        class_type: "UnetLoaderGGUFDynamicVRAM",
        inputs: { unet_name: "Wan2.2-TI2V-5B-Q4_K_M.gguf" },
      },
      "3": {
        class_type: "CLIPLoaderGGUF",
        inputs: { clip_name: "umt5-xxl-encoder-Q4_K_M.gguf", type: "wan" },
      },
      "4": {
        class_type: "CLIPTextEncode",
        inputs: { text: params.prompt, clip: ["3", 0] },
      },
      "5": {
        class_type: "CLIPTextEncode",
        inputs: { text: params.negativePrompt, clip: ["3", 0] },
      },
      "6": {
        class_type: "VAELoader",
        inputs: { vae_name: "Wan2.2_VAE.safetensors" },
      },
      "7": {
        class_type: "ModelSamplingSD3",
        inputs: { model: ["1", 0], shift: 8 },
      },
      ...(inputImage
        ? {
            "9": {
              class_type: "LoadImage",
              inputs: { image: inputImage },
            },
            "14": {
              class_type: "ResizeAndPadImage",
              inputs: {
                image: ["9", 0],
                target_width: width,
                target_height: height,
                padding_color: "black",
                interpolation: "lanczos",
              },
            },
          }
        : {}),
      "8": {
        class_type: "Wan22ImageToVideoLatent",
        inputs: {
          vae: ["6", 0],
          width,
          height,
          length,
          batch_size: 1,
          ...(inputImage ? { start_image: ["14", 0] } : {}),
        },
      },
      "10": {
        class_type: "KSampler",
        inputs: {
          seed: params.seed,
          steps: params.steps,
          cfg: params.cfg ?? 5,
          sampler_name: "uni_pc",
          scheduler: "simple",
          denoise: 1.0,
          model: ["7", 0],
          positive: ["4", 0],
          negative: ["5", 0],
          latent_image: ["8", 0],
        },
      },
      "11": {
        class_type: "VAEDecode",
        inputs: { samples: ["10", 0], vae: ["6", 0] },
      },
      "12": {
        class_type: "CreateVideo",
        inputs: { images: ["11", 0], fps: params.fps ?? 24 },
      },
      "13": {
        class_type: "SaveVideo",
        inputs: {
          video: ["12", 0],
          filename_prefix: params.filenamePrefix,
          format: "auto",
          codec: "auto",
        },
      },
    };
  },
};

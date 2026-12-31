import type { ComfyGraph } from "../comfyui/client";
import type { NormalizedGenerateInput } from "../types";

export type WorkflowTag = "t2i" | "i2i" | "t2v" | "i2v";

export type SteppeScale = 2 | 4;

export type SteppeSupport = {
  translator: string;
  alpha: boolean;
};

export type GenerateParams = {
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  steps: number;
  seed: number;
  batchSize: number;
  filenamePrefix: string;
  cfg?: number;
  resolution?: number;
  inputImages?: string[];
  maskImage?: string;
  denoise?: number;
  length?: number;
  fps?: number;
  steppeScale?: SteppeScale;
};

export type WorkflowBuildParams = Omit<GenerateParams, "batchSize">;

export type WorkflowDefaults = Omit<
  GenerateParams,
  "prompt" | "seed" | "inputImages" | "maskImage" | "denoise" | "batchSize"
> & {
  denoise?: number;
};

export type WorkflowDefaultsSource =
  | WorkflowDefaults
  | ((input: NormalizedGenerateInput) => WorkflowDefaults);

export type WorkflowPreset = {
  id: string;
  name: string;
  description: string;
  tags: WorkflowTag[];
  maxInputImages: number;
  supportsDenoise?: boolean;
  supportsMask?: boolean;
  i2iOutputSize?: "reference" | "requested";
  steppe?: SteppeSupport;
  defaults: WorkflowDefaultsSource;
  build(params: WorkflowBuildParams): ComfyGraph;
};

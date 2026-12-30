export interface GenerateInput {
  workflow?: string;
  prompt?: string;
  negative_prompt?: string;
  width?: number;
  height?: number;
  steps?: number;
  seed?: number;
  batch_size?: number;
  filename_prefix?: string;
  cfg?: number;
  resolution?: number;
  length?: number;
  fps?: number;
  steppe_scale?: number;
  input_images?: string | string[];
  denoise?: number;
}

export interface NormalizedGenerateInput extends Omit<GenerateInput, "input_images"> {
  input_images?: string[];
}

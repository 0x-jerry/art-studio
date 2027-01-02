import type { ComfyImage } from "../comfyui/client";

export type GenerationStatus = "queued" | "running" | "completed" | "failed";

export type GenerationParams = {
  width: number;
  height: number;
  steps: number;
  batch_size: number;
  filename_prefix: string;
  cfg?: number;
  resolution?: number;
  length?: number;
  fps?: number;
  steppe_scale?: number;
  input_images?: string[];
  mask_image?: string;
  denoise?: number;
};

export type StoredGenerationImage = ComfyImage & {
  seed?: number;
};

export type GenerationImage = StoredGenerationImage & {
  url: string;
};

export type Generation = {
  id: string;
  prompt_id: string | null;
  project_id?: string;
  project_revision?: number;
  workflow: string;
  prompt: string;
  negative_prompt: string;
  params: GenerationParams;
  status: GenerationStatus;
  progress: {
    value: number;
    max: number;
    node: string | null;
    percent: number;
  };
  seed: number;
  images: GenerationImage[];
  error: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
};

export type GenerationRow = {
  id: string;
  prompt_id: string | null;
  project_id?: string | null;
  project_revision?: number | null;
  workflow: string;
  prompt: string;
  negative_prompt: string;
  params: string;
  status: GenerationStatus;
  progress_value: number;
  progress_max: number;
  progress_node: string | null;
  seed: number;
  images: string;
  error: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
};

export type GenerationQuery = {
  limit: number;
  offset: number;
  workflow?: string;
  date?: string;
  status?: "completed" | "failed";
};

export type GenerationPage = {
  generations: Generation[];
  total: number;
};

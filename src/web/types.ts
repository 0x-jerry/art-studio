import type { ReasoningEffort } from "../chat/protocol";

export type { ReasoningEffort };

export type Workflow = {
  id: string;
  name: string;
  description: string;
  tags: string[];
  max_input_images: number;
  supports_mask: boolean;
  steppe_scales: number[];
  defaults: {
    width: number;
    height: number;
    steps: number;
    negative_prompt: string;
    cfg?: number;
    resolution?: number;
    length?: number;
    fps?: number;
    denoise?: number;
  };
};

export type WorkflowOption = {
  id: string;
  name: string;
  tags: string[];
};

export type Generation = {
  id: string;
  prompt_id: string | null;
  project_id?: string;
  project_revision?: number;
  workflow: string;
  prompt: string;
  negative_prompt: string;
  params: {
    width: number;
    height: number;
    steps: number;
    batch_size: number;
    filename_prefix?: string;
    cfg?: number;
    resolution?: number;
    length?: number;
    fps?: number;
    steppe_scale?: number;
    input_images?: string[];
    mask_image?: string;
    denoise?: number;
  };
  status: "queued" | "running" | "completed" | "failed";
  progress: {
    value: number;
    max: number;
    node: string | null;
    percent: number;
  };
  seed: number;
  images: {
    filename: string;
    subfolder: string;
    type: string;
    url: string;
    seed?: number;
  }[];
  error: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
};

export type ComfyStatus = {
  running: boolean;
  starting: boolean;
  url?: string;
  version?: string;
};

export type ChatAttachmentRef = {
  id: string;
  url: string;
  mime: string;
  size: number;
  name: string;
};

export type ChatConfig = {
  configured: boolean;
  baseUrl: string | null;
  model: string | null;
  hasApiKey: boolean;
  reasoningEffort: ReasoningEffort | null;
  defaultWorkflow: string | null;
};

export type ChatConfigInput = {
  baseUrl: string;
  model: string;
  apiKey?: string | null;
  reasoningEffort?: ReasoningEffort | null;
};

export type ChatModelListInput = {
  baseUrl: string;
  apiKey?: string | null;
};

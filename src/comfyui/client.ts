import { env } from "../env";

const COMFY_URL = env.COMFY_URL;

export type ComfyNode = {
  class_type: string;
  inputs: Record<string, unknown>;
};

export type ComfyGraph = Record<string, ComfyNode>;

export type ComfyImage = {
  filename: string;
  subfolder: string;
  type: string;
  metadata?: Record<string, unknown>;
};

export const COMFY_CLIENT_ID = "artstudio-server";
const POLL_INTERVAL_MS = 1000;
const JOB_REQUEST_TIMEOUT_MS = 30_000;
const MAX_CONSECUTIVE_REQUEST_TIMEOUTS = 3;

export class ComfyUIError extends Error {
  constructor(
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ComfyUIError";
  }
}

type QueueResponse = {
  prompt_id?: string;
  error?: { message?: string; details?: string };
  node_errors?: Record<string, unknown>;
};

type JobResponse = {
  status?: string;
  outputs?: Record<string, { images?: ComfyImage[] }>;
  execution_start_time?: number | null;
  execution_end_time?: number | null;
  execution_status?: {
    status_str?: string;
    completed?: boolean;
    messages?: unknown[];
  };
  execution_error?: unknown;
};

export type ComfyPromptResult = {
  images: ComfyImage[];
  executionStartTime: number | null;
  executionEndTime: number | null;
};

function timestamp(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function queuePrompt(graph: ComfyGraph): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${COMFY_URL}/api/prompt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: graph, client_id: COMFY_CLIENT_ID }),
    });
  } catch (error) {
    throw new ComfyUIError(`Unable to reach ComfyUI at ${COMFY_URL}`, error instanceof Error ? error.message : error);
  }

  const data = (await response.json().catch(() => null)) as QueueResponse | null;
  if (!response.ok) {
    const message = data?.error?.message ?? data?.error?.details ?? `ComfyUI rejected the workflow (${response.status})`;
    throw new ComfyUIError(message, data);
  }
  if (data?.node_errors && Object.keys(data.node_errors).length > 0) {
    throw new ComfyUIError("ComfyUI reported node errors", data.node_errors);
  }
  if (!data?.prompt_id) {
    throw new ComfyUIError("ComfyUI did not return a prompt id", data);
  }
  return data.prompt_id;
}

export async function waitForPrompt(
  promptId: string,
  options: {
    pollIntervalMs?: number;
    onStatus?: (status: "pending" | "in_progress") => void;
  } = {},
): Promise<ComfyPromptResult> {
  const pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS;
  let consecutiveTimeouts = 0;
  let lastStatus: string | undefined;

  while (true) {
    let response: Response;
    try {
      response = await fetch(`${COMFY_URL}/api/jobs/${encodeURIComponent(promptId)}`, {
        signal: AbortSignal.timeout(JOB_REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
        consecutiveTimeouts += 1;
        if (consecutiveTimeouts >= MAX_CONSECUTIVE_REQUEST_TIMEOUTS) {
          throw new ComfyUIError(
            `ComfyUI job status request timed out ${consecutiveTimeouts} times in a row`,
          );
        }
        await Bun.sleep(pollIntervalMs);
        continue;
      }
      throw new ComfyUIError(`Unable to reach ComfyUI at ${COMFY_URL}`, error instanceof Error ? error.message : error);
    }
    consecutiveTimeouts = 0;

    if (response.status === 404) {
      throw new ComfyUIError(`ComfyUI has no record of prompt ${promptId}`);
    }
    if (!response.ok) {
      throw new ComfyUIError(`ComfyUI job request failed (${response.status})`);
    }

    const job = (await response.json()) as JobResponse;
    if (job.status === "completed") {
      const images = Object.values(job.outputs ?? {}).flatMap((output) => output.images ?? []);
      if (images.length > 0) {
        return {
          images,
          executionStartTime: timestamp(job.execution_start_time),
          executionEndTime: timestamp(job.execution_end_time),
        };
      }
      throw new ComfyUIError("ComfyUI finished without output images", job.execution_status);
    }
    if (job.status === "failed") {
      throw new ComfyUIError("ComfyUI generation failed", job.execution_error ?? job.execution_status);
    }
    if (job.status === "cancelled") {
      throw new ComfyUIError("ComfyUI generation was cancelled", job.execution_status);
    }
    if (job.status !== "pending" && job.status !== "in_progress") {
      throw new ComfyUIError(`ComfyUI returned an unexpected job status: ${String(job.status)}`, job);
    }
    if (job.status !== lastStatus) {
      lastStatus = job.status;
      options.onStatus?.(job.status);
    }

    await Bun.sleep(pollIntervalMs);
  }
}

export async function uploadComfyImage(
  filename: string,
  data: Uint8Array,
  contentType: string,
): Promise<string> {
  const form = new FormData();
  form.append("image", new Blob([data], { type: contentType }), filename);
  form.append("overwrite", "true");
  form.append("type", "input");

  let response: Response;
  try {
    response = await fetch(`${COMFY_URL}/api/upload/image`, { method: "POST", body: form });
  } catch (error) {
    throw new ComfyUIError(`Unable to reach ComfyUI at ${COMFY_URL}`, error instanceof Error ? error.message : error);
  }

  const payload = (await response.json().catch(() => null)) as {
    name?: string;
    subfolder?: string;
    error?: string;
  } | null;
  if (!response.ok || !payload?.name) {
    throw new ComfyUIError(payload?.error ?? `ComfyUI image upload failed (${response.status})`, payload);
  }
  return payload.subfolder ? `${payload.subfolder}/${payload.name}` : payload.name;
}

export async function getComfyQueue(): Promise<{ running: number; pending: number }> {
  let response: Response;
  try {
    response = await fetch(`${COMFY_URL}/api/queue`, { signal: AbortSignal.timeout(2000) });
  } catch (error) {
    throw new ComfyUIError(
      `Unable to reach ComfyUI at ${COMFY_URL}`,
      error instanceof Error ? error.message : error,
    );
  }
  if (!response.ok) {
    throw new ComfyUIError(`ComfyUI queue request failed (${response.status})`);
  }
  const data = (await response.json().catch(() => ({}))) as {
    queue_running?: unknown[];
    queue_pending?: unknown[];
  };
  return {
    running: Array.isArray(data.queue_running) ? data.queue_running.length : 0,
    pending: Array.isArray(data.queue_pending) ? data.queue_pending.length : 0,
  };
}

export async function freeComfyMemory(): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${COMFY_URL}/api/free`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unload_models: true, free_memory: true }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new ComfyUIError(
      `Unable to reach ComfyUI at ${COMFY_URL}`,
      error instanceof Error ? error.message : error,
    );
  }
  if (!response.ok) {
    throw new ComfyUIError(`ComfyUI free request failed (${response.status})`);
  }
}

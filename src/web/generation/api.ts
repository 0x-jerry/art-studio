import type { Generation } from "../types";

export type SubmitGenerationOptions = {
  signal?: AbortSignal;
  endpoint?: string;
};

async function readError(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return typeof data?.error === "string" ? data.error : fallback;
}

export async function submitGenerationRequest(
  payload: unknown,
  options: SubmitGenerationOptions = {},
): Promise<Generation> {
  const response = await fetch(options.endpoint ?? "/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
  const data = (await response.json().catch(() => null)) as (Generation & { error?: string }) | null;
  if (!response.ok) {
    throw new Error(data?.error ?? "Failed to queue generation");
  }
  if (!data || typeof data.id !== "string") {
    throw new Error("Server returned an invalid generation");
  }
  return data;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function waitForGeneration(
  id: string,
  onUpdate: (generation: Generation) => void,
  signal?: AbortSignal,
  basePath = "/api/generations",
): Promise<Generation> {
  while (true) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const response = await fetch(`${basePath}/${encodeURIComponent(id)}`, {
      cache: "no-store",
      signal,
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(data?.error ?? "Failed to read generation status");
    }
    const generation = (await response.json()) as Generation;
    onUpdate(generation);
    if (generation.status === "completed" || generation.status === "failed") {
      return generation;
    }
    await wait(1000, signal);
  }
}

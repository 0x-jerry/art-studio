import { env } from "../env";
import { freeComfyMemory, getComfyQueue } from "./client";

const IDLE_MS = env.COMFY_IDLE_OFFLOAD_MS;
const CHECK_MS = env.COMFY_IDLE_CHECK_MS;

let lastActivityAt = Date.now();
let activeWork = 0;
let offloaded = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let stopped = true;

export function noteComfyActivity(): void {
  lastActivityAt = Date.now();
  offloaded = false;
}

export function beginComfyWork(): void {
  activeWork += 1;
  noteComfyActivity();
}

export function endComfyWork(): void {
  activeWork = Math.max(0, activeWork - 1);
  noteComfyActivity();
}

async function offloadIfIdle(): Promise<void> {
  if (offloaded || activeWork > 0) return;
  if (Date.now() - lastActivityAt < IDLE_MS) return;

  let queue: { running: number; pending: number };
  try {
    queue = await getComfyQueue();
  } catch {
    return;
  }
  if (queue.running > 0 || queue.pending > 0) {
    noteComfyActivity();
    return;
  }

  try {
    await freeComfyMemory();
    offloaded = true;
    console.log("ComfyUI idle; unloaded models and freed memory");
  } catch (error) {
    console.warn(
      "Failed to offload ComfyUI models:",
      error instanceof Error ? error.message : error,
    );
  }
}

async function tick(): Promise<void> {
  if (stopped) return;
  await offloadIfIdle();
  if (stopped) return;
  timer = setTimeout(tick, CHECK_MS);
}

export function startComfyIdleOffload(): void {
  if (timer) return;
  stopped = false;
  timer = setTimeout(tick, CHECK_MS);
}

export function stopComfyIdleOffload(): void {
  stopped = true;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

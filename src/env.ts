import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

function comfyuiDir(): string {
  return resolve(workspaceRoot, process.env.COMFYUI_DIR ?? "ComfyUI");
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const env = {
  get PORT(): number {
    return Number(process.env.PORT ?? 8080);
  },
  get COMFY_URL(): string {
    return (process.env.COMFYUI_URL ?? "http://127.0.0.1:8188").replace(/\/$/, "");
  },
  get COMFYUI_DIR(): string {
    return comfyuiDir();
  },
  get COMFYUI_OUTPUT_DIR(): string {
    const configured = process.env.COMFYUI_OUTPUT_DIR ?? process.env.COMFYUI_OUTPU_DIR;
    return configured ? resolve(workspaceRoot, configured) : join(comfyuiDir(), "output");
  },
  get DATABASE_PATH(): string {
    return resolve(process.env.DATABASE_PATH ?? "data/history.sqlite");
  },
  get CHAT_UPLOAD_DIR(): string {
    return resolve(workspaceRoot, process.env.CHAT_UPLOAD_DIR ?? "data/chat-uploads");
  },
  get LLM_BASE_URL(): string {
    return (process.env.LLM_BASE_URL ?? "").trim().replace(/\/+$/, "");
  },
  get LLM_API_KEY(): string {
    return (process.env.LLM_API_KEY ?? "").trim();
  },
  get LLM_MODEL(): string {
    return (process.env.LLM_MODEL ?? "").trim();
  },
  get COMFY_IDLE_OFFLOAD_MS(): number {
    return positiveNumber(process.env.COMFY_IDLE_OFFLOAD_MS, 10 * 60 * 1000);
  },
  get COMFY_IDLE_CHECK_MS(): number {
    return positiveNumber(process.env.COMFY_IDLE_CHECK_MS, 30 * 1000);
  },
};

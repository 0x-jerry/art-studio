import { COMFY_CLIENT_ID } from "./client";
import { env } from "../env";

export type ComfyProgressNode = {
  value: number;
  max: number;
  state: string;
  node_id: string;
};

export type ComfyProgressState = {
  prompt_id: string;
  nodes: Record<string, ComfyProgressNode>;
};

type ProgressHandler = (state: ComfyProgressState) => void;

let handler: ProgressHandler | null = null;
let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

export function startComfyProgress(onProgress: ProgressHandler): void {
  handler = onProgress;
  connect();
}

function connect(): void {
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const wsUrl = `${env.COMFY_URL.replace(/^http/, "ws")}/ws?clientId=${encodeURIComponent(COMFY_CLIENT_ID)}`;
  try {
    socket = new WebSocket(wsUrl);
  } catch {
    scheduleReconnect();
    return;
  }

  socket.onmessage = (event) => {
    if (typeof event.data !== "string") return;
    try {
      const message = JSON.parse(event.data) as { type?: string; data?: unknown };
      if (message.type !== "progress_state" || !message.data) return;
      const state = message.data as ComfyProgressState;
      if (state.prompt_id && state.nodes) {
        handler?.(state);
      }
    } catch {
      // Ignore malformed progress messages from ComfyUI.
    }
  };

  socket.onclose = () => {
    socket = null;
    scheduleReconnect();
  };

  socket.onerror = () => {
    socket?.close();
  };
}

function scheduleReconnect(): void {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, 2000);
}

export function stopComfyProgress(): void {
  handler = null;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (socket) {
    socket.onclose = null;
    socket.onerror = null;
    socket.close();
    socket = null;
  }
}

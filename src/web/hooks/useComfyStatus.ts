import { useEffect, useRef, useState } from "react";
import type { ComfyStatus } from "../types";

export function useComfyStatus() {
  const [status, setStatus] = useState<ComfyStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"start" | "stop" | null>(null);
  const [pollKey, setPollKey] = useState(0);
  const [imageVersion, setImageVersion] = useState(0);
  const wasRunning = useRef<boolean | null>(null);

  const starting = status?.starting ?? false;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      try {
        const response = await fetch("/api/comfy/status");
        if (!response.ok) throw new Error("Request failed");
        const data = (await response.json()) as ComfyStatus;
        if (!cancelled) {
          const started = wasRunning.current === false && data.running;
          wasRunning.current = data.running;
          setStatus(data);
          setError(null);
          if (started) setImageVersion((version) => version + 1);
        }
      } catch {
        if (!cancelled) {
          wasRunning.current = false;
          setStatus({ running: false, starting: false });
          setError("ComfyUI status unavailable");
        }
      } finally {
        if (!cancelled) timer = setTimeout(load, starting ? 1000 : 5000);
      }
    }

    load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [starting, pollKey]);

  async function toggle() {
    if (pendingAction) return;
    const action = status?.running ? "stop" : "start";
    setPendingAction(action);
    setError(null);
    try {
      const response = await fetch(`/api/comfy/${action}`, { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as ComfyStatus & { error?: string };
      if (!response.ok) throw new Error(data.error ?? `Failed to ${action} ComfyUI`);
      setStatus(data);
      setPollKey((key) => key + 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ComfyUI action failed");
    } finally {
      setPendingAction(null);
    }
  }

  return {
    status,
    error,
    pendingAction,
    toggle,
    imageVersion,
    refresh: () => setPollKey((key) => key + 1),
  };
}

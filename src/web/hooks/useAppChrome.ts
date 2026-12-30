import { useState } from "react";
import { useComfyStatus } from "./useComfyStatus";

export function useAppChrome() {
  const comfy = useComfyStatus();
  const [shuttingDown, setShuttingDown] = useState(false);

  async function shutdownServer() {
    if (shuttingDown) return;
    if (!window.confirm("Shut down the server? ComfyUI will also be stopped.")) return;
    setShuttingDown(true);
    try {
      await fetch("/api/shutdown", { method: "POST" });
    } catch {
      setShuttingDown(false);
    }
  }

  return {
    comfyStatus: comfy.status,
    comfyError: comfy.error,
    pendingAction: comfy.pendingAction,
    toggleComfy: comfy.toggle,
    imageVersion: comfy.imageVersion,
    refreshComfy: comfy.refresh,
    shuttingDown,
    shutdownServer,
  };
}

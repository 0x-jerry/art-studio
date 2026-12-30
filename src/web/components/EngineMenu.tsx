import { useFloatingDetails } from "../floating";
import type { ComfyStatus } from "../types";
import { Icon } from "./Icon";

export interface EngineMenuProps {
  comfyStatus: ComfyStatus | null;
  comfyError: string | null;
  comfyPendingAction: "start" | "stop" | null;
  onToggleComfy: () => void;
}

export function EngineMenu({
  comfyStatus,
  comfyError,
  comfyPendingAction,
  onToggleComfy,
}: EngineMenuProps) {
  const { detailsRef, triggerRef, floatingRef } = useFloatingDetails("bottom-end", 10, 360);
  const state = comfyError
    ? "error"
    : !comfyStatus
      ? "checking"
      : comfyStatus.running
        ? "running"
        : comfyStatus.starting
          ? "starting"
          : "stopped";
  const summaryText = comfyError
    ? "ComfyUI offline"
    : !comfyStatus
      ? "Checking ComfyUI"
      : comfyStatus.running
        ? "ComfyUI running"
        : comfyStatus.starting
          ? "Starting ComfyUI"
          : "ComfyUI stopped";
  const detailText = comfyError
    ? comfyError
    : !comfyStatus
      ? "Checking whether the local generation engine is available."
      : comfyStatus.running
        ? `ComfyUI is ready${comfyStatus.version ? ` · version ${comfyStatus.version}` : ""}.`
        : comfyStatus.starting
          ? "ComfyUI is warming up. This can take a moment."
          : "ComfyUI is stopped. Start it before generating new work.";
  const buttonText =
    comfyPendingAction === "stop"
      ? "Stopping..."
      : comfyPendingAction === "start"
        ? "Starting..."
        : comfyStatus?.running
          ? "Stop ComfyUI"
          : comfyStatus?.starting
            ? "Starting..."
            : "Start ComfyUI";
  const buttonDisabled =
    comfyPendingAction !== null || (!comfyStatus?.running && Boolean(comfyStatus?.starting));

  return (
    <details ref={detailsRef} className="popover engine-menu">
      <summary
        ref={triggerRef}
        id="comfy-status"
        className="engine-status"
        data-state={state}
        aria-label={`Generation engine status: ${summaryText}`}
      >
        <span className="status-dot" aria-hidden="true"></span>
        <span id="comfy-status-text" className="engine-status-text">
          {summaryText}
        </span>
        <Icon name="chevronDown" size={14} />
      </summary>
      <div ref={floatingRef} className="popover-panel engine-panel">
        <div className="engine-panel-head">
          <div>
            <p className="overline">Generation engine</p>
            <h2>ComfyUI</h2>
          </div>
          <span className="engine-badge" data-state={state}>
            {state === "running"
              ? "Online"
              : state === "starting"
                ? "Starting"
                : state === "checking"
                  ? "Checking"
                  : "Offline"}
          </span>
        </div>
        <p className="engine-detail">{detailText}</p>
        <div className="engine-actions">
          <button
            id="comfy-toggle"
            className={`button button-small ${comfyStatus?.running ? "button-secondary" : "button-primary"}`}
            type="button"
            disabled={buttonDisabled}
            onClick={onToggleComfy}
          >
            {buttonText}
          </button>
          {comfyStatus?.url && (
            <a
              id="comfy-open"
              className="button button-small button-quiet"
              href={comfyStatus.url.replace("127.0.0.1", "localhost")}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open ComfyUI
              <Icon name="external" size={14} />
            </a>
          )}
        </div>
      </div>
    </details>
  );
}

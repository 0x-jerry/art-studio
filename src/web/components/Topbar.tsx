import { useEffect } from "react";
import { useFloatingDetails } from "../floating";
import type { ComfyStatus } from "../types";
import { AppNav } from "./AppNav";
import { EngineMenu } from "./EngineMenu";
import { Icon } from "./Icon";
import { Link } from "react-router";
import { ThemeToggle } from "./ThemeToggle";

export interface TopbarProps {
  comfyStatus: ComfyStatus | null;
  comfyError: string | null;
  comfyPendingAction: "start" | "stop" | null;
  onToggleComfy: () => void;
  onRefresh: () => void;
  onShutdown: () => void;
  shuttingDown: boolean;
}

export function Topbar({
  comfyStatus,
  comfyError,
  comfyPendingAction,
  onToggleComfy,
  onRefresh,
  onShutdown,
  shuttingDown,
}: TopbarProps) {
  const moreMenu = useFloatingDetails("bottom-end", 10, 340);

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      document.querySelectorAll<HTMLDetailsElement>("details.popover[open]").forEach((menu) => {
        if (!menu.contains(event.target as Node)) menu.open = false;
      });
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      document.querySelectorAll<HTMLDetailsElement>("details.popover[open]").forEach((menu) => {
        menu.open = false;
      });
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link className="brand" to="/" aria-label="Art Studio home">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="image" size={18} />
          </span>
          <span className="brand-name brand-name-full">Art Studio</span>
          <span className="brand-name brand-name-short">Studio</span>
          <span className="brand-tag">Local</span>
        </Link>
        <AppNav />
        <div className="topbar-actions">
          <EngineMenu
            comfyStatus={comfyStatus}
            comfyError={comfyError}
            comfyPendingAction={comfyPendingAction}
            onToggleComfy={onToggleComfy}
          />
          <span className="topbar-divider" aria-hidden="true"></span>
          <button
            id="refresh-button"
            className="icon-button icon-button-label"
            type="button"
            title="Refresh history and engine status"
            onClick={onRefresh}
          >
            <Icon name="refresh" />
            <span className="button-label">Refresh</span>
          </button>
          <ThemeToggle />
          <details ref={moreMenu.detailsRef} className="popover more-menu">
            <summary
              ref={moreMenu.triggerRef}
              className="icon-button"
              aria-label="More actions"
              title="More actions"
            >
              <Icon name="more" />
            </summary>
            <div ref={moreMenu.floatingRef} className="popover-panel more-panel">
              <p className="overline">Server controls</p>
              <button
                id="shutdown-button"
                className="menu-button menu-button-danger"
                type="button"
                disabled={shuttingDown}
                onClick={onShutdown}
              >
                <Icon name="power" size={17} />
                {shuttingDown ? "Shutting down..." : "Shut down server"}
              </button>
              <p className="menu-note">Stops Art Studio and ComfyUI. Active generations may be interrupted.</p>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}

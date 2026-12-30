import { useEffect, useRef } from "react";
import { formatTime } from "../generation";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import type { Generation } from "../types";
import { Icon } from "./Icon";

export interface ErrorDialogProps {
  generation: Generation | null;
  workflowName: string;
  onClose: () => void;
}

export function ErrorDialog({ generation, workflowName, onClose }: ErrorDialogProps) {
  const { copied, failed, copy, reset } = useCopyToClipboard();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const open = generation !== null;

  useEffect(() => {
    document.body.classList.toggle("dialog-open", open);
    return () => document.body.classList.remove("dialog-open");
  }, [open]);

  useEffect(() => {
    reset();
  }, [generation?.id]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus?.({ preventScroll: true });
    };
  }, [open]);

  return (
    <div
      id="error-dialog"
      className="error-dialog"
      hidden={!open}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {generation && (
        <div
          ref={dialogRef}
          className="error-dialog-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="error-dialog-title"
        >
          <div className="error-dialog-head">
            <div className="error-dialog-title-wrap">
              <span className="error-dialog-icon" aria-hidden="true">
                <Icon name="alert" size={20} />
              </span>
              <div>
                <p className="overline">Generation failed</p>
                <h3 id="error-dialog-title">{workflowName}</h3>
              </div>
            </div>
            <button
              ref={closeRef}
              className="icon-button error-dialog-close"
              type="button"
              aria-label="Close error details"
              onClick={onClose}
            >
              <Icon name="close" />
            </button>
          </div>

          <section className="error-dialog-section">
            <h4>Prompt</h4>
            <p className="error-dialog-prompt">{generation.prompt}</p>
          </section>

          <pre className="error-dialog-body" tabIndex={0}>
            {generation.error ?? "No error details were recorded."}
          </pre>

          <div className="error-dialog-footer">
            <span className="error-dialog-meta">
              {formatTime(generation.created_at)} · seed {generation.seed}
            </span>
            <div className="error-dialog-actions">
              <button
                className={`button button-small button-secondary${failed ? " button-copy-failed" : ""}`}
                type="button"
                disabled={!generation.error}
                onClick={() => generation.error && copy(generation.error)}
              >
                <Icon name={copied ? "check" : failed ? "alert" : "copy"} size={15} />
                {copied ? "Copied" : failed ? "Copy failed" : "Copy error"}
              </button>
              <button className="button button-small button-primary" type="button" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

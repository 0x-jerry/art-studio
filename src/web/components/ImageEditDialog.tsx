import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnnotationEditPanel } from "./AnnotationEditPanel";
import { Icon } from "./Icon";
import { MaskEditPanel } from "./MaskEditPanel";

export interface ImageEditDialogProps {
  src: string;
  filename: string;
  workflowId?: string;
  maskSupported?: boolean;
  showSendToChat?: boolean;
  onGenerated?: (generationId: string) => void;
  onSentToChat?: () => void;
  onClose: () => void;
}

type EditMode = "annotate" | "mask";

export function ImageEditDialog({
  src,
  filename,
  workflowId = "",
  maskSupported = false,
  showSendToChat = false,
  onGenerated,
  onSentToChat,
  onClose,
}: ImageEditDialogProps) {
  const [mode, setMode] = useState<EditMode>("annotate");
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const handleImageLoad = useCallback((loaded: HTMLImageElement | null) => {
    setImage(loaded);
  }, []);

  useEffect(() => {
    document.body.classList.add("dialog-open");
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.classList.remove("dialog-open");
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div
      className="image-edit-dialog"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="image-edit-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-edit-title"
      >
        <header className="image-edit-header">
          <div className="image-edit-title-wrap">
            <p className="overline">Edit image</p>
            <h3 id="image-edit-title" title={filename}>
              {filename}
            </h3>
          </div>
          {maskSupported && (
            <div className="image-edit-modes" role="tablist" aria-label="Edit mode">
              <button
                className={`image-edit-mode${mode === "annotate" ? " active" : ""}`}
                type="button"
                role="tab"
                aria-selected={mode === "annotate"}
                onClick={() => setMode("annotate")}
              >
                Annotate
              </button>
              <button
                className={`image-edit-mode${mode === "mask" ? " active" : ""}`}
                type="button"
                role="tab"
                aria-selected={mode === "mask"}
                onClick={() => setMode("mask")}
              >
                Mask edit
              </button>
            </div>
          )}
          <button
            ref={closeRef}
            className="icon-button image-edit-close"
            type="button"
            aria-label="Close image editor"
            title="Close (Esc)"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </header>

        {mode === "mask" && maskSupported ? (
          <MaskEditPanel
            src={src}
            filename={filename}
            image={image}
            onImageLoad={handleImageLoad}
            workflowId={workflowId}
            onGenerated={onGenerated ?? (() => undefined)}
            showSendToChat={showSendToChat}
            onSentToChat={onSentToChat}
          />
        ) : (
          <AnnotationEditPanel
            src={src}
            filename={filename}
            image={image}
            onImageLoad={handleImageLoad}
            showSendToChat={showSendToChat}
            onSentToChat={onSentToChat}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}

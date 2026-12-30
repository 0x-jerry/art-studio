import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  editedFilename,
  exportAnnotatedPng,
  exportAnnotatedWebp,
  type Annotation,
  type AnnotationTool,
} from "../annotation";
import { AnnotationCanvas } from "./AnnotationCanvas";
import { Icon } from "./Icon";

export interface ImageEditDialogProps {
  src: string;
  filename: string;
  onClose: () => void;
}

const TOOLS: { id: AnnotationTool; label: string }[] = [
  { id: "pen", label: "Pen" },
  { id: "rectangle", label: "Rectangle" },
  { id: "ellipse", label: "Ellipse" },
  { id: "arrow", label: "Arrow" },
  { id: "text", label: "Text" },
  { id: "move", label: "Move" },
];

const SWATCHES = ["#ffffff", "#18181b", "#e5484d", "#f5a524", "#3b82f6", "#22c55e"];

export function ImageEditDialog({ src, filename, onClose }: ImageEditDialogProps) {
  const [tool, setTool] = useState<AnnotationTool>("pen");
  const [color, setColor] = useState("#e5484d");
  const [strokeWidth, setStrokeWidth] = useState(6);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [busy, setBusy] = useState<"copy" | "download" | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "z" &&
        !(event.target instanceof HTMLInputElement)
      ) {
        event.preventDefault();
        setAnnotations((current) => current.slice(0, -1));
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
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
      if (copyTimer.current) clearTimeout(copyTimer.current);
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  async function copy() {
    if (busy || !image) return;
    setBusy("copy");
    setError(null);
    setCopied(false);
    try {
      const blob = await exportAnnotatedPng(image, annotations);
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
        setError("Clipboard image copy is not available in this browser");
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message.startsWith("Failed to export")
          ? caught.message
          : "Could not copy image to clipboard. Use Download instead.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function download() {
    if (busy || !image) return;
    setBusy("download");
    setError(null);
    try {
      const blob = await exportAnnotatedWebp(image, annotations);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = editedFilename(filename);
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to export image");
    } finally {
      setBusy(null);
    }
  }

  const status = error
    ? { text: error, className: "image-edit-error" }
    : copied
      ? { text: "Copied image to clipboard", className: "image-edit-copied" }
      : image === null
        ? { text: "Loading image…", className: "" }
        : {
            text:
              tool === "text"
                ? "Click the image, then type your annotation"
                : tool === "move"
                  ? "Drag to move · double-click text to edit"
                : "Drag on the image to annotate · Ctrl+Z to undo",
            className: "",
          };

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

        <div className="image-edit-toolbar">
          <div className="image-edit-tool-group" role="group" aria-label="Annotation tool">
            {TOOLS.map((item) => (
              <button
                key={item.id}
                className={`image-edit-tool${tool === item.id ? " active" : ""}`}
                type="button"
                aria-pressed={tool === item.id}
                onClick={() => setTool(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="image-edit-tool-group image-edit-colors" role="group" aria-label="Annotation color">
            {SWATCHES.map((swatch) => (
              <button
                key={swatch}
                className={`image-edit-swatch${color.toLowerCase() === swatch ? " active" : ""}`}
                type="button"
                style={{ backgroundColor: swatch }}
                aria-label={`Color ${swatch}`}
                aria-pressed={color.toLowerCase() === swatch}
                onClick={() => setColor(swatch)}
              />
            ))}
            <label className="image-edit-color-custom" title="Custom color">
              <span className="sr-only">Custom annotation color</span>
              <input
                type="color"
                value={color}
                onChange={(event) => setColor(event.target.value)}
              />
            </label>
          </div>

          <label className="image-edit-size">
            <span>Size</span>
            <input
              className="image-edit-size-range"
              type="range"
              min={2}
              max={24}
              value={strokeWidth}
              style={{ "--range-progress": `${((strokeWidth - 2) / 22) * 100}%` } as CSSProperties}
              onChange={(event) => setStrokeWidth(Number(event.target.value))}
            />
            <span className="image-edit-size-value">{strokeWidth}</span>
          </label>

          <div className="image-edit-toolbar-end">
            <button
              className="button button-small button-secondary"
              type="button"
              disabled={annotations.length === 0}
              onClick={() => setAnnotations((current) => current.slice(0, -1))}
            >
              Undo
            </button>
            <button
              className="button button-small button-secondary"
              type="button"
              disabled={annotations.length === 0}
              onClick={() => setAnnotations([])}
            >
              Clear
            </button>
          </div>
        </div>

        <AnnotationCanvas
          src={src}
          alt={`Annotate ${filename}`}
          tool={tool}
          color={color}
          strokeWidth={strokeWidth}
          annotations={annotations}
          onChange={setAnnotations}
          onImageLoad={handleImageLoad}
        />

        <footer className="image-edit-footer">
          <div className={`image-edit-status ${status.className}`}>
            {copied && <Icon name="check" size={13} />}
            <span>{status.text}</span>
          </div>
          <div className="image-edit-actions">
            <button
              className="button button-small button-secondary"
              type="button"
              disabled={busy !== null || image === null}
              onClick={copy}
            >
              <Icon name={copied ? "check" : "copy"} size={15} />
              <span>{busy === "copy" ? "Copying..." : "Copy"}</span>
            </button>
            <button
              className="button button-small button-primary"
              type="button"
              disabled={busy !== null || image === null}
              onClick={download}
            >
              <Icon name="download" size={15} />
              <span>{busy === "download" ? "Exporting..." : "Download WebP"}</span>
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

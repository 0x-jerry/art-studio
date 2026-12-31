import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router";
import {
  editedFilename,
  exportAnnotatedPng,
  exportAnnotatedWebp,
  type Annotation,
  type AnnotationTool,
} from "../annotation";
import { uploadImageForChat } from "../chat/handoff";
import { AnnotationCanvas } from "./AnnotationCanvas";
import { Icon } from "./Icon";

const TOOLS: { id: AnnotationTool; label: string }[] = [
  { id: "pen", label: "Pen" },
  { id: "rectangle", label: "Rectangle" },
  { id: "ellipse", label: "Ellipse" },
  { id: "arrow", label: "Arrow" },
  { id: "text", label: "Text" },
  { id: "move", label: "Move" },
  { id: "pan", label: "Pan" },
];

const SWATCHES = ["#ffffff", "#18181b", "#e5484d", "#f5a524", "#3b82f6", "#22c55e"];

export interface AnnotationEditPanelProps {
  src: string;
  filename: string;
  image: HTMLImageElement | null;
  onImageLoad: (image: HTMLImageElement | null) => void;
  showSendToChat?: boolean;
  onSentToChat?: () => void;
}

export function AnnotationEditPanel({
  src,
  filename,
  image,
  onImageLoad,
  showSendToChat = false,
  onSentToChat,
}: AnnotationEditPanelProps) {
  const navigate = useNavigate();
  const [tool, setTool] = useState<AnnotationTool>("pen");
  const [color, setColor] = useState("#e5484d");
  const [strokeWidth, setStrokeWidth] = useState(6);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [busy, setBusy] = useState<"copy" | "download" | "chat" | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "z" &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
        setAnnotations((current) => current.slice(0, -1));
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (copyTimer.current) clearTimeout(copyTimer.current);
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

  async function sendToChat() {
    if (busy || !image) return;
    setBusy("chat");
    setError(null);
    try {
      const blob = await exportAnnotatedPng(image, annotations);
      const file = new File([blob], editedFilename(filename).replace(/\.webp$/i, ".png"), {
        type: "image/png",
      });
      const attachments = await uploadImageForChat(file);
      navigate("/chat", { state: { chatAttachments: attachments } });
      onSentToChat?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to send image to chat");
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
                ? "Click the image, then type your annotation · Scroll to zoom"
                : tool === "move"
                  ? "Drag to move · double-click text to edit · Scroll to zoom"
                  : tool === "pan"
                    ? "Drag to pan · Scroll to zoom"
                    : "Drag on the image to annotate · Ctrl+Z to undo · Scroll to zoom",
            className: "",
          };

  return (
    <>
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
            <input type="color" value={color} onChange={(event) => setColor(event.target.value)} />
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
        onImageLoad={onImageLoad}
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
            className="button button-small button-secondary"
            type="button"
            disabled={busy !== null || image === null}
            onClick={download}
          >
            <Icon name="download" size={15} />
            <span>{busy === "download" ? "Exporting..." : "Download WebP"}</span>
          </button>
          {showSendToChat && (
            <button
              className="button button-small button-primary"
              type="button"
              disabled={busy !== null || image === null}
              onClick={() => void sendToChat()}
            >
              <Icon name="chat" size={15} />
              <span>{busy === "chat" ? "Sending..." : "Send to chat"}</span>
            </button>
          )}
        </div>
      </footer>
    </>
  );
}

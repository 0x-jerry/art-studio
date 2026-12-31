import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router";
import { fetchImageFile, fetchOutputImageFile, uploadImageForChat } from "../chat/handoff";
import { maskHasPaint, type MaskStroke, type MaskTool } from "../mask";
import { submitMaskEdit, waitForMaskGeneration } from "../mask/api";
import type { Generation } from "../types";
import { Icon } from "./Icon";
import { MaskCanvas } from "./MaskCanvas";

export interface MaskEditPanelProps {
  src: string;
  filename: string;
  image: HTMLImageElement | null;
  onImageLoad: (image: HTMLImageElement | null) => void;
  workflowId: string;
  onGenerated: (generationId: string) => void;
  showSendToChat?: boolean;
  onSentToChat?: () => void;
}

export function MaskEditPanel({
  src,
  filename,
  image,
  onImageLoad,
  workflowId,
  onGenerated,
  showSendToChat = false,
  onSentToChat,
}: MaskEditPanelProps) {
  const navigate = useNavigate();
  const [tool, setTool] = useState<MaskTool>("paint");
  const [brushSize, setBrushSize] = useState(28);
  const [strokes, setStrokes] = useState<MaskStroke[]>([]);
  const [prompt, setPrompt] = useState("");
  const [status, setStatus] = useState<"idle" | "running" | "completed" | "failed">("idle");
  const [progress, setProgress] = useState<Generation["progress"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Generation | null>(null);
  const [sendingToChat, setSendingToChat] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);

  const hasPaint = image !== null && maskHasPaint(strokes, image.naturalWidth, image.naturalHeight);
  const running = status === "running";
  const canSubmit =
    !running && hasPaint && prompt.trim().length > 0 && workflowId.length > 0 && image !== null;

  useEffect(() => {
    if (status === "completed" || status === "failed") {
      setStatus("idle");
      setError(null);
      setProgress(null);
      setResult(null);
    }
    // Only reset when the user edits the prompt or mask after a finished attempt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt, strokes]);

  async function generate() {
    if (!canSubmit || !image) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setStatus("running");
    setError(null);
    setProgress(null);
    setResult(null);
    try {
      const queued = await submitMaskEdit({
        src,
        image,
        strokes,
        workflow: workflowId,
        prompt: prompt.trim(),
        signal: controller.signal,
      });
      setProgress(queued.progress);
      const result = await waitForMaskGeneration(
        queued.id,
        (generation) => {
          if (mountedRef.current) setProgress(generation.progress);
        },
        controller.signal,
      );
      if (!mountedRef.current) return;
      if (result.status === "completed") {
        setStatus("completed");
        setResult(result);
        onGenerated(result.id);
      } else {
        setStatus("failed");
        setError(result.error ?? "Mask edit failed");
      }
    } catch (caught) {
      if (controller.signal.aborted || !mountedRef.current) return;
      setStatus("failed");
      setError(caught instanceof Error ? caught.message : "Mask edit failed");
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }

  async function sendToChat() {
    if (sendingToChat || running || !image) return;
    setSendingToChat(true);
    setError(null);
    try {
      const output = result?.images[0];
      const file = output
        ? await fetchOutputImageFile(output.url, output.filename)
        : await fetchImageFile(src, filename);
      const attachments = await uploadImageForChat(file);
      navigate("/chat", { state: { chatAttachments: attachments } });
      onSentToChat?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to send image to chat");
      setSendingToChat(false);
    }
  }

  const statusInfo = error
    ? { text: error, className: "image-edit-error" }
    : status === "running"
      ? {
          text: progress?.node
            ? `${Math.round(progress.percent ?? 0)}% · ${progress.node}`
            : "Queued mask edit…",
          className: "",
        }
      : status === "completed"
        ? {
            text: showSendToChat
              ? "Mask edit completed — send it to chat or close to see it in history"
              : "Mask edit completed — close to see it in history",
            className: "image-edit-copied",
          }
        : !hasPaint
          ? { text: "Paint over the area to regenerate", className: "" }
          : prompt.trim().length === 0
            ? { text: "Describe what should replace the masked area", className: "" }
            : { text: "Masked edits always sample from full noise", className: "" };

  return (
    <>
      <div className="image-edit-toolbar mask-edit-toolbar">
        <div className="image-edit-tool-group" role="group" aria-label="Mask tool">
          <button
            className={`image-edit-tool${tool === "paint" ? " active" : ""}`}
            type="button"
            aria-pressed={tool === "paint"}
            disabled={running}
            onClick={() => setTool("paint")}
          >
            Paint
          </button>
          <button
            className={`image-edit-tool${tool === "erase" ? " active" : ""}`}
            type="button"
            aria-pressed={tool === "erase"}
            disabled={running}
            onClick={() => setTool("erase")}
          >
            Erase
          </button>
          <button
            className={`image-edit-tool${tool === "pan" ? " active" : ""}`}
            type="button"
            aria-pressed={tool === "pan"}
            disabled={running}
            onClick={() => setTool("pan")}
          >
            Pan
          </button>
        </div>

        <label className="image-edit-size">
          <span>Brush</span>
          <input
            className="image-edit-size-range"
            type="range"
            min={6}
            max={80}
            value={brushSize}
            disabled={running || tool === "pan"}
            style={{ "--range-progress": `${((brushSize - 6) / 74) * 100}%` } as CSSProperties}
            onChange={(event) => setBrushSize(Number(event.target.value))}
          />
          <span className="image-edit-size-value">{brushSize}</span>
        </label>

        <div className="image-edit-toolbar-end">
          <button
            className="button button-small button-secondary"
            type="button"
            disabled={running || strokes.length === 0}
            onClick={() => setStrokes((current) => current.slice(0, -1))}
          >
            Undo
          </button>
          <button
            className="button button-small button-secondary"
            type="button"
            disabled={running || strokes.length === 0}
            onClick={() => setStrokes([])}
          >
            Clear
          </button>
        </div>
      </div>

      <MaskCanvas
        src={src}
        alt={`Mask ${filename}`}
        tool={tool}
        brushSize={brushSize}
        strokes={strokes}
        onChange={setStrokes}
        onImageLoad={onImageLoad}
      />

      <div className="mask-edit-prompt">
        <label htmlFor="mask-edit-prompt-input">Replace the masked area with</label>
        <textarea
          id="mask-edit-prompt-input"
          value={prompt}
          rows={2}
          maxLength={10000}
          disabled={running}
          placeholder="Describe the change for the masked area…"
          onChange={(event) => setPrompt(event.target.value)}
        />
        <span className="mask-edit-workflow">
          Workflow: {workflowId || "none"} · Scroll to zoom · Pan to drag
        </span>
      </div>

      {result?.images[0] && (
        <div className="mask-edit-result" aria-label="Mask edit result">
          <img src={result.images[0].url} alt={`Result ${result.images[0].filename}`} />
          <div className="mask-edit-result-meta">
            <span>Mask edit result</span>
            <span>{result.images[0].filename}</span>
          </div>
        </div>
      )}

      <footer className="image-edit-footer">
        <div className={`image-edit-status ${statusInfo.className}`}>
          {status === "completed" && <Icon name="check" size={13} />}
          <span>{statusInfo.text}</span>
        </div>
        <div className="image-edit-actions">
          <button
            className="button button-small button-secondary"
            type="button"
            disabled={!canSubmit}
            onClick={() => void generate()}
          >
            {running ? "Generating…" : status === "failed" ? "Retry" : "Generate mask edit"}
          </button>
          {showSendToChat && (
            <button
              className="button button-small button-primary"
              type="button"
              title={
                result?.images[0]
                  ? "Send the mask edit result to chat"
                  : "Send the current image to chat"
              }
              disabled={sendingToChat || running || image === null}
              onClick={() => void sendToChat()}
            >
              <Icon name="chat" size={15} />
              <span>{sendingToChat ? "Sending..." : "Send to chat"}</span>
            </button>
          )}
        </div>
      </footer>
    </>
  );
}

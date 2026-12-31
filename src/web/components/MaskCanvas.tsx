import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { pointFromEvent } from "../annotation";
import { renderMaskPreview, type MaskStroke, type MaskTool } from "../mask";
import { CanvasZoomControls } from "./CanvasZoomControls";
import { useCanvasImage } from "./useCanvasImage";
import { CANVAS_ZOOM_STEP, canvasRenderScale, useCanvasView } from "./useCanvasView";

export interface MaskCanvasProps {
  src: string;
  alt: string;
  tool: MaskTool;
  brushSize: number;
  strokes: readonly MaskStroke[];
  onChange: (strokes: MaskStroke[]) => void;
  onImageLoad: (image: HTMLImageElement | null) => void;
}

export function MaskCanvas({
  src,
  alt,
  tool,
  brushSize,
  strokes,
  onChange,
  onImageLoad,
}: MaskCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const activePointer = useRef<number | null>(null);
  const draftRef = useRef<MaskStroke | null>(null);
  const { image, display } = useCanvasImage(src, stageRef, onImageLoad);
  const [draft, setDraft] = useState<MaskStroke | null>(null);
  const { view, zoomBy, resetView, panning, beginPan, movePan, endPan } = useCanvasView(
    stageRef,
    src,
  );

  useEffect(() => {
    setDraft(null);
    activePointer.current = null;
  }, [src]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image || display.width === 0) return;
    const pixelScale = canvasRenderScale(display, view.zoom);
    const pixelWidth = Math.round(display.width * pixelScale);
    const pixelHeight = Math.round(display.height * pixelScale);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    canvas.style.width = `${display.width}px`;
    canvas.style.height = `${display.height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
    ctx.clearRect(0, 0, display.width, display.height);
    ctx.drawImage(image, 0, 0, display.width, display.height);

    let overlay = overlayRef.current;
    if (!overlay) {
      overlay = document.createElement("canvas");
      overlayRef.current = overlay;
    }
    if (overlay.width !== pixelWidth || overlay.height !== pixelHeight) {
      overlay.width = pixelWidth;
      overlay.height = pixelHeight;
    }
    const overlayCtx = overlay.getContext("2d");
    if (!overlayCtx) return;
    overlayCtx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
    const accent = getComputedStyle(canvas).getPropertyValue("--edit-active").trim() || "#3448f5";
    renderMaskPreview(
      overlayCtx,
      draft ? [...strokes, draft] : strokes,
      display.width,
      display.height,
      accent,
    );
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.drawImage(overlay, 0, 0, display.width, display.height);
    ctx.restore();
  }, [image, display, strokes, draft, view.zoom]);

  function updateDraft(next: MaskStroke | null) {
    draftRef.current = next;
    setDraft(next);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!image || display.width === 0) return;
    if (tool === "pan" || event.button === 1) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      beginPan(event.pointerId, event.clientX, event.clientY, view.pan.x, view.pan.y);
      return;
    }
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointer.current = event.pointerId;
    const rect = event.currentTarget.getBoundingClientRect();
    const point = pointFromEvent(event, rect);
    updateDraft({
      mode: tool === "erase" ? "erase" : "paint",
      width: brushSize / Math.max(1, rect.width),
      points: [point],
    });
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (movePan(event.pointerId, event.clientX, event.clientY)) {
      event.preventDefault();
      return;
    }
    if (activePointer.current !== event.pointerId) return;
    const current = draftRef.current;
    if (!current) return;
    const point = pointFromEvent(event, event.currentTarget.getBoundingClientRect());
    updateDraft({ ...current, points: [...current.points, point] });
  }

  function finishPointer(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (endPan(event.pointerId)) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      return;
    }
    if (activePointer.current !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    activePointer.current = null;
    const current = draftRef.current;
    updateDraft(null);
    if (current && current.points.length > 0) {
      onChange([...strokes, current]);
    }
  }

  function cancelPointer(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (endPan(event.pointerId)) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      return;
    }
    if (activePointer.current !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    activePointer.current = null;
    updateDraft(null);
  }

  const cursor = tool === "pan" ? (panning ? "grabbing" : "grab") : "crosshair";

  return (
    <div ref={stageRef} className="image-edit-stage mask-edit-stage">
      <div
        className="image-edit-canvas-wrap mask-edit-canvas-wrap"
        style={{
          width: display.width || undefined,
          height: display.height || undefined,
          transform: `translate(${view.pan.x}px, ${view.pan.y}px) scale(${view.zoom})`,
        }}
      >
        <canvas
          ref={canvasRef}
          className="image-edit-canvas mask-edit-canvas"
          role="img"
          aria-label={alt}
          style={{ cursor }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={cancelPointer}
        />
      </div>
      <CanvasZoomControls
        zoom={view.zoom}
        onZoomOut={() => zoomBy(1 / CANVAS_ZOOM_STEP)}
        onZoomIn={() => zoomBy(CANVAS_ZOOM_STEP)}
        onReset={resetView}
      />
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import {
  normalizeSketchPoint,
  renderSketch,
  type SketchStroke,
  type SketchTool,
} from "../sketch";

const LOGICAL_SIZE = 1024;

export type SketchCanvasProps = {
  strokes: readonly SketchStroke[];
  tool: SketchTool;
  brushSize: number;
  width?: number;
  height?: number;
  disabled?: boolean;
  onStroke: (stroke: SketchStroke) => void;
  onBrushSizeChange?: (size: number) => void;
};

export function SketchCanvas({
  strokes,
  tool,
  brushSize,
  width = LOGICAL_SIZE,
  height = width,
  disabled = false,
  onStroke,
  onBrushSizeChange,
}: SketchCanvasProps) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorRef = useRef<HTMLDivElement | null>(null);
  const draftRef = useRef<SketchStroke | null>(null);
  const activePointerRef = useRef<number | null>(null);
  const [draft, setDraft] = useState<SketchStroke | null>(null);
  const [backing, setBacking] = useState({ width: LOGICAL_SIZE, height: LOGICAL_SIZE });
  const wheelPropsRef = useRef({ brushSize, disabled, onBrushSizeChange });
  wheelPropsRef.current = { brushSize, disabled, onBrushSizeChange };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function updateBacking() {
      const rect = canvas!.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextWidth = Math.max(256, Math.min(2048, Math.round((rect.width || 512) * dpr)));
      const nextHeight = Math.max(256, Math.min(2048, Math.round((rect.height || 512) * dpr)));
      setBacking((previous) =>
        previous.width === nextWidth && previous.height === nextHeight
          ? previous
          : { width: nextWidth, height: nextHeight },
      );
    }
    updateBacking();
    const observer = new ResizeObserver(updateBacking);
    observer.observe(canvas);
    window.addEventListener("resize", updateBacking);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateBacking);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const cursor = cursorRef.current;
    if (!canvas || !cursor) return;
    const rect = canvas.getBoundingClientRect();
    const diameter = Math.max(1, brushSize * (Math.min(rect.width, rect.height) / LOGICAL_SIZE));
    cursor.style.width = `${diameter}px`;
    cursor.style.height = `${diameter}px`;
  }, [backing, brushSize, width, height]);

  useEffect(() => {
    if (disabled) cursorRef.current?.classList.remove("is-visible");
  }, [disabled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== backing.width || canvas.height !== backing.height) {
      canvas.width = backing.width;
      canvas.height = backing.height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(backing.width / width, 0, 0, backing.height / height, 0, 0);
    const all = draft ? [...strokes, draft] : strokes;
    renderSketch(ctx, all, width, height);
  }, [backing, draft, strokes, width, height]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function handleWheel(event: WheelEvent) {
      const current = wheelPropsRef.current;
      if (current.disabled || !current.onBrushSizeChange) return;
      event.preventDefault();
      if (event.deltaY === 0) return;
      const magnitude = Math.max(1, Math.min(8, Math.round(Math.abs(event.deltaY) / 50)));
      const step = event.deltaY < 0 ? magnitude : -magnitude;
      const next = Math.max(1, Math.min(64, current.brushSize + step));
      if (next !== current.brushSize) current.onBrushSizeChange(next);
    }
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, []);

  function pointFromEvent(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return normalizeSketchPoint(event.clientX, event.clientY, rect);
  }

  function updateCursorPosition(event: React.PointerEvent<HTMLCanvasElement>) {
    const cursor = cursorRef.current;
    const shell = shellRef.current;
    if (!cursor || !shell) return;
    if (event.pointerType === "touch") {
      cursor.classList.remove("is-visible");
      return;
    }
    const rect = shell.getBoundingClientRect();
    cursor.style.left = `${event.clientX - rect.left}px`;
    cursor.style.top = `${event.clientY - rect.top}px`;
    cursor.classList.add("is-visible");
  }

  function hideCursor() {
    cursorRef.current?.classList.remove("is-visible");
  }

  function updateDraft(next: SketchStroke | null) {
    draftRef.current = next;
    setDraft(next);
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    updateCursorPosition(event);
    if (disabled || event.button !== 0 || activePointerRef.current !== null) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointerRef.current = event.pointerId;
    updateDraft({ mode: tool, width: brushSize, points: [pointFromEvent(event)] });
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    updateCursorPosition(event);
    if (activePointerRef.current !== event.pointerId) return;
    const current = draftRef.current;
    if (!current) return;
    const point = pointFromEvent(event);
    const last = current.points[current.points.length - 1];
    if (last && Math.abs(last.x - point.x) < 0.0005 && Math.abs(last.y - point.y) < 0.0005) {
      return;
    }
    updateDraft({ ...current, points: [...current.points, point] });
  }

  function finishStroke(event: React.PointerEvent<HTMLCanvasElement>, commit: boolean) {
    if (activePointerRef.current !== event.pointerId) return;
    activePointerRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const finished = draftRef.current;
    updateDraft(null);
    if (commit && finished && finished.points.length > 0) onStroke(finished);
  }

  return (
    <div
      ref={shellRef}
      className="sketch-canvas-shell"
      style={{
        aspectRatio: `${width} / ${height}`,
        width: `min(760px, 100%, calc(68vh * ${width / height}))`,
      }}
    >
      <canvas
        ref={canvasRef}
        className="sketch-canvas"
        data-tool={tool}
        aria-label="Sketch canvas"
        onPointerEnter={updateCursorPosition}
        onPointerLeave={hideCursor}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishStroke(event, true)}
        onPointerCancel={(event) => finishStroke(event, false)}
        onLostPointerCapture={(event) => finishStroke(event, false)}
      />
      <div ref={cursorRef} className="sketch-cursor" data-tool={tool} aria-hidden="true" />
    </div>
  );
}

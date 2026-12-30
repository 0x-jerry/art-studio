import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  drawAnnotation,
  drawSelectionBox,
  hitTestAnnotation,
  pointFromEvent,
  topmostAnnotationAt,
  topmostTextAt,
  translateAnnotation,
  type Annotation,
  type AnnotationTool,
  type Point,
} from "../annotation";
import { useAnnotationSelection } from "../hooks/useAnnotationSelection";
import { AnnotationContextMenu } from "./AnnotationContextMenu";
import { TextAnnotationEditor, type TextEditorDraft } from "./TextAnnotationEditor";

export interface AnnotationCanvasProps {
  src: string;
  alt: string;
  tool: AnnotationTool;
  color: string;
  strokeWidth: number;
  annotations: readonly Annotation[];
  onChange: (annotations: Annotation[]) => void;
  onImageLoad: (image: HTMLImageElement | null) => void;
}

export function AnnotationCanvas({
  src,
  alt,
  tool,
  color,
  strokeWidth,
  annotations,
  onChange,
  onImageLoad,
}: AnnotationCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activePointer = useRef<number | null>(null);
  const draftRef = useRef<Annotation | null>(null);
  const editorRef = useRef<TextEditorDraft | null>(null);
  const moveRef = useRef<{
    index: number;
    origin: Point;
    original: Annotation;
    moved: boolean;
  } | null>(null);
  const onImageLoadRef = useRef(onImageLoad);
  onImageLoadRef.current = onImageLoad;

  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [display, setDisplay] = useState({ width: 0, height: 0 });
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [editor, setEditor] = useState<TextEditorDraft | null>(null);
  const [hovered, setHovered] = useState(false);
  const selection = useAnnotationSelection(annotations, onChange, editor !== null);

  useEffect(() => {
    let cancelled = false;
    const next = new Image();
    next.onload = () => {
      if (cancelled) return;
      setImage(next);
      onImageLoadRef.current(next);
    };
    next.onerror = () => {
      if (cancelled) return;
      setImage(null);
      onImageLoadRef.current(null);
    };
    next.src = src;
    return () => {
      cancelled = true;
      next.onload = null;
      next.onerror = null;
      onImageLoadRef.current(null);
    };
  }, [src]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!image || !stage) return;
    const update = () => {
      const rect = stage.getBoundingClientRect();
      const style = getComputedStyle(stage);
      const availableWidth =
        rect.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const availableHeight =
        rect.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (availableWidth <= 0 || availableHeight <= 0) return;
      const scale = Math.min(
        availableWidth / image.naturalWidth,
        availableHeight / image.naturalHeight,
      );
      const width = Math.max(1, Math.floor(image.naturalWidth * scale));
      const height = Math.max(1, Math.floor(image.naturalHeight * scale));
      setDisplay((current) =>
        current.width === width && current.height === height ? current : { width, height },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [image]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image || display.width === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(display.width * dpr);
    const pixelHeight = Math.round(display.height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    canvas.style.width = `${display.width}px`;
    canvas.style.height = `${display.height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, display.width, display.height);
    ctx.drawImage(image, 0, 0, display.width, display.height);
    const movingIndex = moveRef.current?.index ?? -1;
    const editingIndex = editorRef.current?.index ?? -1;
    const selectedIndex = selection.selectedIndex;
    for (let index = 0; index < annotations.length; index++) {
      if (index === movingIndex && draft) continue;
      if (index === editingIndex) continue;
      drawAnnotation(ctx, annotations[index], display.width, display.height);
    }
    if (draft) drawAnnotation(ctx, draft, display.width, display.height);
    const accent = getComputedStyle(canvas).getPropertyValue("--edit-active").trim() || "#3448f5";
    if (draft && moveRef.current) {
      drawSelectionBox(ctx, draft, display.width, display.height, accent);
    } else if (selectedIndex !== null && annotations[selectedIndex] && !editor) {
      drawSelectionBox(ctx, annotations[selectedIndex], display.width, display.height, accent);
    }
  }, [image, display, annotations, draft, editor, selection.selectedIndex]);

  function updateDraft(next: Annotation | null) {
    draftRef.current = next;
    setDraft(next);
  }

  function updateEditor(next: TextEditorDraft | null) {
    editorRef.current = next;
    setEditor(next);
  }

  function commitEditor() {
    const current = editorRef.current;
    if (!current) return;
    updateEditor(null);
    const value = current.value.trim();
    const index = current.index;
    if (index === null) {
      if (value) {
        onChange([
          ...annotations,
          { kind: "text", color: current.color, size: current.size, at: current.at, text: value },
        ]);
      }
      return;
    }
    if (value) {
      onChange(
        annotations.map((annotation, position) =>
          position === index ? { ...annotation, text: value } : annotation,
        ),
      );
    } else {
      onChange(annotations.filter((_, position) => position !== index));
    }
  }

  function startEditor(
    index: number | null,
    at: Point,
    textColor: string,
    size: number,
    value: string,
  ) {
    updateEditor({ index, at, color: textColor, size, value });
  }

  function onContextMenu(event: ReactMouseEvent<HTMLCanvasElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!image || display.width === 0) return;
    if (editorRef.current) {
      commitEditor();
      return;
    }
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const point = pointFromEvent(event, event.currentTarget.getBoundingClientRect());
    selection.selectAt(ctx, point, display.width, display.height, event.clientX, event.clientY);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 || !image || display.width === 0) return;
    if (editorRef.current) {
      event.preventDefault();
      commitEditor();
      return;
    }
    const point = pointFromEvent(event, event.currentTarget.getBoundingClientRect());

    if (tool === "move") {
      const ctx = canvasRef.current?.getContext("2d");
      if (!ctx) return;
      const index = topmostAnnotationAt(ctx, annotations, point, display.width, display.height);
      if (index < 0) {
        selection.clear();
        return;
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      activePointer.current = event.pointerId;
      moveRef.current = { index, origin: point, original: annotations[index], moved: false };
      updateDraft(annotations[index]);
      return;
    }

    moveRef.current = null;
    selection.clear();
    if (tool === "text") {
      event.preventDefault();
      if (event.detail > 1) return;
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        const index = topmostTextAt(ctx, annotations, point, display.width, display.height);
        if (index >= 0) {
          const target = annotations[index];
          if (target.kind === "text") {
            startEditor(index, target.at, target.color, target.size, target.text);
            return;
          }
        }
      }
      startEditor(null, point, color, Math.max(16, strokeWidth * 3) / display.width, "");
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointer.current = event.pointerId;
    const width = strokeWidth / display.width;
    const next: Annotation =
      tool === "pen"
        ? { kind: "pen", color, width, points: [point] }
        : { kind: tool, color, width, start: point, end: point };
    updateDraft(next);
  }

  function onDoubleClick(event: ReactMouseEvent<HTMLCanvasElement>) {
    if (!image || display.width === 0) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const index = topmostTextAt(
      ctx,
      annotations,
      pointFromEvent(event, event.currentTarget.getBoundingClientRect()),
      display.width,
      display.height,
    );
    if (index < 0) return;
    const target = annotations[index];
    if (target.kind !== "text") return;
    startEditor(index, target.at, target.color, target.size, target.text);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const point = pointFromEvent(event, event.currentTarget.getBoundingClientRect());
    if (activePointer.current !== event.pointerId) {
      if (tool === "move" && image && display.width > 0) {
        const ctx = canvasRef.current?.getContext("2d");
        if (ctx) {
          const hit = topmostAnnotationAt(ctx, annotations, point, display.width, display.height) >= 0;
          setHovered((current) => (current === hit ? current : hit));
        }
      }
      return;
    }
    if (moveRef.current) {
      const dx = point.x - moveRef.current.origin.x;
      const dy = point.y - moveRef.current.origin.y;
      if (dx !== 0 || dy !== 0) moveRef.current.moved = true;
      updateDraft(translateAnnotation(moveRef.current.original, dx, dy));
      return;
    }
    const current = draftRef.current;
    if (!current || current.kind === "text") return;
    if (current.kind === "pen") {
      updateDraft({ ...current, points: [...current.points, point] });
    } else {
      updateDraft({ ...current, end: point });
    }
  }

  function finishPointer(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (activePointer.current !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    activePointer.current = null;
    const move = moveRef.current;
    moveRef.current = null;
    const current = draftRef.current;
    updateDraft(null);
    if (move) {
      if (move.moved && current) {
        onChange(annotations.map((annotation, index) => (index === move.index ? current : annotation)));
      }
      return;
    }
    if (!current || current.kind === "text") return;

    const meaningful =
      current.kind === "pen"
        ? current.points.length > 0
        : Math.hypot(
            (current.end.x - current.start.x) * display.width,
            (current.end.y - current.start.y) * display.height,
          ) > 2;
    if (meaningful) onChange([...annotations, current]);
  }

  function cancelPointer(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (activePointer.current !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    activePointer.current = null;
    moveRef.current = null;
    setHovered(false);
    updateDraft(null);
  }

  return (
    <div ref={stageRef} className="image-edit-stage">
      <div
        className="image-edit-canvas-wrap"
        style={{ width: display.width || undefined, height: display.height || undefined }}
      >
        <canvas
          ref={canvasRef}
          className="image-edit-canvas"
          role="img"
          aria-label={alt}
          style={{
            cursor:
              activePointer.current !== null
                ? "grabbing"
                : tool === "move"
                  ? hovered
                    ? "grab"
                    : "default"
                  : tool === "text"
                    ? "text"
                    : "crosshair",
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={cancelPointer}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
        />
        {editor && display.width > 0 && (
          <TextAnnotationEditor
            draft={editor}
            displayWidth={display.width}
            displayHeight={display.height}
            onChange={(value) => updateEditor({ ...editor, value })}
            onCommit={commitEditor}
            onCancel={() => updateEditor(null)}
          />
        )}
      </div>
      {selection.menu && selection.selectedIndex !== null && (
        <AnnotationContextMenu
          x={selection.menu.x}
          y={selection.menu.y}
          onDelete={selection.deleteSelected}
          onClose={selection.closeMenu}
        />
      )}
    </div>
  );
}

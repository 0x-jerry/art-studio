import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export interface CanvasViewState {
  zoom: number;
  pan: { x: number; y: number };
}

export interface CanvasViewportRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const MIN_CANVAS_ZOOM = 1;
export const MAX_CANVAS_ZOOM = 8;
export const CANVAS_ZOOM_STEP = 1.25;
const MAX_CANVAS_BACKING_DIMENSION = 4096;

interface PanGesture {
  pointerId: number;
  startX: number;
  startY: number;
  panX: number;
  panY: number;
}

function clampZoom(value: number): number {
  return Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, value));
}

export function canvasRenderScale(
  display: { width: number; height: number },
  zoom: number,
  dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
): number {
  const desired = Math.max(1, dpr * Math.max(1, zoom));
  const cap = Math.max(1, MAX_CANVAS_BACKING_DIMENSION / Math.max(1, display.width, display.height));
  return Math.max(1, Math.min(desired, cap));
}

export function zoomViewAt(
  current: CanvasViewState,
  nextZoom: number,
  rect: CanvasViewportRect | null,
  clientX: number | null,
  clientY: number | null,
): CanvasViewState {
  const zoom = clampZoom(nextZoom);
  if (zoom === current.zoom) return current;
  if (zoom === MIN_CANVAS_ZOOM || !rect) {
    return zoom === MIN_CANVAS_ZOOM
      ? { zoom: MIN_CANVAS_ZOOM, pan: { x: 0, y: 0 } }
      : { ...current, zoom };
  }
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const offsetX = (clientX ?? centerX) - centerX;
  const offsetY = (clientY ?? centerY) - centerY;
  const scale = zoom / current.zoom;
  return {
    zoom,
    pan: {
      x: offsetX - (offsetX - current.pan.x) * scale,
      y: offsetY - (offsetY - current.pan.y) * scale,
    },
  };
}

export function useCanvasView(stageRef: RefObject<HTMLDivElement | null>, resetKey: string) {
  const [view, setView] = useState<CanvasViewState>({ zoom: 1, pan: { x: 0, y: 0 } });
  const [panning, setPanning] = useState(false);
  const panGesture = useRef<PanGesture | null>(null);

  useEffect(() => {
    setView({ zoom: 1, pan: { x: 0, y: 0 } });
    panGesture.current = null;
    setPanning(false);
  }, [resetKey]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * 0.0015);
      setView((current) =>
        zoomViewAt(current, current.zoom * factor, rect, event.clientX, event.clientY),
      );
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [stageRef]);

  const zoomBy = useCallback(
    (factor: number) => {
      const stage = stageRef.current;
      const rect = stage?.getBoundingClientRect() ?? null;
      setView((current) => zoomViewAt(current, current.zoom * factor, rect, null, null));
    },
    [stageRef],
  );

  const resetView = useCallback(() => {
    setView({ zoom: 1, pan: { x: 0, y: 0 } });
  }, []);

  const beginPan = useCallback(
    (pointerId: number, clientX: number, clientY: number, panX: number, panY: number) => {
      panGesture.current = { pointerId, startX: clientX, startY: clientY, panX, panY };
      setPanning(true);
    },
    [],
  );

  const movePan = useCallback((pointerId: number, clientX: number, clientY: number): boolean => {
    const pan = panGesture.current;
    if (!pan || pan.pointerId !== pointerId) return false;
    setView((current) => ({
      ...current,
      pan: {
        x: pan.panX + (clientX - pan.startX),
        y: pan.panY + (clientY - pan.startY),
      },
    }));
    return true;
  }, []);

  const endPan = useCallback((pointerId: number): boolean => {
    if (panGesture.current?.pointerId !== pointerId) return false;
    panGesture.current = null;
    setPanning(false);
    return true;
  }, []);

  return { view, setView, zoomBy, resetView, panning, beginPan, movePan, endPan };
}

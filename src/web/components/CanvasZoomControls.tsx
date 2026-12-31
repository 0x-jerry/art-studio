import { MAX_CANVAS_ZOOM, MIN_CANVAS_ZOOM } from "./useCanvasView";

export interface CanvasZoomControlsProps {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}

export function CanvasZoomControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onReset,
}: CanvasZoomControlsProps) {
  return (
    <div className="canvas-zoom-controls" role="group" aria-label="Canvas zoom">
      <button
        type="button"
        aria-label="Zoom out"
        title="Zoom out"
        disabled={zoom <= MIN_CANVAS_ZOOM}
        onClick={onZoomOut}
      >
        −
      </button>
      <button type="button" title="Reset zoom" onClick={onReset}>
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        aria-label="Zoom in"
        title="Zoom in"
        disabled={zoom >= MAX_CANVAS_ZOOM}
        onClick={onZoomIn}
      >
        +
      </button>
    </div>
  );
}

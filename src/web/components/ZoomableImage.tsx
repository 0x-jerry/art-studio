import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

export interface ZoomableImageProps {
  src: string;
  alt: string;
}

interface ZoomView {
  scale: number;
  x: number;
  y: number;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 8;
const ZOOM_STEP = 0.25;
const ZOOM_PRESETS = [0.5, 1, 2, 3, 4];
const IDENTITY: ZoomView = { scale: 1, x: 0, y: 0 };

export function ZoomableImage({ src, alt }: ZoomableImageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<ZoomView>(IDENTITY);
  const [view, setView] = useState<ZoomView>(IDENTITY);
  const [dragging, setDragging] = useState(false);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [frame, setFrame] = useState<{ width: number; height: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  function clamp(next: ZoomView): ZoomView {
    if (next.scale <= 1) return { ...next, x: 0, y: 0 };
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return next;
    const maxX = (rect.width * (next.scale - 1)) / 2;
    const maxY = (rect.height * (next.scale - 1)) / 2;
    return {
      scale: next.scale,
      x: Math.max(-maxX, Math.min(maxX, next.x)),
      y: Math.max(-maxY, Math.min(maxY, next.y)),
    };
  }

  function apply(next: ZoomView) {
    const clamped = clamp(next);
    viewRef.current = clamped;
    setView(clamped);
  }

  function zoomTo(target: number, clientX?: number, clientY?: number) {
    const current = viewRef.current;
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, target));
    if (scale === current.scale) return;
    if (scale <= 1) {
      apply({ scale, x: 0, y: 0 });
      return;
    }
    const rect = containerRef.current?.getBoundingClientRect();
    const centerX = rect ? rect.left + rect.width / 2 : 0;
    const centerY = rect ? rect.top + rect.height / 2 : 0;
    const pointX = (clientX ?? centerX) - centerX;
    const pointY = (clientY ?? centerY) - centerY;
    const ratio = scale / current.scale;
    apply({
      scale,
      x: pointX - (pointX - current.x) * ratio,
      y: pointY - (pointY - current.y) * ratio,
    });
  }

  function zoomAt(factor: number, clientX?: number, clientY?: number) {
    zoomTo(viewRef.current.scale * factor, clientX, clientY);
  }

  function zoomBy(delta: number) {
    zoomTo(viewRef.current.scale + delta);
  }

  useEffect(() => {
    setNatural(null);
    setMenuOpen(false);
    apply(IDENTITY);
  }, [src]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        (target.closest(".zoom-menu") || target.closest(".zoom-level-trigger"))
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setFrame({ width: el.clientWidth, height: el.clientHeight });
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const isControl = (target: EventTarget | null) =>
      target instanceof Element && target.closest(".zoom-controls") !== null;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
    };

    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let originX = 0;
    let originY = 0;

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || isControl(event.target) || viewRef.current.scale <= 1) return;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      originX = viewRef.current.x;
      originY = viewRef.current.y;
      el.setPointerCapture(event.pointerId);
      setDragging(true);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (pointerId !== event.pointerId) return;
      apply({
        ...viewRef.current,
        x: originX + event.clientX - startX,
        y: originY + event.clientY - startY,
      });
    };

    const endDrag = (event: PointerEvent) => {
      if (pointerId !== event.pointerId) return;
      if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
      pointerId = null;
      setDragging(false);
    };

    const onDoubleClick = (event: MouseEvent) => {
      if (isControl(event.target)) return;
      if (viewRef.current.scale > 1) {
        apply(IDENTITY);
      } else {
        zoomAt(2, event.clientX, event.clientY);
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", endDrag);
    el.addEventListener("pointercancel", endDrag);
    el.addEventListener("dblclick", onDoubleClick);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", endDrag);
      el.removeEventListener("pointercancel", endDrag);
      el.removeEventListener("dblclick", onDoubleClick);
    };
  }, []);

  const percent = Math.round(view.scale * 100);
  const fit =
    natural && frame && frame.width > 0 && frame.height > 0
      ? Math.min(frame.width / natural.width, frame.height / natural.height, 1)
      : 0;
  const baseWidth = natural ? natural.width * fit : 0;
  const baseHeight = natural ? natural.height * fit : 0;

  return (
    <div
      ref={containerRef}
      className={`lightbox-image-frame${dragging ? " dragging" : ""}`}
      style={view.scale > 1 ? { touchAction: "none" } : undefined}
    >
      <img
        id="lightbox-image"
        src={src}
        alt={alt}
        draggable="false"
        onDragStart={(event) => event.preventDefault()}
        onLoad={(event) => {
          const image = event.currentTarget;
          if (image.naturalWidth > 0 && image.naturalHeight > 0) {
            setNatural({ width: image.naturalWidth, height: image.naturalHeight });
          }
        }}
        style={{
          ...(baseWidth > 0 && baseHeight > 0
            ? {
                width: `${baseWidth * view.scale}px`,
                height: `${baseHeight * view.scale}px`,
                maxWidth: "none",
                maxHeight: "none",
              }
            : {}),
          transform: `translate(${view.x}px, ${view.y}px)`,
        }}
      />
      <div className="zoom-controls">
        <button type="button" aria-label="Zoom out 25%" onClick={() => zoomBy(-ZOOM_STEP)}>
          −
        </button>
        <button
          type="button"
          className="zoom-reset zoom-level-trigger"
          aria-label="Zoom level"
          aria-haspopup="listbox"
          aria-expanded={menuOpen}
          title="Choose zoom level"
          onClick={() => setMenuOpen((open) => !open)}
          onDoubleClick={(event) => {
            event.stopPropagation();
            setMenuOpen(false);
            apply(IDENTITY);
          }}
        >
          {percent}%
        </button>
        <button type="button" aria-label="Zoom in 25%" onClick={() => zoomBy(ZOOM_STEP)}>
          +
        </button>
        {menuOpen && (
          <div className="zoom-menu" role="listbox" aria-label="Zoom presets">
            {ZOOM_PRESETS.map((preset) => {
              const selected = Math.abs(view.scale - preset) < 0.001;
              return (
                <button
                  key={preset}
                  type="button"
                  className={`zoom-menu-option${selected ? " is-selected" : ""}`}
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    zoomTo(preset);
                    setMenuOpen(false);
                  }}
                >
                  <span>{preset}x</span>
                  {selected && <Icon name="check" size={14} />}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <span className="zoom-hint" aria-hidden="true">
        Scroll to zoom · drag to pan
      </span>
    </div>
  );
}

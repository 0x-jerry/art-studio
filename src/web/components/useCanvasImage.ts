import { useEffect, useRef, useState, type RefObject } from "react";

export function useCanvasImage(
  src: string,
  stageRef: RefObject<HTMLDivElement | null>,
  onImageLoad: (image: HTMLImageElement | null) => void,
) {
  const onImageLoadRef = useRef(onImageLoad);
  onImageLoadRef.current = onImageLoad;
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [display, setDisplay] = useState({ width: 0, height: 0 });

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
  }, [image, stageRef]);

  return { image, display };
}

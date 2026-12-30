import type { Placement, Strategy } from "@floating-ui/dom";
import { autoUpdate, computePosition, flip, offset, shift, size } from "@floating-ui/dom";
import { useEffect, useRef, useState } from "react";

const VIEWPORT_PADDING = 12;

export function useFloatingPopup<R extends Element, F extends HTMLElement>(
  open: boolean,
  referenceRef: { current: R | null },
  floatingRef: { current: F | null },
  placement: Placement = "bottom-start",
  gap = 8,
  maxWidth = 360,
  strategy: Strategy = "absolute",
) {
  useEffect(() => {
    const reference = referenceRef.current;
    const floating = floatingRef.current;
    if (!floating) return;
    if (!open || !reference) {
      floating.dataset.ready = "false";
      return;
    }
    let cancelled = false;
    floating.dataset.ready = "false";
    const update = () => {
      computePosition(reference, floating, {
        strategy,
        placement,
        middleware: [
          offset(gap),
          flip({ padding: VIEWPORT_PADDING }),
          shift({ padding: VIEWPORT_PADDING }),
          size({
            padding: VIEWPORT_PADDING,
            apply({ availableWidth, availableHeight, elements }) {
              elements.floating.style.maxWidth = `${Math.max(0, Math.min(maxWidth, availableWidth))}px`;
              elements.floating.style.maxHeight = `${Math.max(0, availableHeight)}px`;
            },
          }),
        ],
      }).then(({ x, y, placement: resolved }) => {
        if (cancelled) return;
        floating.style.left = `${x}px`;
        floating.style.top = `${y}px`;
        floating.dataset.placement = resolved;
        floating.dataset.ready = "true";
      });
    };
    const cleanup = autoUpdate(reference, floating, update);
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [open, placement, gap, maxWidth, strategy]);
}

export function useFloatingDetails(
  placement: Placement = "bottom-end",
  gap = 10,
  maxWidth = 360,
) {
  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;
    const sync = () => setOpen(details.open);
    details.addEventListener("toggle", sync);
    sync();
    return () => details.removeEventListener("toggle", sync);
  }, []);

  useFloatingPopup(open, triggerRef, floatingRef, placement, gap, maxWidth, "absolute");
  return { detailsRef, triggerRef, floatingRef };
}

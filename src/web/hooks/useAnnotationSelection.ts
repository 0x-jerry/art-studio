import { useEffect, useState } from "react";
import { topmostAnnotationAt, type Annotation, type Point } from "../annotation";

export interface ContextMenuPosition {
  x: number;
  y: number;
}

export function useAnnotationSelection(
  annotations: readonly Annotation[],
  onChange: (annotations: Annotation[]) => void,
  editing: boolean,
) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [menu, setMenu] = useState<ContextMenuPosition | null>(null);

  function clear() {
    setSelectedIndex(null);
    setMenu(null);
  }

  function deleteSelected() {
    if (selectedIndex === null) return;
    onChange(annotations.filter((_, index) => index !== selectedIndex));
    clear();
  }

  function selectAt(
    ctx: CanvasRenderingContext2D,
    point: Point,
    width: number,
    height: number,
    clientX: number,
    clientY: number,
  ) {
    const index = topmostAnnotationAt(ctx, annotations, point, width, height);
    if (index < 0) {
      clear();
      return false;
    }
    setSelectedIndex(index);
    setMenu({ x: clientX, y: clientY });
    return true;
  }

  useEffect(() => {
    if (selectedIndex === null || editing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (event.target instanceof HTMLInputElement) return;
      event.preventDefault();
      deleteSelected();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selectedIndex, editing, annotations]);

  return {
    selectedIndex,
    menu,
    selectAt,
    deleteSelected,
    clear,
    closeMenu: () => setMenu(null),
  };
}

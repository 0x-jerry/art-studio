import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

export interface AnnotationContextMenuProps {
  x: number;
  y: number;
  onDelete: () => void;
  onClose: () => void;
}

const MENU_WIDTH = 180;
const MENU_HEIGHT = 44;

export function AnnotationContextMenu({ x, y, onDelete, onClose }: AnnotationContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const deleteRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    deleteRef.current?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onCloseRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const left = Math.max(8, Math.min(x, window.innerWidth - MENU_WIDTH - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - MENU_HEIGHT - 8));

  return createPortal(
    <div
      ref={menuRef}
      className="annotation-context-menu"
      role="menu"
      aria-label="Annotation actions"
      style={{ left: `${left}px`, top: `${top}px` }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <button
        ref={deleteRef}
        className="annotation-context-menu-item"
        type="button"
        role="menuitem"
        onClick={onDelete}
      >
        <Icon name="trash" size={15} />
        <span>Delete annotation</span>
      </button>
    </div>,
    document.body,
  );
}

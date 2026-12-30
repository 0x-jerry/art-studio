import { type KeyboardEvent } from "react";
import type { Point } from "../annotation";

export interface TextEditorDraft {
  index: number | null;
  at: Point;
  color: string;
  size: number;
  value: string;
}

export interface TextAnnotationEditorProps {
  draft: TextEditorDraft;
  displayWidth: number;
  displayHeight: number;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}

export function TextAnnotationEditor({
  draft,
  displayWidth,
  displayHeight,
  onChange,
  onCommit,
  onCancel,
}: TextAnnotationEditorProps) {
  const left = Math.max(0, Math.min(draft.at.x * displayWidth, displayWidth - 120));
  const top = Math.max(0, Math.min(draft.at.y * displayHeight, displayHeight - 40));

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      onCommit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  }

  return (
    <input
      className="image-edit-text-editor"
      type="text"
      autoFocus
      value={draft.value}
      maxLength={200}
      aria-label="Annotation text"
      placeholder="Type text"
      style={{
        left: `${left}px`,
        top: `${top}px`,
        color: draft.color,
        fontSize: `${Math.max(14, draft.size * displayWidth)}px`,
      }}
      onKeyDown={onKeyDown}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onCommit}
    />
  );
}

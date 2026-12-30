import { Icon } from "./Icon";

export interface SelectionDockProps {
  count: number;
  deleting: boolean;
  onClear: () => void;
  onDelete: () => void;
}

export function SelectionDock({ count, deleting, onClear, onDelete }: SelectionDockProps) {
  return (
    <div className="selection-dock" role="region" aria-label="Selection actions">
      <span className="selection-dock-count" aria-live="polite">
        <strong>{count}</strong> {count === 1 ? "generation" : "generations"} selected
      </span>
      <span className="selection-dock-divider" aria-hidden="true"></span>
      <button className="button button-small button-quiet" type="button" onClick={onClear}>
        Clear
      </button>
      <button
        className="button button-small button-danger"
        type="button"
        disabled={deleting}
        onClick={onDelete}
      >
        <Icon name="trash" size={15} />
        {deleting ? "Deleting..." : "Delete"}
      </button>
    </div>
  );
}

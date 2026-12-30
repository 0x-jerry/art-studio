import { formatNumber, statusLabel } from "../generation";
import type { Generation } from "../types";

export interface ProgressProps {
  generation: Generation;
}

export function Progress({ generation }: ProgressProps) {
  const queued = generation.status === "queued";
  const stepText =
    generation.progress.max > 0
      ? `${formatNumber(generation.progress.value)} / ${formatNumber(generation.progress.max)}`
      : "";
  const label = queued ? statusLabel(generation.status) : [generation.progress.node, stepText].filter(Boolean).join(" · ");
  const indeterminate = generation.progress.max <= 0;
  const width = indeterminate ? "35%" : `${Math.min(100, generation.progress.percent)}%`;

  return (
    <div className="progress">
      <div className="progress-meta">
        <span>{label || statusLabel(generation.status)}</span>
        {!queued && <span>{Math.round(generation.progress.percent)}%</span>}
      </div>
      <div className="progress-track">
        <div className={`progress-fill${indeterminate ? " indeterminate" : ""}`} style={{ width }}></div>
      </div>
    </div>
  );
}

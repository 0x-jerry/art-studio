import { formatTime, generationDuration, isActive, isVideoFile, statusLabel } from "../generation";
import type { Generation } from "../types";
import { Icon } from "./Icon";
import { Progress } from "./Progress";

export interface HistoryCardProps {
  generation: Generation;
  workflowName: string;
  selected: boolean;
  onSelectChange: (generationId: string, selected: boolean) => void;
  onOpenImage: (generationId: string, filename: string) => void;
  onShowError: (generationId: string) => void;
}

export function HistoryCard({
  generation,
  workflowName,
  selected,
  onSelectChange,
  onOpenImage,
  onShowError,
}: HistoryCardProps) {
  const params = generation.params;
  const images = generation.images;
  const cover = images[0];
  const openable = images.length > 0;
  const duration = generationDuration(generation);
  const isVideo = cover ? isVideoFile(cover.filename) : false;

  function open() {
    if (cover) onOpenImage(generation.id, cover.filename);
  }

  return (
    <article
      className={`card${selected ? " card-selected" : ""}${openable ? " card-openable" : ""}`}
      onClick={openable ? open : undefined}
    >
      <div className="card-media-wrap">
        {cover ? (
          <button
            className="card-media"
            type="button"
            aria-label={`Open preview of ${workflowName} generation`}
            onClick={(event) => {
              event.stopPropagation();
              open();
            }}
          >
            {isVideo ? (
              <video
                className="card-image"
                src={cover.url}
                muted
                loop
          playsInline
                preload="metadata"
                aria-label={`Video preview for ${workflowName} generation`}
              />
            ) : (
              <img
                className="card-image"
                src={cover.url}
                alt={`${workflowName} generation: ${generation.prompt.slice(0, 120)}`}
                loading="lazy"
              />
            )}
            <span className="card-media-shade" aria-hidden="true"></span>
            {images.length > 1 && (
              <span className="media-pill media-pill-count">
                <Icon name="layers" size={13} />
                {images.length}
              </span>
            )}
            {isVideo && (
              <span className="media-pill media-pill-kind">
                <Icon name="play" size={11} />
                Video
              </span>
            )}
            <span className="media-open-hint" aria-hidden="true">
              Open
              <Icon name="arrowRight" size={14} />
            </span>
          </button>
        ) : (
          <div className="card-placeholder" data-status={generation.status}>
            <span className="card-placeholder-icon">
              <Icon name={isActive(generation) ? "layers" : "image"} size={22} />
            </span>
            <span>{isActive(generation) ? statusLabel(generation.status) : "No preview"}</span>
          </div>
        )}
        <label
          className="card-check"
          title={selected ? "Deselect generation" : "Select generation"}
          onClick={(event) => event.stopPropagation()}
        >
          <input
            className="card-check-input"
            type="checkbox"
            checked={selected}
            aria-label={`Select ${workflowName} generation`}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) =>
              onSelectChange(generation.id, (event.target as HTMLInputElement).checked)
            }
          />
          <span className="card-check-box" aria-hidden="true">
            <Icon name="check" size={13} strokeWidth={2.4} />
          </span>
        </label>
      </div>

      <div className="card-body">
        <div className="card-topline">
          <span className="workflow-badge" data-workflow={generation.workflow}>
            {workflowName}
          </span>
          {isActive(generation) && (
            <span className={`status-pill status-${generation.status}`}>
              {statusLabel(generation.status)}
            </span>
          )}
          {generation.status === "failed" && (
            <span className="status-pill status-failed">{statusLabel(generation.status)}</span>
          )}
        </div>

        <p className="card-prompt" title={generation.prompt}>
          {generation.prompt}
        </p>

        <div className="card-meta">
          <span className="meta-chip">
            {params.width} × {params.height}
          </span>
          <span className="meta-text">{params.steps} steps</span>
          {params.length !== undefined && <span className="meta-text">{params.length} frames</span>}
          {params.batch_size > 1 && <span className="meta-text">batch {params.batch_size}</span>}
        </div>

        {isActive(generation) && <Progress generation={generation} />}

        {generation.status === "failed" && (
          <button
            className="card-error"
            type="button"
            aria-label="View error details"
            onClick={(event) => {
              event.stopPropagation();
              onShowError(generation.id);
            }}
          >
            <span className="card-error-label">Generation failed</span>
            <span className="card-error-text">
              {generation.error ?? "No error details were recorded."}
            </span>
            <span className="card-error-more">
              View error details
              <Icon name="arrowRight" size={13} />
            </span>
          </button>
        )}

        <div className="card-footer">
          <span title={new Date(generation.created_at).toLocaleString()}>
            {formatTime(generation.created_at)}
            {duration ? ` · ${duration}` : ""}
          </span>
          <span className="card-id">
            {generation.prompt_id ? `#${generation.prompt_id.slice(0, 8)}` : ""}
          </span>
        </div>
      </div>
    </article>
  );
}

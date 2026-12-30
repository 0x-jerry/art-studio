import { isActive, isVideoFile, statusLabel } from "../generation";
import type { Generation } from "../types";
import { Icon } from "./Icon";
import { Progress } from "./Progress";

export interface ChatGenerationCardProps {
  generation: Generation | "missing" | undefined;
  workflowName: string;
  onOpenImage: (generationId: string, filename: string) => void;
}

export function ChatGenerationCard({ generation, workflowName, onOpenImage }: ChatGenerationCardProps) {
  if (generation === "missing") {
    return (
      <article className="chat-generation-card chat-generation-missing">
        <Icon name="image" size={18} />
        <span>Generation no longer available</span>
      </article>
    );
  }

  if (!generation) {
    return (
      <article className="chat-generation-card chat-generation-loading">
        <span className="chat-generation-spinner" aria-hidden="true"></span>
        <span>Loading generation...</span>
      </article>
    );
  }

  const params = generation.params;
  const images = generation.images.filter((image) => !isVideoFile(image.filename));
  const cover = images[0];

  return (
    <article className="chat-generation-card">
      {cover ? (
        <div className="chat-generation-media-wrap">
          <button
            className="chat-generation-media"
            type="button"
            aria-label={`Open generated image ${cover.filename}`}
            onClick={() => onOpenImage(generation.id, cover.filename)}
          >
            <img
              className="chat-generation-image"
              src={cover.url}
              alt={`${workflowName} generation`}
              loading="lazy"
            />
            <span className="chat-generation-shade" aria-hidden="true"></span>
            {images.length > 1 && (
              <span className="media-pill media-pill-count">
                <Icon name="layers" size={13} />
                {images.length}
              </span>
            )}
            <span className="media-open-hint" aria-hidden="true">
              Open
              <Icon name="arrowRight" size={14} />
            </span>
          </button>
        </div>
      ) : (
        <div className="chat-generation-placeholder" data-status={generation.status}>
          <span className="chat-generation-placeholder-icon">
            <Icon name={isActive(generation) ? "layers" : "image"} size={20} />
          </span>
          <span>{isActive(generation) ? statusLabel(generation.status) : "No preview"}</span>
        </div>
      )}

      <div className="chat-generation-body">
        <div className="chat-generation-info">
          <div className="chat-generation-head">
            <span className="workflow-badge" data-workflow={generation.workflow}>
              {workflowName}
            </span>
            <span className={`status-pill status-${generation.status}`}>
              {statusLabel(generation.status)}
            </span>
          </div>
          <p className="chat-generation-prompt" title={generation.prompt}>
            {generation.prompt}
          </p>
        </div>

        {isActive(generation) && <Progress generation={generation} />}

        {generation.status === "failed" && (
          <p className="chat-generation-error" role="status">
            {generation.error ?? "Generation failed"}
          </p>
        )}

        <div className="chat-generation-meta">
          <span className="meta-chip">
            {params.width} × {params.height}
          </span>
          <span className="meta-text">seed {generation.seed}</span>
          {params.batch_size > 1 && <span className="meta-text">batch {params.batch_size}</span>}
        </div>
      </div>
    </article>
  );
}

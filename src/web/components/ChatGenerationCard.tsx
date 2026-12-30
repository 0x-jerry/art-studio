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

  return (
    <article className="chat-generation-card">
      <div className="chat-generation-head">
        <span className="workflow-badge" data-workflow={generation.workflow}>
          {workflowName}
        </span>
        <span className={`status-pill status-${generation.status}`}>{statusLabel(generation.status)}</span>
      </div>
      <p className="chat-generation-prompt" title={generation.prompt}>
        {generation.prompt}
      </p>
      <div className="chat-generation-meta">
        <span className="meta-chip">
          {params.width} × {params.height}
        </span>
        <span className="meta-text">seed {generation.seed}</span>
        {params.batch_size > 1 && <span className="meta-text">batch {params.batch_size}</span>}
      </div>

      {isActive(generation) && <Progress generation={generation} />}

      {generation.status === "failed" && (
        <p className="chat-generation-error" role="status">
          {generation.error ?? "Generation failed"}
        </p>
      )}

      {images.length > 0 && (
        <div className={`chat-generation-images${images.length === 1 ? " is-single" : ""}`}>
          {images.map((image) => (
            <button
              key={image.filename}
              className="chat-generation-image"
              type="button"
              aria-label={`Open generated image ${image.filename}`}
              onClick={() => onOpenImage(generation.id, image.filename)}
            >
              <img src={image.url} alt={`${workflowName} generation`} loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

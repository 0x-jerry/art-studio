import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { fetchOutputImageFile, uploadImageForChat } from "../chat/handoff";
import { formatTime, generationDuration, isVideoFile, statusLabel } from "../generation";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import type { Generation } from "../types";
import { Icon } from "./Icon";
import { ImageEditDialog } from "./ImageEditDialog";
import { PromptBlock } from "./PromptBlock";
import { ZoomableImage } from "./ZoomableImage";

export interface LightboxItem {
  url: string;
  filename: string;
  generation: Generation;
  workflowName: string;
  tags: string[];
  seed: number;
  supportsMask?: boolean;
}

export interface LightboxProps {
  items: LightboxItem[];
  index: number;
  onClose: () => void;
  onIndexChange: (index: number) => void;
  onGenerated?: (generationId: string) => void;
  showSendToChat?: boolean;
}

function originalImageUrl(url: string): string {
  return `${url}${url.includes("?") ? "&" : "?"}original=1`;
}

export function Lightbox({
  items,
  index,
  onClose,
  onIndexChange,
  onGenerated,
  showSendToChat = false,
}: LightboxProps) {
  const navigate = useNavigate();
  const open = index >= 0 && index < items.length;
  const item = open ? items[index] : null;
  const generation = item?.generation ?? null;
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [sendingToChat, setSendingToChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const { copied: seedCopied, failed: seedFailed, copy: copySeed } = useCopyToClipboard();
  const {
    copied: filenameCopied,
    failed: filenameFailed,
    copy: copyFilename,
    reset: resetFilenameCopy,
  } = useCopyToClipboard();

  useEffect(() => {
    document.body.classList.toggle("lightbox-open", open);
    return () => document.body.classList.remove("lightbox-open");
  }, [open]);

  useEffect(() => {
    setEditing(false);
    setSendingToChat(false);
    setChatError(null);
  }, [item?.url, open]);

  useEffect(() => {
    resetFilenameCopy();
  }, [item?.filename]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    return () => previous?.focus?.({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open || editing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key === "Tab") {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusable = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), summary, video[controls], [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((element) => element.getClientRects().length > 0);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !dialog.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (items.length <= 1 || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "VIDEO") return;
      if (target?.isContentEditable) return;
      event.preventDefault();
      const step = event.key === "ArrowLeft" ? -1 : 1;
      onIndexChange((index + step + items.length) % items.length);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, editing, index, items.length, onClose, onIndexChange]);

  async function sendToChat() {
    if (!item || sendingToChat || isVideoFile(item.filename)) return;
    setSendingToChat(true);
    setChatError(null);
    try {
      const file = await fetchOutputImageFile(item.url, item.filename);
      const attachments = await uploadImageForChat(file);
      navigate("/chat", { state: { chatAttachments: attachments } });
      onClose();
    } catch (caught) {
      setChatError(caught instanceof Error ? caught.message : "Failed to send image to chat");
      setSendingToChat(false);
    }
  }

  const params = generation?.params;
  const duration = generation ? generationDuration(generation) : "";
  const previousIndex = items.length > 0 ? (index - 1 + items.length) % items.length : 0;
  const nextIndex = items.length > 0 ? (index + 1) % items.length : 0;

  return (
    <div
      id="lightbox"
      className="lightbox"
      hidden={!open}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && item && generation && params && (
        <div
          ref={dialogRef}
          className="lightbox-dialog"
          role="dialog"
          aria-modal="true"
          aria-label={`${item.workflowName} preview`}
        >
          <header className="lightbox-header">
            <div className="lightbox-heading">
              <span className="workflow-badge" data-workflow={generation.workflow}>
                {item.workflowName}
              </span>
              <span className="lightbox-position">
                {index + 1} / {items.length}
              </span>
            </div>
            <div className="lightbox-actions">
              {!isVideoFile(item.filename) && (
                <button
                  className="button button-small button-lightbox-ghost"
                  type="button"
                  title="Edit image"
                  onClick={() => setEditing(true)}
                >
                  <Icon name="edit" size={16} />
                  <span>Edit</span>
                </button>
              )}
              {showSendToChat && !isVideoFile(item.filename) && (
                <button
                  className="button button-small button-lightbox-ghost"
                  type="button"
                  title="Send image to chat"
                  disabled={sendingToChat}
                  onClick={() => void sendToChat()}
                >
                  <Icon name="chat" size={16} />
                  <span>{sendingToChat ? "Sending..." : "Send to chat"}</span>
                </button>
              )}
              <a
                className="button button-small button-lightbox-ghost"
                href={originalImageUrl(item.url)}
                download={item.filename}
                title={`Download ${item.filename}`}
              >
                <Icon name="download" size={16} />
                <span>Download</span>
              </a>
              <button
                ref={closeRef}
                className="icon-button lightbox-close"
                type="button"
                aria-label="Close preview"
                title="Close preview (Esc)"
                onClick={onClose}
              >
                <Icon name="close" />
              </button>
            </div>
          </header>

          <div className="lightbox-body">
            <div className="lightbox-stage">
              {isVideoFile(item.filename) ? (
                <div className="lightbox-image-frame lightbox-video-frame">
                  <video
                    id="lightbox-video"
                    src={item.url}
                    controls
                autoPlay
                    loop
                playsInline
                    aria-label={`Video preview for ${item.workflowName}`}
                  />
                </div>
              ) : (
                <ZoomableImage
                  src={originalImageUrl(item.url)}
                  alt={`Generated image ${item.filename}`}
                />
              )}

              {items.length > 1 && (
                <>
                  <button
                    className="lightbox-step lightbox-step-prev"
                    type="button"
                    aria-label="Previous item"
                    title="Previous (←)"
                    onClick={() => onIndexChange(previousIndex)}
                  >
                    <Icon name="arrowLeft" size={22} />
                  </button>
                  <button
                    className="lightbox-step lightbox-step-next"
                    type="button"
                    aria-label="Next item"
                    title="Next (→)"
                    onClick={() => onIndexChange(nextIndex)}
                  >
                    <Icon name="arrowRight" size={22} />
                  </button>
                </>
              )}

              <div className="lightbox-strip">
                {items.length > 1 ? (
                  <>
                    <div className="lightbox-thumbs" aria-label="Batch items">
                      {items.map((thumb, thumbIndex) => (
                        <button
                          key={thumb.filename}
                          className={`lightbox-thumb${thumbIndex === index ? " active" : ""}`}
                          type="button"
                          aria-label={`Show item ${thumbIndex + 1}`}
                          aria-current={thumbIndex === index ? "true" : undefined}
                          onClick={() => onIndexChange(thumbIndex)}
                        >
                          {isVideoFile(thumb.filename) ? (
                    <video src={thumb.url} muted playsInline preload="metadata" />
                          ) : (
                            <img src={thumb.url} alt="" />
                          )}
                        </button>
                      ))}
                    </div>
                    <span className="lightbox-counter">
                      {index + 1} / {items.length}
                    </span>
                  </>
                ) : (
                  <span className="lightbox-filename" title={item.filename}>
                    {item.filename}
                  </span>
                )}
                <span className="lightbox-shortcut">Esc to close</span>
              </div>
            </div>

            <aside className="lightbox-details" aria-label="Artwork details">
              <div className="details-heading">
                <p className="overline">Artwork details</p>
                <span className={`status-pill status-${generation.status}`}>
                  {statusLabel(generation.status)}
                </span>
              </div>

              {chatError && (
                <p className="details-error" role="alert">
                  {chatError}
                </p>
              )}

              {item.tags.length > 0 && (
                <div className="workflow-tags">
                  {item.tags.map((tag) => (
                    <span key={tag} className="workflow-tag">
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <PromptBlock key={`${item.filename}-prompt`} label="Prompt" text={generation.prompt} />

              {generation.negative_prompt && (
                <PromptBlock
                  key={`${item.filename}-negative`}
                  label="Negative prompt"
                  text={generation.negative_prompt}
                  negative
                />
              )}

              <div className="stat-grid">
                <div className="stat">
                  <span className="stat-label">Seed</span>
                  <span className="stat-value">
                    {item.seed}
                    <button
                      className="stat-copy"
                      type="button"
                      aria-label={
                        seedCopied ? "Seed copied" : seedFailed ? "Could not copy seed" : "Copy seed"
                      }
                      title={seedCopied ? "Seed copied" : seedFailed ? "Copy failed" : "Copy seed"}
                      onClick={() => copySeed(String(item.seed))}
                    >
                      <Icon name={seedCopied ? "check" : seedFailed ? "alert" : "copy"} size={13} />
                    </button>
                  </span>
                </div>
                <div className="stat">
                  <span className="stat-label">Size</span>
                  <span className="stat-value">
                    {params.width} × {params.height}
                  </span>
                </div>
                <div className="stat">
                  <span className="stat-label">Steps</span>
                  <span className="stat-value">{params.steps}</span>
                </div>
                {duration && (
                  <div className="stat">
                    <span className="stat-label">Duration</span>
                    <span className="stat-value">{duration}</span>
                  </div>
                )}
                <div className="stat">
                  <span className="stat-label">Workflow</span>
                  <span className="stat-value">{item.workflowName}</span>
                </div>
                {params.mask_image && (
                  <div className="stat">
                    <span className="stat-label">Edit</span>
                    <span className="stat-value">Masked edit</span>
                  </div>
                )}
                {params.cfg !== undefined && (
                  <div className="stat">
                    <span className="stat-label">CFG</span>
                    <span className="stat-value">{params.cfg}</span>
                  </div>
                )}
                {params.resolution !== undefined && (
                  <div className="stat">
                    <span className="stat-label">Resolution</span>
                    <span className="stat-value">{params.resolution}</span>
                  </div>
                )}
                {params.length !== undefined && (
                  <div className="stat">
                    <span className="stat-label">Frames</span>
                    <span className="stat-value">{params.length}</span>
                  </div>
                )}
                {params.fps !== undefined && (
                  <div className="stat">
                    <span className="stat-label">FPS</span>
                    <span className="stat-value">{params.fps}</span>
                  </div>
                )}
                {params.denoise !== undefined && (
                  <div className="stat">
                    <span className="stat-label">Denoise</span>
                    <span className="stat-value">{params.denoise}</span>
                  </div>
                )}
                {params.steppe_scale !== undefined && (
                  <div className="stat">
                    <span className="stat-label">Steppe</span>
                    <span className="stat-value">{params.steppe_scale}×</span>
                  </div>
                )}
                {params.batch_size > 1 && (
                  <div className="stat">
                    <span className="stat-label">Batch</span>
                    <span className="stat-value">{params.batch_size}</span>
                  </div>
                )}
                {params.filename_prefix && (
                  <div className="stat">
                    <span className="stat-label">Prefix</span>
                    <span className="stat-value">{params.filename_prefix}</span>
                  </div>
                )}
                {params.input_images && params.input_images.length > 0 && (
                  <div className="stat stat-wide">
                    <span className="stat-label">Input images</span>
                    <span className="stat-value">{params.input_images.join(", ")}</span>
                  </div>
                )}
                <div className="stat">
                  <span className="stat-label">Created</span>
                  <span className="stat-value" title={new Date(generation.created_at).toLocaleString()}>
                    {formatTime(generation.created_at)}
                  </span>
                </div>
                {generation.completed_at && (
                  <div className="stat">
                    <span className="stat-label">Completed</span>
                    <span className="stat-value" title={new Date(generation.completed_at).toLocaleString()}>
                      {formatTime(generation.completed_at)}
                    </span>
                  </div>
                )}
              </div>

              {generation.error && <p className="details-error">{generation.error}</p>}

              <div className="details-footnote">
                <button
                  className="details-filename"
                  type="button"
                  title={
                    filenameCopied
                      ? "Filename copied"
                      : filenameFailed
                        ? "Could not copy filename"
                        : `Copy filename without extension: ${item.filename}`
                  }
                  aria-label={
                    filenameCopied
                      ? "Filename copied"
                      : filenameFailed
                        ? "Could not copy filename"
                        : `Copy filename without extension: ${item.filename}`
                  }
                  onClick={() => copyFilename(item.filename.replace(/\.[^.]+$/, ""))}
                >
                  <span className="details-filename-text">{item.filename}</span>
                  <Icon
                    name={filenameCopied ? "check" : filenameFailed ? "alert" : "copy"}
                    size={12}
                  />
                </button>
                <span>ID {generation.id.slice(0, 8)}</span>
              </div>
            </aside>
          </div>
        </div>
      )}
      {editing && item && !isVideoFile(item.filename) && (
        <ImageEditDialog
          src={originalImageUrl(item.url)}
          filename={item.filename}
          workflowId={item.generation.workflow}
          maskSupported={item.supportsMask === true}
          showSendToChat={showSendToChat}
          onGenerated={onGenerated}
          onSentToChat={
            showSendToChat
              ? () => {
                  setEditing(false);
                  onClose();
                }
              : undefined
          }
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

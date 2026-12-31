import { useEffect, useRef, useState } from "react";
import { CHAT_ASPECT_RATIOS, type ChatAspectRatio } from "../chat/promptNotes";
import type { ChatAttachmentRef } from "../types";
import { Icon } from "./Icon";
import { SelectMenu, type SelectOption } from "./SelectMenu";

const RATIO_OPTIONS: SelectOption<ChatAspectRatio | "">[] = [
  { value: "", label: "Aspect ratio" },
  ...CHAT_ASPECT_RATIOS.map((ratio) => ({ value: ratio, label: ratio })),
];

export interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  attachments: ChatAttachmentRef[];
  maskAttachmentId: string | null;
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  onToggleMask: (id: string) => void;
  ratio: ChatAspectRatio | "";
  onRatioChange: (ratio: ChatAspectRatio | "") => void;
  workflow: string;
  workflows: { id: string; name: string; steppe_scales: number[] }[];
  onWorkflowChange: (workflow: string) => void;
  scale: number | "";
  onScaleChange: (scale: number | "") => void;
  uploading: boolean;
  starting: boolean;
  streaming: boolean;
  disabled: boolean;
  error: string | null;
}

export function ChatComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  attachments,
  maskAttachmentId,
  onAddFiles,
  onRemoveAttachment,
  onToggleMask,
  ratio,
  onRatioChange,
  workflow,
  workflows,
  onWorkflowChange,
  scale,
  onScaleChange,
  uploading,
  starting,
  streaming,
  disabled,
  error,
}: ChatComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const busy = streaming || starting;
  const canSend =
    !disabled && !uploading && !busy && (value.trim().length > 0 || attachments.length > 0);
  const selectedWorkflow = workflows.find((item) => item.id === workflow);
  const scaleOptions: SelectOption<string>[] = [
    { value: "", label: "Scale" },
    ...(selectedWorkflow?.steppe_scales ?? []).map((value) => ({
      value: String(value),
      label: `${value}×`,
    })),
  ];
  const scaleDisabled = disabled || busy || scaleOptions.length <= 1;

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [value]);

  function submit() {
    if (!canSend) return;
    onSubmit();
  }

  return (
    <form
      className={`chat-composer${dragging ? " is-dragging" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled && !uploading && !busy) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (disabled || uploading || busy) return;
        const files = Array.from(event.dataTransfer.files);
        if (files.length > 0) onAddFiles(files);
      }}
    >
      {attachments.length > 0 && (
        <div className="chat-composer-attachments" aria-label="Selected attachments">
          {attachments.map((attachment) => {
            const isMask = attachment.id === maskAttachmentId;
            const canBeMask = attachment.mime === "image/png";
            return (
              <div
                className={`chat-composer-attachment${isMask ? " is-mask" : ""}`}
                key={attachment.id}
              >
                <img src={attachment.url} alt={attachment.name} />
                <button
                  type="button"
                  className="chat-attachment-mask"
                  aria-pressed={isMask}
                  aria-label={isMask ? `Unmark ${attachment.name} as mask` : `Mark ${attachment.name} as mask`}
                  title={
                    canBeMask
                      ? "PNG mask: white edits, black keeps."
                      : "Only PNG images can be used as a mask"
                  }
                  disabled={busy || !canBeMask}
                  onClick={() => onToggleMask(attachment.id)}
                >
                  {isMask ? "Mask ✓" : "Mask"}
                </button>
                <button
                  type="button"
                  className="chat-attachment-remove"
                  aria-label={`Remove ${attachment.name}`}
                  title={`Remove ${attachment.name}`}
                  disabled={busy}
                  onClick={() => onRemoveAttachment(attachment.id)}
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <p className="chat-composer-error" role="alert">
          {error}
        </p>
      )}

      <div className="chat-composer-row">
        <input
          ref={inputRef}
          className="visually-hidden"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
          multiple
          disabled={disabled || uploading || busy || attachments.length >= 4}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length > 0) onAddFiles(files);
          }}
        />
        <button
          className="icon-button chat-attach-button"
          type="button"
          aria-label="Attach images"
          title="Attach images"
          disabled={disabled || uploading || busy || attachments.length >= 4}
          onClick={() => inputRef.current?.click()}
        >
          <Icon name="image" size={18} />
        </button>
        <textarea
          ref={textareaRef}
          className="chat-textarea"
          rows={1}
          value={value}
          maxLength={8000}
          disabled={disabled}
          placeholder={disabled ? "Chat is not configured" : "Ask for an image or describe an edit..."}
          aria-label="Message"
          onChange={(event) => onChange(event.target.value)}
          onPaste={(event) => {
            if (disabled || uploading || busy) return;
            const files = Array.from(event.clipboardData.files);
            if (files.length > 0) {
              event.preventDefault();
              onAddFiles(files);
            }
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            submit();
          }}
        />
        {streaming ? (
          <button className="button button-secondary chat-send-button" type="button" onClick={onStop}>
            Stop
          </button>
        ) : (
          <button className="button button-primary chat-send-button" type="submit" disabled={!canSend}>
            {uploading ? "Uploading..." : "Send"}
          </button>
        )}
      </div>
      <div className="chat-composer-foot">
        <div className="chat-composer-controls">
          <div className={`chat-ratio-control${ratio ? " has-value" : ""}`}>
            <SelectMenu
              className="chat-ratio-trigger"
              menuClassName="chat-ratio-menu"
              ariaLabel="Image aspect ratio"
              value={ratio}
              options={RATIO_OPTIONS}
              disabled={disabled || busy}
              placement="top-start"
              maxWidth={240}
              onChange={onRatioChange}
            />
            {ratio && (
              <button
                type="button"
                className="chat-ratio-clear"
                aria-label={`Clear aspect ratio ${ratio}`}
                title="Clear aspect ratio"
                disabled={disabled || busy}
                onClick={() => onRatioChange("")}
              >
                <Icon name="close" size={11} />
              </button>
            )}
          </div>
          <div className={`chat-ratio-control chat-workflow-control${workflow ? " has-value" : ""}`}>
            <SelectMenu
              className="chat-workflow-trigger"
              menuClassName="chat-ratio-menu"
              ariaLabel="Image workflow"
              value={workflow}
              options={[
                { value: "", label: "Workflow" },
                ...workflows.map((item) => ({ value: item.id, label: item.name })),
              ]}
              disabled={disabled || busy}
              placement="top-start"
              maxWidth={260}
              onChange={onWorkflowChange}
            />
            {workflow && (
              <button
                type="button"
                className="chat-ratio-clear"
                aria-label={`Clear workflow ${workflow}`}
                title="Clear workflow"
                disabled={disabled || busy}
                onClick={() => onWorkflowChange("")}
              >
                <Icon name="close" size={11} />
              </button>
            )}
          </div>
          <div className={`chat-ratio-control chat-scale-control${scale !== "" ? " has-value" : ""}`}>
            <SelectMenu
              className="chat-scale-trigger"
              menuClassName="chat-ratio-menu"
              ariaLabel="Steppe upscale scale"
              value={scale === "" ? "" : String(scale)}
              options={scaleOptions}
              disabled={scaleDisabled}
              placement="top-start"
              maxWidth={160}
              onChange={(value) => onScaleChange(value ? Number(value) : "")}
            />
            {scale !== "" && (
              <button
                type="button"
                className="chat-ratio-clear"
                aria-label={`Clear scale ${scale}×`}
                title="Clear scale"
                disabled={disabled || busy}
                onClick={() => onScaleChange("")}
              >
                <Icon name="close" size={11} />
              </button>
            )}
          </div>
        </div>
        <div className="chat-composer-meta">
          <span className={value.length > 7000 ? "chat-char-count is-near-limit" : "chat-char-count"}>
            {value.length}/8000
          </span>
          <span className="chat-composer-hint">
            {uploading ? "Uploading images..." : "Enter to send · Shift+Enter for a new line"}
          </span>
        </div>
      </div>
    </form>
  );
}

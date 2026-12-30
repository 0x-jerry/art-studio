import { useEffect, useRef, useState } from "react";
import type { ChatAttachmentRef } from "../types";
import { Icon } from "./Icon";

export interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  attachments: ChatAttachmentRef[];
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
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
  onAddFiles,
  onRemoveAttachment,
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
          {attachments.map((attachment) => (
            <div className="chat-composer-attachment" key={attachment.id}>
              <img src={attachment.url} alt={attachment.name} />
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
          ))}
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
        <span>{uploading ? "Uploading images..." : "Enter to send · Shift+Enter for a new line"}</span>
        <span className={value.length > 7000 ? "chat-char-count is-near-limit" : "chat-char-count"}>
          {value.length}/8000
        </span>
      </div>
    </form>
  );
}

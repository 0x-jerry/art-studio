import { useEffect, useState } from "react";
import { Icon } from "./Icon";

export interface ChatReasoningProps {
  text: string;
  streaming: boolean;
}

export function ChatReasoning({ text, streaming }: ChatReasoningProps) {
  const [open, setOpen] = useState(streaming);

  useEffect(() => {
    if (!streaming) setOpen(false);
  }, [streaming]);

  return (
    <section className={`chat-reasoning${streaming ? " is-streaming" : ""}`}>
      <button
        className="chat-reasoning-toggle"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="chevronDown" size={14} />
        <span>{streaming ? "Thinking" : "Thought process"}</span>
        {streaming && (
          <span className="chat-reasoning-dots" aria-hidden="true">
            <span></span>
            <span></span>
            <span></span>
          </span>
        )}
      </button>
      {open && (
        <div className="chat-reasoning-text">{text || (streaming ? "Thinking..." : "")}</div>
      )}
    </section>
  );
}

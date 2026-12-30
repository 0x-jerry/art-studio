import type { ReactNode } from "react";
import { Icon } from "./Icon";

export type ChatToolTone = "pending" | "success" | "error" | "neutral";

export interface ChatToolCallProps {
  name: string;
  stateLabel: string;
  tone: ChatToolTone;
  summary?: string;
  input?: unknown;
  children?: ReactNode;
}

function formatInput(input: unknown): string {
  if (input === undefined || input === null) return "";
  if (typeof input !== "object") return String(input);
  try {
    return JSON.stringify(input, null, 2);
  } catch {
    return "";
  }
}

export function ChatToolCall({
  name,
  stateLabel,
  tone,
  summary,
  input,
  children,
}: ChatToolCallProps) {
  const details = formatInput(input);

  return (
    <section className={`chat-tool-call chat-tool-call-${tone}`}>
      <div className="chat-tool-call-head">
        <span className="chat-tool-call-name">
          <Icon name="sliders" size={14} />
          <code>{name}</code>
        </span>
        <span className="chat-tool-call-state">{stateLabel}</span>
      </div>
      {summary && (
        <p className="chat-tool-call-summary" title={summary}>
          {summary}
        </p>
      )}
      {details && (
        <details className="chat-tool-call-details">
          <summary>Arguments</summary>
          <pre>{details}</pre>
        </details>
      )}
      {children && <div className="chat-tool-call-body">{children}</div>}
    </section>
  );
}

import { useState } from "react";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { Icon } from "./Icon";

export interface PromptBlockProps {
  label: string;
  text: string;
  negative?: boolean;
}

const LONG_PROMPT_LENGTH = 420;

export function PromptBlock({ label, text, negative = false }: PromptBlockProps) {
  const [expanded, setExpanded] = useState(false);
  const { copied, failed, copy } = useCopyToClipboard();
  const isLong = text.length > LONG_PROMPT_LENGTH || text.split("\n").length > 6;
  const clamped = isLong && !expanded;

  return (
    <section className="details-block">
      <div className="details-block-head">
        <h4>{label}</h4>
        <button
          className={`copy-button${failed ? " copy-button-failed" : ""}`}
          type="button"
          aria-label={
            copied
              ? `${label} copied`
              : failed
                ? `Could not copy ${label.toLowerCase()}`
                : `Copy ${label.toLowerCase()}`
          }
          onClick={() => copy(text)}
        >
          <Icon name={copied ? "check" : failed ? "alert" : "copy"} size={14} />
          <span>{copied ? "Copied" : failed ? "Copy failed" : "Copy"}</span>
        </button>
      </div>
      <p
        className={`details-prompt${negative ? " details-prompt-negative" : ""}${clamped ? " is-clamped" : ""}`}
      >
        {text}
      </p>
      {isLong && (
        <button
          className="text-button"
          type="button"
          aria-expanded={expanded ? "true" : "false"}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show less" : "Show full text"}
        </button>
      )}
    </section>
  );
}

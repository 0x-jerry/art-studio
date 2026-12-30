import { Streamdown } from "streamdown/core";

export interface ChatMarkdownProps {
  children: string;
  streaming?: boolean;
  className?: string;
}

export function ChatMarkdown({ children, streaming = false, className }: ChatMarkdownProps) {
  return (
    <Streamdown
      className={className ? `chat-markdown ${className}` : "chat-markdown"}
      mode={streaming ? "streaming" : "static"}
      controls={false}
      linkSafety={{ enabled: false }}
      lineNumbers={false}
    >
      {children}
    </Streamdown>
  );
}

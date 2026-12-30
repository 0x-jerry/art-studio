import type { ChatConversation } from "../chat/history";
import { NEW_CHAT_TITLE } from "../chat/history";
import { Icon } from "./Icon";

function formatHistoryTime(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export interface ChatHistoryProps {
  conversations: ChatConversation[];
  activeId: string | null;
  loading: boolean;
  onSelect: (id: string) => void;
  onDelete: (conversation: ChatConversation) => void;
}

export function ChatHistory({
  conversations,
  activeId,
  loading,
  onSelect,
  onDelete,
}: ChatHistoryProps) {
  return (
    <aside className="chat-history" aria-label="Chat history">
      <div className="chat-history-head">
        <p className="overline">History</p>
      </div>
      <div className="chat-history-list">
        {loading && <p className="chat-history-status">Loading...</p>}
        {!loading &&
          conversations.map((conversation) => {
            const title = conversation.title || NEW_CHAT_TITLE;
            const saved = conversation.messages.length > 0;
            const active = conversation.id === activeId;
            return (
              <div
                className={`chat-history-row${active ? " is-active" : ""}`}
                key={conversation.id}
              >
                <button
                  className="chat-history-item"
                  type="button"
                  aria-current={active ? "page" : undefined}
                  title={title}
                  onClick={() => onSelect(conversation.id)}
                >
                  <span className="chat-history-title">{title}</span>
                  <span className="chat-history-meta">
                    {conversation.streaming && (
                      <span
                        className="chat-history-spinner"
                        role="status"
                        aria-label="Generating"
                      />
                    )}
                    <span className="chat-history-time">
                      {formatHistoryTime(conversation.updatedAt)}
                    </span>
                  </span>
                </button>
                {saved && (
                  <button
                    className="chat-history-delete"
                    type="button"
                    aria-label={`Delete ${title}`}
                    title="Delete chat"
                    onClick={() => onDelete(conversation)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                )}
              </div>
            );
          })}
      </div>
    </aside>
  );
}

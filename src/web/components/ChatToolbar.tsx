import { Link } from "react-router";

export interface ChatToolbarProps {
  newChatDisabled: boolean;
  onNewChat: () => void;
}

export function ChatToolbar({ newChatDisabled, onNewChat }: ChatToolbarProps) {
  return (
    <div className="chat-toolbar">
      <div>
        <p className="overline">Image assistant</p>
        <h1>Chat</h1>
      </div>
      <div className="chat-toolbar-actions">
        <Link className="button button-secondary button-small" to="/settings">
          Model settings
        </Link>
        <button
          className="button button-secondary button-small"
          type="button"
          disabled={newChatDisabled}
          onClick={onNewChat}
        >
          New chat
        </button>
      </div>
    </div>
  );
}

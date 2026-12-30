export interface ChatToolbarProps {
  configOpen: boolean;
  newChatDisabled: boolean;
  onToggleConfig: () => void;
  onNewChat: () => void;
}

export function ChatToolbar({
  configOpen,
  newChatDisabled,
  onToggleConfig,
  onNewChat,
}: ChatToolbarProps) {
  return (
    <div className="chat-toolbar">
      <div>
        <p className="overline">Image assistant</p>
        <h1>Chat</h1>
      </div>
      <div className="chat-toolbar-actions">
        <button
          className="button button-secondary button-small"
          type="button"
          aria-expanded={configOpen}
          onClick={onToggleConfig}
        >
          Model settings
        </button>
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

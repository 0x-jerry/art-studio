import { useCallback, useEffect, useMemo, useState } from "react";
import { ChatConfigPanel } from "../components/ChatConfigPanel";
import { ChatSession } from "../components/ChatSession";
import { Topbar } from "../components/Topbar";
import { useAppChrome } from "../hooks/useAppChrome";
import { useWorkflows } from "../hooks/useWorkflows";
import { fetchChatConfig, saveChatConfig } from "../chat/api";
import {
  createConversation,
  deriveConversationTitle,
  loadHistory,
  NEW_CHAT_TITLE,
  normalizeChatMeta,
  saveHistory,
  type ChatConversation,
} from "../chat/history";
import type { ChatTranscript } from "../chat/transcript";
import type { ChatConfig, ChatConfigInput } from "../types";

function formatHistoryTime(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function ChatPage() {
  useEffect(() => {
    document.title = "Art Studio — Chat";
  }, []);

  const {
    comfyStatus,
    comfyError,
    pendingAction,
    toggleComfy,
    refreshComfy,
    shuttingDown,
    shutdownServer,
  } = useAppChrome();
  const workflowMap = useWorkflows();

  const initialHistory = useMemo(() => {
    const loaded = loadHistory();
    if (loaded.conversations.length > 0) {
      return {
        conversations: loaded.conversations,
        activeId: loaded.activeId ?? loaded.conversations[0].id,
      };
    }
    const draft = createConversation();
    return { conversations: [draft], activeId: draft.id };
  }, []);
  const [conversations, setConversations] = useState<ChatConversation[]>(
    initialHistory.conversations,
  );
  const [activeId, setActiveId] = useState(initialHistory.activeId);

  const [config, setConfig] = useState<ChatConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configKey, setConfigKey] = useState(0);
  const [configOpen, setConfigOpen] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [configSaveError, setConfigSaveError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchChatConfig()
      .then((next) => {
        if (cancelled) return;
        setConfig(next);
        setConfigError(null);
        if (!next.configured) setConfigOpen(true);
      })
      .catch((caught) => {
        if (cancelled) return;
        setConfigError(caught instanceof Error ? caught.message : "Failed to load chat configuration");
      });
    return () => {
      cancelled = true;
    };
  }, [configKey]);

  useEffect(() => {
    saveHistory(conversations, activeId);
  }, [conversations, activeId]);

  const activeConversation =
    conversations.find((conversation) => conversation.id === activeId) ?? conversations[0];
  const historyList = useMemo(
    () => [...conversations].sort((left, right) => right.updatedAt - left.updatedAt),
    [conversations],
  );

  const updateConversation = useCallback((id: string, transcript: ChatTranscript) => {
    setConversations((current) => {
      let changed = false;
      const next = current.map((conversation) => {
        if (conversation.id !== id) return conversation;
        if (
          conversation.messages === transcript.messages &&
          conversation.meta === transcript.meta
        ) {
          return conversation;
        }
        changed = true;
        const hasMessages = transcript.messages.length > 0;
        return {
          ...conversation,
          title: hasMessages ? deriveConversationTitle(transcript.messages) : conversation.title,
          updatedAt: hasMessages ? Date.now() : conversation.updatedAt,
          messages: transcript.messages,
          meta: normalizeChatMeta(transcript.meta),
        };
      });
      return changed ? next : current;
    });
  }, []);

  const handleTranscriptChange = useCallback(
    (transcript: ChatTranscript) => updateConversation(activeConversation.id, transcript),
    [activeConversation.id, updateConversation],
  );

  function switchConversation(id: string) {
    if (id === activeId) return;
    setConversations((current) =>
      current.filter((conversation) => conversation.messages.length > 0 || conversation.id === id),
    );
    setActiveId(id);
  }

  function newChat() {
    const draft = createConversation();
    setConversations((current) => [...current.filter((conversation) => conversation.messages.length > 0), draft]);
    setActiveId(draft.id);
  }

  async function saveConfig(input: ChatConfigInput) {
    if (configSaving) return;
    setConfigSaving(true);
    setConfigSaveError(null);
    try {
      const saved = await saveChatConfig(input);
      setConfig(saved);
      setConfigError(null);
      setConfigOpen(false);
    } catch (caught) {
      setConfigSaveError(caught instanceof Error ? caught.message : "Failed to save model settings");
    } finally {
      setConfigSaving(false);
    }
  }

  const configDisabled = config === null || !config.configured;

  return (
    <>
      <div className="app chat-page">
        <Topbar
          comfyStatus={comfyStatus}
          comfyError={comfyError}
          comfyPendingAction={pendingAction}
          onToggleComfy={toggleComfy}
          onRefresh={refreshComfy}
          onShutdown={shutdownServer}
          shuttingDown={shuttingDown}
        />
        <main className="chat-main">
          <div className="chat-layout">
            <aside className="chat-history" aria-label="Chat history">
              <div className="chat-history-head">
                <p className="overline">History</p>
              </div>
              <div className="chat-history-list">
                {historyList.map((conversation) => (
                  <button
                    key={conversation.id}
                    className={`chat-history-item${conversation.id === activeId ? " is-active" : ""}`}
                    type="button"
                    aria-current={conversation.id === activeId ? "page" : undefined}
                    title={conversation.title || NEW_CHAT_TITLE}
                    onClick={() => switchConversation(conversation.id)}
                  >
                    <span className="chat-history-title">
                      {conversation.title || NEW_CHAT_TITLE}
                    </span>
                    <span className="chat-history-time">
                      {formatHistoryTime(conversation.updatedAt)}
                    </span>
                  </button>
                ))}
              </div>
            </aside>

            <div className="chat-shell">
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
                    onClick={() => {
                      setConfigSaveError(null);
                      setConfigOpen((open) => !open);
                    }}
                  >
                    Model settings
                  </button>
                  <button
                    className="button button-secondary button-small"
                    type="button"
                    disabled={activeConversation.messages.length === 0}
                    onClick={newChat}
                  >
                    New chat
                  </button>
                </div>
              </div>

              {configError && (
                <div className="inline-alert inline-alert-danger chat-notice" role="alert">
                  <span>{configError}</span>
                  <button
                    className="button button-small button-secondary"
                    type="button"
                    onClick={() => setConfigKey((key) => key + 1)}
                  >
                    Retry
                  </button>
                </div>
              )}
              {config && !config.configured && !configOpen && (
                <div className="inline-alert chat-notice" role="status">
                  <span>Chat needs an OpenAI-compatible model.</span>
                  <button
                    className="button button-small button-secondary"
                    type="button"
                    onClick={() => setConfigOpen(true)}
                  >
                    Configure
                  </button>
                </div>
              )}
              {config && configOpen && (
                <ChatConfigPanel
                  config={config}
                  saving={configSaving}
                  error={configSaveError}
                  onSave={(input) => void saveConfig(input)}
                  onClose={() => {
                    setConfigSaveError(null);
                    setConfigOpen(false);
                  }}
                />
              )}

              <ChatSession
                key={activeConversation.id}
                conversation={activeConversation}
                workflowMap={workflowMap}
                configDisabled={configDisabled}
                onTranscriptChange={handleTranscriptChange}
              />
            </div>
          </div>
        </main>
      </div>
    </>
  );
}

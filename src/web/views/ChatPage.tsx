import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ChatConfigPanel } from "../components/ChatConfigPanel";
import { ChatDeleteDialog } from "../components/ChatDeleteDialog";
import { ChatHistory } from "../components/ChatHistory";
import { ChatSession } from "../components/ChatSession";
import { ChatToolbar } from "../components/ChatToolbar";
import { Topbar } from "../components/Topbar";
import { useAppChrome } from "../hooks/useAppChrome";
import { useChatConfig } from "../hooks/useChatConfig";
import { useWorkflows } from "../hooks/useWorkflows";
import {
  deleteChatConversation,
  fetchChatConversation,
  fetchChatConversations,
  saveChatConversation,
} from "../chat/api";
import type { ChatHandoffState } from "../chat/handoff";
import {
  clearLegacyHistory,
  createConversation,
  loadLegacyHistory,
  type ChatConversation,
} from "../chat/history";
import type { ChatAttachmentRef } from "../types";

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
  const location = useLocation();
  const navigate = useNavigate();
  const {
    config,
    configError,
    configOpen,
    configSaving,
    configSaveError,
    saveConfig,
    openConfigPanel,
    toggleConfigPanel,
    closeConfigPanel,
    reloadConfig,
  } = useChatConfig();

  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyActionError, setHistoryActionError] = useState<string | null>(null);
  const [historyKey, setHistoryKey] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<ChatConversation | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachmentRef[]>([]);

  useEffect(() => {
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(null);

    async function load() {
      try {
        const legacy = loadLegacyHistory();
        for (const conversation of legacy) {
          await saveChatConversation(conversation);
        }
        if (legacy.length > 0) clearLegacyHistory();
        const loaded = await fetchChatConversations();
        if (cancelled) return;
        if (loaded.length > 0) {
          setConversations(loaded);
          setActiveId(loaded[0].id);
        } else {
          const draft = createConversation();
          setConversations([draft]);
          setActiveId(draft.id);
        }
        setHistoryLoading(false);
      } catch (caught) {
        if (cancelled) return;
        setHistoryError(caught instanceof Error ? caught.message : "Failed to load chat history");
        setHistoryLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [historyKey]);

  useEffect(() => {
    const state = location.state as ChatHandoffState | null;
    if (!Array.isArray(state?.chatAttachments) || state.chatAttachments.length === 0) return;
    setPendingAttachments(state.chatAttachments);
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location, navigate]);

  const consumePendingAttachments = useCallback(() => setPendingAttachments([]), []);

  const activeConversation =
    conversations.find((conversation) => conversation.id === activeId) ?? conversations[0] ?? null;
  const historyList = useMemo(
    () => [...conversations].sort((left, right) => right.updatedAt - left.updatedAt),
    [conversations],
  );

  const updateConversation = useCallback((next: ChatConversation) => {
    setConversations((current) => {
      let found = false;
      const updated = current.map((conversation) => {
        if (conversation.id !== next.id) return conversation;
        found = true;
        return next;
      });
      return found ? updated : [next, ...current];
    });
  }, []);

  const hasStreaming = conversations.some((conversation) => conversation.streaming);
  useEffect(() => {
    if (!hasStreaming) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function poll() {
      let keepPolling = true;
      try {
        const loaded = await fetchChatConversations();
        if (cancelled) return;
        setConversations((current) => {
          const byId = new Map(loaded.map((conversation) => [conversation.id, conversation]));
          const merged = current.map((conversation) => byId.get(conversation.id) ?? conversation);
          const known = new Set(current.map((conversation) => conversation.id));
          return [...merged, ...loaded.filter((conversation) => !known.has(conversation.id))];
        });
        keepPolling = loaded.some((conversation) => conversation.streaming);
      } catch {
        keepPolling = true;
      }
      if (!cancelled && keepPolling) timer = setTimeout(() => void poll(), 1000);
    }

    timer = setTimeout(() => void poll(), 1000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [hasStreaming]);

  function switchConversation(id: string) {
    if (id === activeId) return;
    setConversations((current) =>
      current.filter((conversation) => conversation.messages.length > 0 || conversation.id === id),
    );
    setActiveId(id);
    void fetchChatConversation(id)
      .then((next) => {
        if (next) updateConversation(next);
      })
      .catch(() => {});
  }

  function newChat() {
    const draft = createConversation();
    setConversations((current) => [
      ...current.filter((conversation) => conversation.messages.length > 0),
      draft,
    ]);
    setActiveId(draft.id);
  }

  async function confirmDeleteConversation() {
    if (!deleteTarget || deleteBusy) return;
    const target = deleteTarget;
    setDeleteBusy(true);
    try {
      await deleteChatConversation(target.id);
      const remaining = conversations.filter((conversation) => conversation.id !== target.id);
      const nextConversations = remaining.length > 0 ? remaining : [createConversation()];
      setConversations(nextConversations);
      if (activeId === target.id) {
        const nextActive = [...nextConversations].sort(
          (left, right) => right.updatedAt - left.updatedAt,
        )[0];
        setActiveId(nextActive.id);
      }
      setDeleteTarget(null);
    } catch (caught) {
      setDeleteTarget(null);
      setHistoryActionError(
        caught instanceof Error ? caught.message : "Failed to delete chat history",
      );
    } finally {
      setDeleteBusy(false);
    }
  }

  const configDisabled = config === null || !config.configured;
  const historyUnavailable = historyLoading || Boolean(historyError);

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
            <ChatHistory
              conversations={historyError ? [] : historyList}
              activeId={activeId}
              loading={historyLoading}
              onSelect={switchConversation}
              onDelete={setDeleteTarget}
            />

            <div className="chat-shell">
              <ChatToolbar
                configOpen={configOpen}
                newChatDisabled={
                  historyUnavailable ||
                  !activeConversation ||
                  activeConversation.messages.length === 0
                }
                onToggleConfig={toggleConfigPanel}
                onNewChat={newChat}
              />

              {configError && (
                <div className="inline-alert inline-alert-danger chat-notice" role="alert">
                  <span>{configError}</span>
                  <button
                    className="button button-small button-secondary"
                    type="button"
                    onClick={reloadConfig}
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
                    onClick={openConfigPanel}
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
                  onClose={closeConfigPanel}
                />
              )}
              {historyActionError && (
                <div className="inline-alert inline-alert-danger chat-notice" role="alert">
                  <span>{historyActionError}</span>
                  <button
                    className="button button-small button-secondary"
                    type="button"
                    onClick={() => setHistoryActionError(null)}
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {historyLoading ? (
                <div className="chat-thread chat-thread-empty">
                  <div className="chat-empty">
                    <p>Loading chat history...</p>
                  </div>
                </div>
              ) : historyError ? (
                <div className="inline-alert inline-alert-danger chat-notice" role="alert">
                  <span>{historyError}</span>
                  <button
                    className="button button-small button-secondary"
                    type="button"
                    onClick={() => setHistoryKey((key) => key + 1)}
                  >
                    Retry
                  </button>
                </div>
              ) : activeConversation ? (
                <ChatSession
                  key={activeConversation.id}
                  conversation={activeConversation}
                  workflowMap={workflowMap}
                  configDisabled={configDisabled}
                  onConversationChange={updateConversation}
                  pendingAttachments={pendingAttachments}
                  onPendingAttachmentsConsumed={consumePendingAttachments}
                />
              ) : null}
            </div>
          </div>
        </main>
      </div>
      <ChatDeleteDialog
        target={deleteTarget}
        busy={deleteBusy}
        onConfirm={() => void confirmDeleteConversation()}
        onCancel={() => {
          if (!deleteBusy) setDeleteTarget(null);
        }}
      />
    </>
  );
}

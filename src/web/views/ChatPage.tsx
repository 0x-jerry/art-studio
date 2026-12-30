import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  fetchChatConversations,
  saveChatConversation,
} from "../chat/api";
import {
  clearLegacyHistory,
  createConversation,
  deriveConversationTitle,
  loadLegacyHistory,
  normalizeChatMeta,
  type ChatConversation,
} from "../chat/history";
import type { ChatTranscript } from "../chat/transcript";

const SAVE_DEBOUNCE_MS = 500;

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
  const [historySaveError, setHistorySaveError] = useState<string | null>(null);
  const [historyKey, setHistoryKey] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<ChatConversation | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const pendingSaves = useRef<Map<string, ChatConversation>>(new Map());
  const saveTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const savedSnapshots = useRef<Map<string, ChatConversation>>(new Map());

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
        savedSnapshots.current = new Map(
          loaded.map((conversation) => [conversation.id, conversation]),
        );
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

  const flushConversation = useCallback((id: string, keepalive = false) => {
    const timer = saveTimers.current.get(id);
    if (timer) clearTimeout(timer);
    saveTimers.current.delete(id);
    const conversation = pendingSaves.current.get(id);
    pendingSaves.current.delete(id);
    if (!conversation || conversation.messages.length === 0) return;
    void saveChatConversation(conversation, keepalive).catch((caught) => {
      if (keepalive) return;
      setHistorySaveError(caught instanceof Error ? caught.message : "Failed to save chat history");
    });
  }, []);

  const flushPendingSaves = useCallback(
    (keepalive = false) => {
      for (const id of Array.from(pendingSaves.current.keys())) {
        flushConversation(id, keepalive);
      }
    },
    [flushConversation],
  );

  const queueConversationSave = useCallback(
    (conversation: ChatConversation) => {
      pendingSaves.current.set(conversation.id, conversation);
      const existing = saveTimers.current.get(conversation.id);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        saveTimers.current.delete(conversation.id);
        flushConversation(conversation.id);
      }, SAVE_DEBOUNCE_MS);
      saveTimers.current.set(conversation.id, timer);
    },
    [flushConversation],
  );

  useEffect(() => {
    if (historyLoading) return;
    for (const conversation of conversations) {
      if (conversation.messages.length === 0) continue;
      if (savedSnapshots.current.get(conversation.id) === conversation) continue;
      savedSnapshots.current.set(conversation.id, conversation);
      queueConversationSave(conversation);
    }
  }, [conversations, historyLoading, queueConversationSave]);

  useEffect(() => {
    const onBeforeUnload = () => flushPendingSaves(true);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      flushPendingSaves(true);
    };
  }, [flushPendingSaves]);

  const activeConversation =
    conversations.find((conversation) => conversation.id === activeId) ?? conversations[0] ?? null;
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
    (transcript: ChatTranscript) => {
      if (!activeConversation) return;
      updateConversation(activeConversation.id, transcript);
    },
    [activeConversation, updateConversation],
  );

  function switchConversation(id: string) {
    if (id === activeId) return;
    flushPendingSaves();
    setConversations((current) =>
      current.filter((conversation) => conversation.messages.length > 0 || conversation.id === id),
    );
    setActiveId(id);
  }

  function newChat() {
    flushPendingSaves();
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
    const timer = saveTimers.current.get(target.id);
    if (timer) clearTimeout(timer);
    saveTimers.current.delete(target.id);
    pendingSaves.current.delete(target.id);
    savedSnapshots.current.delete(target.id);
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
      if (target.messages.length > 0) queueConversationSave(target);
      setDeleteTarget(null);
      setHistorySaveError(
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
              {historySaveError && (
                <div className="inline-alert inline-alert-danger chat-notice" role="alert">
                  <span>{historySaveError}</span>
                  <button
                    className="button button-small button-secondary"
                    type="button"
                    onClick={() => setHistorySaveError(null)}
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
                  onTranscriptChange={handleTranscriptChange}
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

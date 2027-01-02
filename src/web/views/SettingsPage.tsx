import { useEffect } from "react";
import { Link } from "react-router";
import { LlmSettingsForm } from "../components/LlmSettingsForm";
import { Topbar } from "../components/Topbar";
import { useAppChrome } from "../hooks/useAppChrome";
import { useLlmConfig } from "../hooks/useLlmConfig";

export function SettingsPage() {
  useEffect(() => {
    document.title = "Art Studio — Settings";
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
  const { config, loading, error, saving, saveError, saved, saveConfig, reloadConfig } =
    useLlmConfig();

  function refresh() {
    refreshComfy();
    reloadConfig();
  }

  return (
    <div className="app settings-page">
      <Topbar
        comfyStatus={comfyStatus}
        comfyError={comfyError}
        comfyPendingAction={pendingAction}
        onToggleComfy={toggleComfy}
        onRefresh={refresh}
        onShutdown={shutdownServer}
        shuttingDown={shuttingDown}
      />
      <main className="settings-main">
        <header className="settings-head">
          <p className="overline">Workspace configuration</p>
          <h1>Settings</h1>
          <p className="settings-copy">
            Configure the OpenAI-compatible LLM used by Chat and by the Draw page&apos;s prompt
            optimizer. The API key stays on this server and is never sent back to the browser.
          </p>
        </header>

        <section className="settings-card" aria-labelledby="llm-settings-title">
          <div className="settings-card-head">
            <div>
              <p className="overline">Model provider</p>
              <h2 id="llm-settings-title">LLM provider</h2>
            </div>
            <span className={`settings-status${config?.configured ? " is-configured" : ""}`}>
              {loading ? "Loading..." : config?.configured ? "Configured" : "Not configured"}
            </span>
          </div>
          <p className="chat-config-help">
            Chat requires a provider with tool calling and image input support. Draw prompt
            optimization only sends text. Use an OpenAI-compatible base URL and model.
          </p>

          {error && (
            <div className="inline-alert inline-alert-danger settings-alert" role="alert">
              <span>{error}</span>
              <button
                className="button button-small button-secondary"
                type="button"
                onClick={reloadConfig}
              >
                Retry
              </button>
            </div>
          )}

          {config && (
            <>
              <div className="settings-summary">
                <span>
                  <strong>Endpoint:</strong> {config.baseUrl ?? "Not set"}
                </span>
                <span>
                  <strong>Model:</strong> {config.model ?? "Not set"}
                </span>
                <span>
                  <strong>API key:</strong> {config.hasApiKey ? "Saved" : "Not set"}
                </span>
              </div>
              <LlmSettingsForm
                config={config}
                saving={saving}
                error={saveError}
                onSave={(input) => void saveConfig(input)}
              />
              <p className="settings-save-status" role="status" aria-live="polite">
                {saving ? "Saving..." : saved ? "Saved" : ""}
              </p>
            </>
          )}

          {loading && !config && <p className="settings-muted">Loading LLM settings...</p>}
        </section>

        <div className="settings-links">
          <Link className="button button-secondary" to="/chat">
            Open Chat
          </Link>
          <Link className="button button-secondary" to="/draw">
            Open Draw
          </Link>
        </div>
      </main>
    </div>
  );
}

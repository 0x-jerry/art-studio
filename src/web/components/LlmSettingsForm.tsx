import { useMemo, useRef, useState } from "react";
import { fetchChatModels } from "../chat/api";
import { readCachedModels, writeCachedModels } from "../chat/modelCache";
import type { ChatConfig, ChatConfigInput, ChatModelListInput, ReasoningEffort } from "../types";
import { Icon } from "./Icon";
import { SelectMenu, type SelectOption } from "./SelectMenu";

const REASONING_OPTIONS: SelectOption<ReasoningEffort | "default">[] = [
  { value: "default", label: "Provider default" },
  { value: "none", label: "Off" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

export interface LlmSettingsFormProps {
  config: ChatConfig;
  saving: boolean;
  error: string | null;
  onSave: (input: ChatConfigInput) => void;
}

export function LlmSettingsForm({ config, saving, error, onSave }: LlmSettingsFormProps) {
  const [baseUrl, setBaseUrl] = useState(config.baseUrl ?? "");
  const [model, setModel] = useState(config.model ?? "");
  const [apiKey, setApiKey] = useState("");
  const [removeApiKey, setRemoveApiKey] = useState(false);
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort | "default">(
    config.reasoningEffort ?? "default",
  );
  const [models, setModels] = useState<string[]>(() => readCachedModels(config.baseUrl ?? ""));
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const baseUrlRef = useRef<HTMLInputElement | null>(null);

  const filteredModels = useMemo(() => {
    if (!filtering) return models;
    const query = model.trim().toLowerCase();
    if (!query) return models;
    return models.filter((option) => option.toLowerCase().includes(query));
  }, [filtering, model, models]);

  const canSave = !saving && baseUrl.trim().length > 0 && model.trim().length > 0;

  async function loadModels() {
    if (modelsLoading || saving) return;
    if (!baseUrl.trim()) {
      setModelsError("Enter a base URL first");
      return;
    }
    setModelsLoading(true);
    setModelsError(null);
    setListOpen(true);
    setFiltering(false);
    try {
      const input: ChatModelListInput = { baseUrl: baseUrl.trim() };
      if (config.hasApiKey && removeApiKey) input.apiKey = null;
      else if (apiKey.trim()) input.apiKey = apiKey.trim();
      const next = await fetchChatModels(input);
      setModels(next);
      writeCachedModels(baseUrl.trim(), next);
    } catch (caught) {
      setModelsError(caught instanceof Error ? caught.message : "Failed to load model list");
    } finally {
      setModelsLoading(false);
    }
  }

  return (
    <form
      className="chat-config-form llm-settings-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        const input: ChatConfigInput = {
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          reasoningEffort: reasoningEffort === "default" ? null : reasoningEffort,
        };
        if (config.hasApiKey && removeApiKey) input.apiKey = null;
        else if (apiKey.trim()) input.apiKey = apiKey.trim();
        onSave(input);
      }}
    >
      <label className="chat-field">
        <span>Base URL</span>
        <input
          ref={baseUrlRef}
          type="url"
          value={baseUrl}
          placeholder="https://api.openai.com/v1"
          required
          disabled={saving}
          onChange={(event) => {
            const next = event.target.value;
            setBaseUrl(next);
            setModels(readCachedModels(next));
            setModelsError(null);
          }}
        />
      </label>
      <div
        className="chat-field"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setListOpen(false);
          }
        }}
      >
        <label htmlFor="llm-model-input">Model</label>
        <div className="chat-model-row">
          <div className="chat-model-input-wrap">
            <div className="chat-model-input-box">
              <input
                id="llm-model-input"
                type="text"
                role="combobox"
                aria-expanded={listOpen}
                aria-controls="llm-model-options"
                aria-autocomplete="list"
                value={model}
                placeholder="Search or enter a model"
                required
                maxLength={200}
                disabled={saving}
                onFocus={() => {
                  setListOpen(true);
                  setFiltering(false);
                }}
                onChange={(event) => {
                  setModel(event.target.value);
                  setFiltering(true);
                  setListOpen(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && listOpen) {
                    event.stopPropagation();
                    setListOpen(false);
                  }
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setFiltering(false);
                    setListOpen(true);
                  }
                }}
              />
              <button
                className="chat-model-toggle"
                type="button"
                aria-label="Show model list"
                title="Show model list"
                disabled={saving}
                onClick={() => {
                  setFiltering(false);
                  setListOpen((open) => !open);
                }}
              >
                <Icon name="chevronDown" size={15} />
              </button>
            </div>
            {listOpen && (
              <div className="chat-model-dropdown" id="llm-model-options" role="listbox">
                {modelsLoading && <p className="chat-model-empty">Loading models...</p>}
                {!modelsLoading && modelsError && (
                  <p className="chat-model-empty chat-model-error" role="alert">
                    {modelsError}
                  </p>
                )}
                {!modelsLoading && !modelsError && models.length === 0 && (
                  <p className="chat-model-empty">
                    No models loaded. Click refresh to fetch the list.
                  </p>
                )}
                {!modelsLoading && models.length > 0 && filteredModels.length === 0 && (
                  <p className="chat-model-empty">
                    No matching models. You can keep the typed value.
                  </p>
                )}
                {!modelsLoading &&
                  filteredModels.map((option) => (
                    <button
                      key={option}
                      className={`chat-model-option${option === model ? " is-selected" : ""}`}
                      type="button"
                      role="option"
                      aria-selected={option === model}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setModel(option);
                        setFiltering(false);
                        setListOpen(false);
                      }}
                    >
                      {option}
                    </button>
                  ))}
              </div>
            )}
          </div>
          <button
            className="icon-button chat-model-refresh"
            type="button"
            aria-label="Refresh model list"
            title="Fetch model list from provider"
            disabled={saving || modelsLoading || !baseUrl.trim()}
            onClick={() => void loadModels()}
          >
            <Icon name="refresh" size={16} />
          </button>
        </div>
      </div>
      <div className="chat-field chat-field-full">
        <span>Thinking effort</span>
        <SelectMenu
          className="chat-effort-trigger"
          menuClassName="chat-effort-menu"
          ariaLabel="Thinking effort"
          value={reasoningEffort}
          options={REASONING_OPTIONS}
          disabled={saving}
          maxWidth={420}
          onChange={setReasoningEffort}
        />
      </div>
      <label className="chat-field">
        <span>API key</span>
        <input
          type="password"
          value={apiKey}
          placeholder={config.hasApiKey ? "Saved key (leave blank to keep)" : "Optional for local providers"}
          autoComplete="new-password"
          maxLength={4096}
          disabled={saving || (config.hasApiKey && removeApiKey)}
          onChange={(event) => setApiKey(event.target.value)}
        />
      </label>
      {config.hasApiKey && (
        <label className="chat-config-check">
          <input
            type="checkbox"
            checked={removeApiKey}
            disabled={saving}
            onChange={(event) => setRemoveApiKey(event.target.checked)}
          />
          <span className="chat-config-check-box" aria-hidden="true">
            <Icon name="check" size={12} strokeWidth={2.4} />
          </span>
          <span>Remove saved API key</span>
        </label>
      )}
      {error && (
        <p className="chat-config-error" role="alert">
          {error}
        </p>
      )}
      <div className="chat-config-actions">
        <button className="button button-primary" type="submit" disabled={!canSave}>
          {saving ? "Saving..." : "Save settings"}
        </button>
      </div>
    </form>
  );
}

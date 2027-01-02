import { useCallback, useEffect, useState } from "react";
import { fetchChatConfig, saveChatConfig } from "../chat/api";
import type { ChatConfig, ChatConfigInput } from "../types";

export function useLlmConfig() {
  const [config, setConfig] = useState<ChatConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchChatConfig()
      .then((next) => {
        if (cancelled) return;
        setConfig(next);
        setError(null);
        setLoading(false);
      })
      .catch((caught) => {
        if (cancelled) return;
        setError(caught instanceof Error ? caught.message : "Failed to load LLM settings");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const saveConfig = useCallback(
    async (input: ChatConfigInput) => {
      if (saving) return;
      setSaving(true);
      setSaveError(null);
      setSaved(false);
      try {
        const next = await saveChatConfig(input);
        setConfig(next);
        setError(null);
        setSaved(true);
      } catch (caught) {
        setSaveError(caught instanceof Error ? caught.message : "Failed to save LLM settings");
      } finally {
        setSaving(false);
      }
    },
    [saving],
  );

  const reloadConfig = useCallback(() => setReloadKey((key) => key + 1), []);

  return {
    config,
    loading,
    error,
    saving,
    saveError,
    saved,
    saveConfig,
    reloadConfig,
  };
}

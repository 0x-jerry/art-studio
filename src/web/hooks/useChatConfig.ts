import { useCallback, useEffect, useState } from "react";
import { fetchChatConfig, saveChatConfig } from "../chat/api";
import type { ChatConfig, ChatConfigInput } from "../types";

export function useChatConfig() {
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
        setConfigError(
          caught instanceof Error ? caught.message : "Failed to load chat configuration",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [configKey]);

  const saveConfig = useCallback(
    async (input: ChatConfigInput) => {
      if (configSaving) return;
      setConfigSaving(true);
      setConfigSaveError(null);
      try {
        const saved = await saveChatConfig(input);
        setConfig(saved);
        setConfigError(null);
        setConfigOpen(false);
      } catch (caught) {
        setConfigSaveError(
          caught instanceof Error ? caught.message : "Failed to save model settings",
        );
      } finally {
        setConfigSaving(false);
      }
    },
    [configSaving],
  );

  const openConfigPanel = useCallback(() => {
    setConfigSaveError(null);
    setConfigOpen(true);
  }, []);

  const toggleConfigPanel = useCallback(() => {
    setConfigSaveError(null);
    setConfigOpen((open) => !open);
  }, []);

  const closeConfigPanel = useCallback(() => {
    setConfigSaveError(null);
    setConfigOpen(false);
  }, []);

  const reloadConfig = useCallback(() => setConfigKey((key) => key + 1), []);

  return {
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
  };
}

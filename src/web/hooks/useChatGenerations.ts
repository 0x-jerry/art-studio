import { useCallback, useEffect, useRef, useState } from "react";
import { fetchGeneration } from "../chat/api";
import { isActive } from "../generation";
import type { Generation } from "../types";

const ACTIVE_POLL_MS = 1000;
const RETRY_POLL_MS = 2000;

export type GenerationState = Generation | "missing";

export function useChatGenerations(ids: string[]) {
  const uniqueIds = Array.from(new Set(ids));
  const idsKey = uniqueIds.join("|");
  const [generations, setGenerations] = useState<Map<string, GenerationState>>(() => new Map());
  const mapRef = useRef(generations);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    mapRef.current = generations;
  }, [generations]);

  useEffect(() => {
    const currentIds = idsKey ? idsKey.split("|") : [];
    let cancelled = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;

    async function tick() {
      if (cancelled || inFlight) return;
      const toFetch = currentIds.filter((id) => {
        const current = mapRef.current.get(id);
        if (current === undefined) return true;
        if (current === "missing") return false;
        return isActive(current);
      });
      if (toFetch.length === 0) return;

      controller = new AbortController();
      inFlight = true;
      let failed = false;
      let results: { id: string; generation: Generation | null | undefined }[] = [];
      try {
        results = await Promise.all(
          toFetch.map(async (id) => {
            try {
              return { id, generation: await fetchGeneration(id) };
            } catch {
              failed = true;
              return { id, generation: undefined };
            }
          }),
        );
      } finally {
        inFlight = false;
      }
      if (cancelled) return;

      const next = new Map(mapRef.current);
      let changed = false;
      for (const result of results) {
        if (result.generation === undefined) continue;
        const value: GenerationState = result.generation ?? "missing";
        if (next.get(result.id) !== value) {
          next.set(result.id, value);
          changed = true;
        }
      }
      if (changed) {
        mapRef.current = next;
        setGenerations(next);
      }

      const stillPending = currentIds.some((id) => {
        const current = next.get(id);
        if (current === undefined) return true;
        if (current === "missing") return false;
        return isActive(current);
      });
      if (!cancelled && stillPending) {
        timer = setTimeout(tick, failed ? RETRY_POLL_MS : ACTIVE_POLL_MS);
      }
    }

    function onVisible() {
      if (document.visibilityState !== "visible") return;
      if (timer) clearTimeout(timer);
      timer = undefined;
      void tick();
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        onVisible();
        return;
      }
      if (timer) clearTimeout(timer);
      timer = undefined;
    }

    void tick();
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      controller?.abort();
      if (timer) clearTimeout(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [idsKey, refreshKey]);

  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);
  const reset = useCallback(() => {
    const empty = new Map<string, GenerationState>();
    mapRef.current = empty;
    setGenerations(empty);
  }, []);

  const missingIds = uniqueIds.filter((id) => generations.get(id) === "missing");
  return { generations, missingIds, refresh, reset };
}

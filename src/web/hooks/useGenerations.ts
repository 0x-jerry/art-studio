import { useEffect, useState } from "react";
import { isActive } from "../generation";
import type { Generation } from "../types";

const ACTIVE_POLL_MS = 1000;
const IDLE_POLL_MS = 3000;
export const HISTORY_PAGE_SIZE = 12;

export interface GenerationFilters {
  workflow: string;
  date: string;
  status: string;
}

export function useGenerations(filters: GenerationFilters) {
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);

  const totalPages = Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE));

  useEffect(() => {
    let cancelled = false;
    let loading = false;
    let hasActive = generations.some(isActive);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;

    async function load() {
      if (loading || cancelled) return;
      loading = true;
      controller = new AbortController();
      try {
        const query = new URLSearchParams({
          limit: String(HISTORY_PAGE_SIZE),
          offset: String((page - 1) * HISTORY_PAGE_SIZE),
        });
        if (filters.workflow !== "all") query.set("workflow", filters.workflow);
        if (filters.date) query.set("date", filters.date);
        if (filters.status !== "all") query.set("status", filters.status);
        const response = await fetch(`/api/generations?${query}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Request failed");
        const data = (await response.json()) as {
          generations?: Generation[];
          total?: number;
        };
        if (!cancelled) {
          const nextGenerations = data.generations ?? [];
          const nextTotal = data.total ?? nextGenerations.length;
          const nextTotalPages = Math.max(1, Math.ceil(nextTotal / HISTORY_PAGE_SIZE));
          hasActive = nextGenerations.some(isActive);
          if (page > nextTotalPages) {
            setPage(nextTotalPages);
          } else {
            setGenerations(nextGenerations);
            setTotal(nextTotal);
          }
          setError(false);
        }
      } catch (caught) {
        if (!cancelled && !(caught instanceof DOMException && caught.name === "AbortError")) {
          setError(true);
        }
      } finally {
        loading = false;
        controller = undefined;
        if (!cancelled) {
          setLoaded(true);
          if (document.visibilityState === "visible") {
            timer = setTimeout(load, hasActive ? ACTIVE_POLL_MS : IDLE_POLL_MS);
          }
        }
      }
    }

    function onVisible() {
      if (document.visibilityState !== "visible") return;
      if (timer) clearTimeout(timer);
      timer = undefined;
      load();
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        onVisible();
        return;
      }
      if (timer) clearTimeout(timer);
      timer = undefined;
    }

    load();
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      controller?.abort();
      if (timer) clearTimeout(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [filters.workflow, filters.date, filters.status, page, refreshKey]);

  async function remove(ids: string[]) {
    const response = await fetch("/api/generations", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(data?.error ?? "Failed to delete generations");
    }
    setRefreshKey((key) => key + 1);
  }

  return {
    generations,
    total,
    totalPages,
    page,
    setPage,
    loaded,
    error,
    refresh: () => setRefreshKey((key) => key + 1),
    remove,
  };
}

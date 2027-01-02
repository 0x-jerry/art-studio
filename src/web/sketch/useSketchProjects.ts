import { useCallback, useEffect, useRef, useState } from "react";
import type { SketchProject, SketchProjectSummary } from "../../sketch/projects";
import {
  createSketchProject,
  deleteSketchProject,
  listSketchProjects,
  toProjectSummary,
} from "./projectApi";

const ACTIVE_KEY = "artstudio-sketch-active-project-v1";

export function useSketchProjects() {
  const [projects, setProjects] = useState<SketchProjectSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const flushRef = useRef<(() => Promise<boolean>) | null>(null);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;

  const bindFlush = useCallback((flush: (() => Promise<boolean>) | null) => {
    flushRef.current = flush;
  }, []);

  const selectProject = useCallback(async (id: string): Promise<boolean> => {
    if (id === activeIdRef.current) return true;
    if (flushRef.current && !(await flushRef.current())) return false;
    setActiveId(id);
    try {
      localStorage.setItem(ACTIVE_KEY, id);
    } catch {
      // storage unavailable
    }
    return true;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        let next = await listSketchProjects();
        if (next.length === 0) {
          const created = await createSketchProject();
          next = [toProjectSummary(created)];
        }
        if (cancelled) return;
        setProjects(next);
        let stored: string | null = null;
        try {
          stored = localStorage.getItem(ACTIVE_KEY);
        } catch {
          stored = null;
        }
        const preferred = next.find((project) => project.id === stored) ?? next[0];
        setActiveId(preferred.id);
        setError(null);
      } catch (caught) {
        if (cancelled) return;
        setError(caught instanceof Error ? caught.message : "Failed to load sketch projects");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const createProject = useCallback(async (): Promise<SketchProject | null> => {
    if (busy) return null;
    if (flushRef.current && !(await flushRef.current())) return null;
    setBusy(true);
    try {
      const created = await createSketchProject();
      setProjects((current) => [toProjectSummary(created), ...current]);
      setActiveId(created.id);
      try {
        localStorage.setItem(ACTIVE_KEY, created.id);
      } catch {
        // storage unavailable
      }
      setError(null);
      return created;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to create sketch project");
      return null;
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const removeProject = useCallback(async (id: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      await deleteSketchProject(id);
      const remaining = projects.filter((project) => project.id !== id);
      setProjects(remaining);
      if (id === activeIdRef.current) {
        const nextActive = remaining[0]?.id ?? null;
        setActiveId(nextActive);
        try {
          if (nextActive) localStorage.setItem(ACTIVE_KEY, nextActive);
          else localStorage.removeItem(ACTIVE_KEY);
        } catch {
          // storage unavailable
        }
      }
      setError(null);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to delete sketch project");
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, projects]);

  const touchProject = useCallback((project: SketchProject) => {
    setProjects((current) => {
      const summary = toProjectSummary(project);
      const rest = current.filter((item) => item.id !== project.id);
      return [summary, ...rest];
    });
  }, []);

  return {
    projects,
    activeId,
    loading,
    error,
    busy,
    bindFlush,
    selectProject,
    createProject,
    removeProject,
    touchProject,
  };
}

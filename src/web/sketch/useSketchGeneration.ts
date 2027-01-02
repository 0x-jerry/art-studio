import { useCallback, useEffect, useRef, useState } from "react";
import type { GenerationStatus } from "../../db/types";
import type { Generation } from "../types";
import type {
  SketchProject,
  SketchStroke,
  SketchWorkflowId,
} from "../../sketch/projects";
import { submitSketchGeneration, waitForSketchGeneration } from "./api";
import { sketchHasInk } from "./index";
import { createLatestRunner } from "./latestRunner";

const AUTO_DEBOUNCE_MS = 1200;
const AUTO_GENERATE_KEY = "artstudio-sketch-auto-generate-v1";

function readStoredAutoGenerate(): boolean {
  try {
    const stored = localStorage.getItem(AUTO_GENERATE_KEY);
    if (stored === "false") return false;
    if (stored === "true") return true;
  } catch {
    // storage unavailable
  }
  return true;
}

function storeAutoGenerate(value: boolean): void {
  try {
    localStorage.setItem(AUTO_GENERATE_KEY, String(value));
  } catch {
    // storage unavailable
  }
}

function isAbortError(caught: unknown): boolean {
  return caught instanceof DOMException && caught.name === "AbortError";
}

export type SketchGenerationInput = {
  projectId: string | null;
  readyProjectId: string | null;
  workflow: SketchWorkflowId;
  description: string;
  width: number;
  height: number;
  seed: number | null;
  strokes: readonly SketchStroke[];
  revision: number;
  latestGeneration: Generation | null;
  flushSave: () => Promise<SketchProject | null>;
  onGenerationChange: (generation: Generation | null) => void;
};

export function useSketchGeneration(input: SketchGenerationInput) {
  const {
    projectId,
    readyProjectId,
    workflow,
    description,
    width,
    height,
    seed,
    strokes,
    revision,
    latestGeneration,
    flushSave,
    onGenerationChange,
  } = input;

  const [auto, setAutoState] = useState<boolean>(() => readStoredAutoGenerate());
  const setAuto = useCallback((value: boolean) => {
    setAutoState(value);
    storeAutoGenerate(value);
  }, []);
  const [status, setStatus] = useState<GenerationStatus | "idle">("idle");
  const [progress, setProgress] = useState<Generation["progress"] | null>(null);
  const [result, setResult] = useState<Generation | null>(null);
  const [error, setError] = useState<string | null>(null);

  const propsRef = useRef(input);
  propsRef.current = input;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pollingIdRef = useRef<string | null>(null);
  const runTokenRef = useRef(0);
  const initializedProjectRef = useRef<string | null>(null);
  const lastAppliedGenerationRef = useRef<string | null>(null);
  const onGenerationChangeRef = useRef(onGenerationChange);
  onGenerationChangeRef.current = onGenerationChange;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const applyGeneration = useCallback((generation: Generation) => {
    setStatus(generation.status);
    setProgress(generation.progress ?? null);
    setResult((previous) => {
      if (generation.status === "completed" || generation.status === "failed") {
        return generation;
      }
      if (previous && previous.id !== generation.id && previous.status === "completed") {
        return previous;
      }
      return generation;
    });
    if (generation.status === "failed") {
      setError(generation.error ?? "Generation failed");
    } else if (generation.status === "completed") {
      setError(null);
    }
  }, []);

  const pollGeneration = useCallback(
    async (id: string) => {
      if (pollingIdRef.current === id) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      pollingIdRef.current = id;
      const token = ++runTokenRef.current;
      try {
        const final = await waitForSketchGeneration(
          id,
          (generation) => {
            if (controller.signal.aborted || token !== runTokenRef.current) return;
            applyGeneration(generation);
            onGenerationChangeRef.current(generation);
          },
          controller.signal,
        );
        if (controller.signal.aborted || token !== runTokenRef.current) return;
        applyGeneration(final);
        onGenerationChangeRef.current(final);
      } catch (caught) {
        if (controller.signal.aborted || isAbortError(caught)) return;
        if (token !== runTokenRef.current) return;
        setStatus("failed");
        setError(caught instanceof Error ? caught.message : "Failed to read generation status");
      } finally {
        if (pollingIdRef.current === id) pollingIdRef.current = null;
      }
    },
    [applyGeneration],
  );

  const runOnce = useCallback(async () => {
    const current = propsRef.current;
    const id = current.projectId;
    if (!id) return;
    const token = ++runTokenRef.current;
    let saved: SketchProject | null = null;
    try {
      saved = await current.flushSave();
    } catch (caught) {
      saved = null;
    }
    if (token !== runTokenRef.current) return;
    if (!saved || saved.id !== id) {
      if (current.readyProjectId === id) {
        setStatus("failed");
        setError("Could not save the sketch before generating");
      }
      return;
    }
    if (!sketchHasInk(saved.strokes) || !saved.description.trim()) {
      setStatus("idle");
      setProgress(null);
      setError(null);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setStatus("queued");
    setProgress(null);

    try {
      const queued = await submitSketchGeneration({
        workflow: saved.workflow,
        projectId: id,
        projectRevision: saved.revision,
        description: saved.description,
        width: saved.width,
        height: saved.height,
        seed: saved.seed,
        strokes: saved.strokes,
        signal: controller.signal,
      });
      if (controller.signal.aborted || token !== runTokenRef.current) return;
      pollingIdRef.current = queued.id;
      applyGeneration(queued);
      onGenerationChangeRef.current(queued);
      const final = await waitForSketchGeneration(
        queued.id,
        (generation) => {
          if (controller.signal.aborted || token !== runTokenRef.current) return;
          applyGeneration(generation);
          onGenerationChangeRef.current(generation);
        },
        controller.signal,
      );
      if (controller.signal.aborted || token !== runTokenRef.current) return;
      applyGeneration(final);
      onGenerationChangeRef.current(final);
    } catch (caught) {
      if (controller.signal.aborted || isAbortError(caught)) return;
      if (token !== runTokenRef.current) return;
      setStatus("failed");
      setError(caught instanceof Error ? caught.message : "Generation failed");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (token === runTokenRef.current) pollingIdRef.current = null;
    }
  }, [applyGeneration]);

  const runnerRef = useRef<ReturnType<typeof createLatestRunner> | null>(null);
  useEffect(() => {
    runnerRef.current = createLatestRunner(runOnce);
  }, [runOnce]);

  // Reset when switching projects and abort any in-flight work from the old project.
  useEffect(() => {
    clearTimer();
    abortRef.current?.abort();
    abortRef.current = null;
    pollingIdRef.current = null;
    runTokenRef.current++;
    initializedProjectRef.current = null;
    lastAppliedGenerationRef.current = null;
    setResult(null);
    setStatus("idle");
    setProgress(null);
    setError(null);
    return () => {
      clearTimer();
      abortRef.current?.abort();
    };
  }, [clearTimer, projectId]);

  // Apply the project's latest generation when a project detail loads.
  useEffect(() => {
    if (!projectId || !latestGeneration) return;
    if (latestGeneration.project_id && latestGeneration.project_id !== projectId) return;
    if (lastAppliedGenerationRef.current === latestGeneration.id) return;
    lastAppliedGenerationRef.current = latestGeneration.id;
    applyGeneration(latestGeneration);
    if (latestGeneration.status === "queued" || latestGeneration.status === "running") {
      void pollGeneration(latestGeneration.id);
    }
  }, [applyGeneration, latestGeneration, pollGeneration, projectId]);

  // Schedule an automatic generation after edits, skipping the initial project load.
  useEffect(() => {
    if (!projectId) return;
    if (readyProjectId !== projectId) return;
    if (initializedProjectRef.current !== projectId) {
      initializedProjectRef.current = projectId;
      return;
    }
    clearTimer();
    if (!auto) return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void runnerRef.current?.trigger();
    }, AUTO_DEBOUNCE_MS);
    return clearTimer;
  }, [
    auto,
    clearTimer,
    description,
    height,
    projectId,
    readyProjectId,
    seed,
    strokes,
    width,
    workflow,
  ]);

  const generateNow = useCallback(() => {
    clearTimer();
    void runnerRef.current?.trigger();
  }, [clearTimer]);

  const isStale = Boolean(
    result &&
      typeof result.project_revision === "number" &&
      result.project_revision !== revision,
  );

  return {
    auto,
    setAuto,
    status,
    progress,
    result,
    error,
    isStale,
    generateNow,
    isRunning: () => runnerRef.current?.isRunning() ?? false,
  };
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { SketchStroke, SketchWorkflowId } from "../../sketch/projects";
import { optimizeSketchPrompt } from "./api";
import { exportSketchPng, sketchHasInk } from "./index";

export type PromptOptimizerStatus = "idle" | "loading" | "ready" | "error";

function isAbortError(caught: unknown): boolean {
  return caught instanceof DOMException && caught.name === "AbortError";
}

export function useSketchPromptOptimizer(input: {
  projectId: string | null;
  description: string;
  workflow: SketchWorkflowId;
  strokes: readonly SketchStroke[];
  direction: string;
}) {
  const { projectId, description, workflow, strokes, direction } = input;
  const [status, setStatus] = useState<PromptOptimizerStatus>("idle");
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setStatus("idle");
    setSuggestion(null);
    setError(null);
  }, []);

  useEffect(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setStatus("idle");
    setSuggestion(null);
    setError(null);
  }, [projectId, description, strokes, workflow, direction]);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
    };
  }, []);

  const optimize = useCallback(async () => {
    const text = description.trim();
    if (!text) {
      setStatus("error");
      setError("Write a description first");
      return;
    }
    if (!sketchHasInk(strokes)) {
      setStatus("error");
      setError("Draw something first");
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setStatus("loading");
    setSuggestion(null);
    setError(null);
    try {
      const sketchDataUrl = await exportSketchPng(strokes);
      if (controller.signal.aborted) return;
      const next = await optimizeSketchPrompt(
        text,
        workflow,
        sketchDataUrl,
        direction.trim(),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setSuggestion(next);
      setStatus("ready");
    } catch (caught) {
      if (controller.signal.aborted || isAbortError(caught)) return;
      setStatus("error");
      setError(caught instanceof Error ? caught.message : "Failed to optimize prompt");
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, [description, strokes, workflow, direction]);

  return {
    status,
    suggestion,
    error,
    optimize: () => void optimize(),
    cancel,
  };
}

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_SKETCH_HEIGHT,
  DEFAULT_SKETCH_WIDTH,
  type SketchProject,
  type SketchStroke,
  type SketchWorkflowId,
} from "../../sketch/projects";
import type { Generation } from "../types";
import {
  addSketchStroke,
  clearSketch,
  createSketchHistory,
  redoSketch,
  undoSketch,
  type SketchHistory,
} from "./index";
import { getSketchProjectDetail, saveSketchProject } from "./projectApi";

const SAVE_DEBOUNCE_MS = 600;

type Snapshot = {
  title: string;
  description: string;
  workflow: SketchWorkflowId;
  width: number;
  height: number;
  seed: number | null;
  strokes: SketchStroke[];
};

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export function useSketchProject(
  projectId: string | null,
  onProjectSaved?: (project: SketchProject) => void,
) {
  const [project, setProject] = useState<SketchProject | null>(null);
  const [latestGeneration, setLatestGeneration] = useState<Generation | null>(null);
  const [history, setHistory] = useState<SketchHistory>(() => createSketchHistory());
  const [title, setTitleState] = useState("");
  const [description, setDescriptionState] = useState("");
  const [workflow, setWorkflowState] = useState<SketchWorkflowId>("dreamlite2");
  const [width, setWidthState] = useState(DEFAULT_SKETCH_WIDTH);
  const [height, setHeightState] = useState(DEFAULT_SKETCH_HEIGHT);
  const [seed, setSeedState] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  const snapshotRef = useRef<Snapshot>({
    title: "",
    description: "",
    workflow: "dreamlite2",
    width: DEFAULT_SKETCH_WIDTH,
    height: DEFAULT_SKETCH_HEIGHT,
    seed: null,
    strokes: [],
  });
  const projectRef = useRef<SketchProject | null>(null);
  const projectIdRef = useRef<string | null>(projectId);
  const dirtyRef = useRef(false);
  const versionRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const mountedRef = useRef(true);
  const onSavedRef = useRef(onProjectSaved);
  onSavedRef.current = onProjectSaved;
  projectIdRef.current = projectId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const applySaved = useCallback((saved: SketchProject, id: string, version: number) => {
    if (projectIdRef.current !== id) return;
    projectRef.current = saved;
    if (mountedRef.current) {
      setProject(saved);
      setRevision(saved.revision);
      setSaveStatus("saved");
      setSaveError(null);
    }
    if (versionRef.current === version) dirtyRef.current = false;
    onSavedRef.current?.(saved);
  }, []);

  const saveSnapshot = useCallback(
    (snapshot: Snapshot, id: string, version: number): Promise<SketchProject | null> => {
      let result: SketchProject | null = null;
      const task = chainRef.current.then(async () => {
        if (projectIdRef.current !== id) return;
        if (mountedRef.current) {
          setSaveStatus("saving");
          setSaveError(null);
        }
        try {
          const saved = await saveSketchProject(id, snapshot);
          result = saved;
          applySaved(saved, id, version);
        } catch (caught) {
          if (mountedRef.current && projectIdRef.current === id) {
            setSaveStatus("error");
            setSaveError(caught instanceof Error ? caught.message : "Failed to save sketch");
          }
          result = null;
        }
      });
      chainRef.current = task;
      return task.then(() => result);
    },
    [applySaved],
  );

  const scheduleSave = useCallback(() => {
    versionRef.current += 1;
    dirtyRef.current = true;
    const id = projectIdRef.current;
    if (!id) return;
    clearTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const snapshot = snapshotRef.current;
      void saveSnapshot(
        {
          title: snapshot.title,
          description: snapshot.description,
          workflow: snapshot.workflow,
          width: snapshot.width,
          height: snapshot.height,
          seed: snapshot.seed,
          strokes: snapshot.strokes,
        },
        id,
        versionRef.current,
      );
    }, SAVE_DEBOUNCE_MS);
  }, [clearTimer, saveSnapshot]);

  useEffect(() => {
    clearTimer();
    dirtyRef.current = false;
    versionRef.current = 0;
    setSaveError(null);
    setSaveStatus("idle");
    setError(null);
    if (!projectId) {
      setProject(null);
      setLatestGeneration(null);
      projectRef.current = null;
      setHistory(createSketchHistory());
      snapshotRef.current = {
        title: "",
        description: "",
        workflow: "dreamlite2",
        width: DEFAULT_SKETCH_WIDTH,
        height: DEFAULT_SKETCH_HEIGHT,
        seed: null,
        strokes: [],
      };
      setTitleState("");
      setDescriptionState("");
      setWorkflowState("dreamlite2");
      setWidthState(DEFAULT_SKETCH_WIDTH);
      setHeightState(DEFAULT_SKETCH_HEIGHT);
      setSeedState(null);
      setRevision(0);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setProject(null);
    setLatestGeneration(null);
    getSketchProjectDetail(projectId)
      .then((detail) => {
        if (cancelled) return;
        const loaded = detail.project;
        projectRef.current = loaded;
        snapshotRef.current = {
          title: loaded.title,
          description: loaded.description,
          workflow: loaded.workflow,
          width: loaded.width,
          height: loaded.height,
          seed: loaded.seed,
          strokes: loaded.strokes,
        };
        setProject(loaded);
        setLatestGeneration(detail.latest_generation);
        setHistory(createSketchHistory(loaded.strokes));
        setTitleState(loaded.title);
        setDescriptionState(loaded.description);
        setWorkflowState(loaded.workflow);
        setWidthState(loaded.width);
        setHeightState(loaded.height);
        setSeedState(loaded.seed);
        setRevision(loaded.revision);
        setError(null);
        setLoading(false);
      })
      .catch((caught) => {
        if (cancelled) return;
        setError(caught instanceof Error ? caught.message : "Failed to load sketch project");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clearTimer, projectId]);

  useEffect(() => {
    if (!projectId) return;
    const id = projectId;
    function persistOnLeave() {
      clearTimer();
      if (!dirtyRef.current) return;
      const snapshot = snapshotRef.current;
      void saveSketchProject(id, snapshot, { keepalive: true }).catch(() => undefined);
    }
    function handleVisibility() {
      if (document.visibilityState === "hidden") persistOnLeave();
    }
    window.addEventListener("pagehide", persistOnLeave);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("pagehide", persistOnLeave);
      document.removeEventListener("visibilitychange", handleVisibility);
      persistOnLeave();
    };
  }, [clearTimer, projectId]);

  const flushSave = useCallback(async (): Promise<SketchProject | null> => {
    clearTimer();
    const id = projectIdRef.current;
    if (!id) return null;
    if (!dirtyRef.current && projectRef.current) return projectRef.current;
    const snapshot = snapshotRef.current;
    return saveSnapshot(
      {
        title: snapshot.title,
        description: snapshot.description,
        workflow: snapshot.workflow,
        width: snapshot.width,
        height: snapshot.height,
        seed: snapshot.seed,
        strokes: snapshot.strokes,
      },
      id,
      versionRef.current,
    );
  }, [clearTimer, saveSnapshot]);

  const commitHistory = useCallback(
    (next: SketchHistory) => {
      setHistory(next);
      snapshotRef.current = { ...snapshotRef.current, strokes: next.present };
      scheduleSave();
    },
    [scheduleSave],
  );

  const addStroke = useCallback(
    (stroke: SketchStroke) => {
      commitHistory(addSketchStroke(history, stroke));
    },
    [commitHistory, history],
  );

  const undo = useCallback(() => {
    const next = undoSketch(history);
    if (next !== history) commitHistory(next);
  }, [commitHistory, history]);

  const redo = useCallback(() => {
    const next = redoSketch(history);
    if (next !== history) commitHistory(next);
  }, [commitHistory, history]);

  const clear = useCallback(() => {
    const next = clearSketch(history);
    if (next !== history) commitHistory(next);
  }, [commitHistory, history]);

  const setTitle = useCallback(
    (value: string) => {
      setTitleState(value);
      snapshotRef.current = { ...snapshotRef.current, title: value };
      scheduleSave();
    },
    [scheduleSave],
  );

  const setDescription = useCallback(
    (value: string) => {
      setDescriptionState(value);
      snapshotRef.current = { ...snapshotRef.current, description: value };
      scheduleSave();
    },
    [scheduleSave],
  );

  const setWorkflow = useCallback(
    (value: SketchWorkflowId) => {
      setWorkflowState(value);
      snapshotRef.current = { ...snapshotRef.current, workflow: value };
      scheduleSave();
    },
    [scheduleSave],
  );

  const setWidth = useCallback(
    (value: number) => {
      setWidthState(value);
      snapshotRef.current = { ...snapshotRef.current, width: value };
      scheduleSave();
    },
    [scheduleSave],
  );

  const setHeight = useCallback(
    (value: number) => {
      setHeightState(value);
      snapshotRef.current = { ...snapshotRef.current, height: value };
      scheduleSave();
    },
    [scheduleSave],
  );

  const setSeed = useCallback(
    (value: number | null) => {
      setSeedState(value);
      snapshotRef.current = { ...snapshotRef.current, seed: value };
      scheduleSave();
    },
    [scheduleSave],
  );

  const updateLatestGeneration = useCallback((generation: Generation | null) => {
    setLatestGeneration(generation);
  }, []);

  const hasUnsavedChanges = useCallback(() => dirtyRef.current, []);

  return {
    project,
    latestGeneration,
    strokes: history.present,
    history,
    title,
    description,
    workflow,
    width,
    height,
    seed,
    revision,
    loading,
    error,
    saveStatus,
    saveError,
    addStroke,
    undo,
    redo,
    clear,
    setTitle,
    setDescription,
    setWorkflow,
    setWidth,
    setHeight,
    setSeed,
    flushSave,
    updateLatestGeneration,
    hasUnsavedChanges,
  };
}

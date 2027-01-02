import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Icon } from "../components/Icon";
import { SelectMenu } from "../components/SelectMenu";
import { SketchCanvas } from "../components/SketchCanvas";
import { Topbar } from "../components/Topbar";
import { useAppChrome } from "../hooks/useAppChrome";
import { useLlmConfig } from "../hooks/useLlmConfig";
import { useWorkflows } from "../hooks/useWorkflows";
import {
  SKETCH_ASPECT_RATIOS,
  SKETCH_WORKFLOWS,
  type SketchAspectRatio,
  type SketchProjectSummary,
  type SketchWorkflowId,
} from "../../sketch/projects";
import {
  DEFAULT_SKETCH_VIEW,
  MAX_SKETCH_ZOOM,
  MIN_SKETCH_ZOOM,
  sketchHasInk,
  zoomSketchView,
  type SketchTool,
  type SketchView,
} from "../sketch";
import { useSketchGeneration } from "../sketch/useSketchGeneration";
import { useSketchProject } from "../sketch/useSketchProject";
import { useSketchProjects } from "../sketch/useSketchProjects";
import { useSketchPromptOptimizer } from "../sketch/useSketchPromptOptimizer";

const WORKFLOW_LABELS: Record<SketchWorkflowId, string> = {
  dreamlite2: "DreamLite2 Base",
  "dreamlite2-mobile": "DreamLite2 Mobile",
};



export function DrawPage() {
  useEffect(() => {
    document.title = "Art Studio — Draw";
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
  const llm = useLlmConfig();
  const workflowMap = useWorkflows();

  const projectsApi = useSketchProjects();
  const {
    bindFlush,
    projects,
    activeId,
    loading: projectsLoading,
    error: projectsError,
    busy: projectsBusy,
    selectProject,
    createProject,
    removeProject,
    touchProject,
  } = projectsApi;

  const projectApi = useSketchProject(activeId, touchProject);
  const generation = useSketchGeneration({
    projectId: activeId,
    readyProjectId: projectApi.project?.id ?? null,
    workflow: projectApi.workflow,
    description: projectApi.description,
    width: projectApi.width,
    height: projectApi.height,
    seed: projectApi.seed,
    strokes: projectApi.strokes,
    revision: projectApi.revision,
    latestGeneration: projectApi.latestGeneration,
    flushSave: projectApi.flushSave,
    onGenerationChange: projectApi.updateLatestGeneration,
  });
  const [optimizeDirection, setOptimizeDirection] = useState("");
  const optimizer = useSketchPromptOptimizer({
    projectId: activeId,
    description: projectApi.description,
    workflow: projectApi.workflow,
    strokes: projectApi.strokes,
    direction: optimizeDirection,
    aspectRatio: projectApi.aspectRatio,
  });

  const [tool, setTool] = useState<SketchTool>("pen");
  const [brushSize, setBrushSize] = useState(6);
  const [view, setView] = useState<SketchView>(DEFAULT_SKETCH_VIEW);
  const [seedText, setSeedText] = useState("");
  const [pendingDelete, setPendingDelete] = useState<SketchProjectSummary | null>(null);

  useEffect(() => {
    bindFlush(async () => {
      const saved = await projectApi.flushSave();
      return saved !== null;
    });
    return () => bindFlush(null);
  }, [bindFlush, projectApi.flushSave, activeId]);

  const hasInk = useMemo(() => sketchHasInk(projectApi.strokes), [projectApi.strokes]);

  useEffect(() => {
    setOptimizeDirection("");
  }, [activeId]);

  useEffect(() => {
    setView(DEFAULT_SKETCH_VIEW);
  }, [activeId, projectApi.width, projectApi.height]);

  useEffect(() => {
    setSeedText(projectApi.seed === null ? "" : String(projectApi.seed));
  }, [projectApi.project?.id, projectApi.seed]);
  const workflowOptions = SKETCH_WORKFLOWS.map((id) => ({
    value: id,
    label: workflowMap.get(id)?.name ?? WORKFLOW_LABELS[id],
  }));
  const aspectRatioOptions = SKETCH_ASPECT_RATIOS.map((ratio) => ({
    value: ratio.id,
    label: `${ratio.id} (${ratio.width} × ${ratio.height})`,
  }));
  const activeWorkflowLabel =
    workflowMap.get(projectApi.workflow)?.name ?? WORKFLOW_LABELS[projectApi.workflow];
  const isGenerating = generation.status === "queued" || generation.status === "running";
  const canGenerate =
    Boolean(projectApi.project) &&
    hasInk &&
    projectApi.description.trim().length > 0 &&
    !isGenerating;
  const resultImage = generation.result?.images?.[0] ?? null;

  function refresh() {
    refreshComfy();
    llm.reloadConfig();
  }

  return (
    <div className="app draw-page">
      <Topbar
        comfyStatus={comfyStatus}
        comfyError={comfyError}
        comfyPendingAction={pendingAction}
        onToggleComfy={toggleComfy}
        onRefresh={refresh}
        onShutdown={shutdownServer}
        shuttingDown={shuttingDown}
      />
      <main className="draw-layout">
        <aside className="draw-sidebar" aria-label="Sketch projects">
          <div className="draw-sidebar-head">
            <p className="overline">Realtime sketch</p>
            <button
              className="button button-primary button-small"
              type="button"
              disabled={projectsBusy || projectsLoading}
              onClick={() => void createProject()}
            >
              New
            </button>
          </div>
          {projectsError && (
            <p className="draw-error" role="alert">
              {projectsError}
            </p>
          )}
          {projectsLoading && <p className="draw-muted">Loading projects...</p>}
          {!projectsLoading && projects.length === 0 && (
            <p className="draw-muted">No sketch projects yet.</p>
          )}
          {!projectsLoading && projects.length > 0 && (
            <ul className="draw-project-list">
              {projects.map((project) => (
                <li
                  key={project.id}
                  className={`draw-project-item${project.id === activeId ? " is-active" : ""}`}
                >
                  <button
                    className="draw-project-open"
                    type="button"
                    aria-current={project.id === activeId ? "page" : undefined}
                    title={project.title || "Untitled sketch"}
                    onClick={() => void selectProject(project.id)}
                  >
                    <span className="draw-project-title">{project.title || "Untitled sketch"}</span>
                    <span className="draw-project-meta">
                      {WORKFLOW_LABELS[project.workflow] ?? project.workflow}
                    </span>
                  </button>
                  <button
                    className="draw-project-delete"
                    type="button"
                    aria-label={`Delete ${project.title || "Untitled sketch"}`}
                    title="Delete project"
                    disabled={projectsBusy}
                    onClick={() => setPendingDelete(project)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className="draw-workspace" aria-label="Sketch workspace">
          {!activeId && !projectsLoading && (
            <div className="draw-empty-state">
              <p className="overline">No project selected</p>
              <h2>Start a new sketch</h2>
              <p className="draw-muted">
                Create a sketch project to draw and generate images from your sketch.
              </p>
              <button
                className="button button-primary"
                type="button"
                disabled={projectsBusy}
                onClick={() => void createProject()}
              >
                New sketch
              </button>
            </div>
          )}
          {activeId && projectApi.loading && (
            <div className="draw-empty-state">
              <p className="draw-muted">Loading sketch...</p>
            </div>
          )}
          {activeId && !projectApi.loading && projectApi.error && (
            <div className="draw-empty-state">
              <p className="draw-error" role="alert">
                {projectApi.error}
              </p>
            </div>
          )}
          {activeId && !projectApi.loading && projectApi.project && (
            <>
              <div className="draw-canvas-toolbar">
                <div className="draw-tool-group" role="group" aria-label="Drawing tool">
                  <button
                    className={`draw-tool${tool === "pen" ? " is-active" : ""}`}
                    type="button"
                    aria-pressed={tool === "pen"}
                    onClick={() => setTool("pen")}
                  >
                    Pen
                  </button>
                  <button
                    className={`draw-tool${tool === "erase" ? " is-active" : ""}`}
                    type="button"
                    aria-pressed={tool === "erase"}
                    onClick={() => setTool("erase")}
                  >
                    Eraser
                  </button>
                  <button
                    className={`draw-tool${tool === "pan" ? " is-active" : ""}`}
                    type="button"
                    aria-pressed={tool === "pan"}
                    onClick={() => setTool("pan")}
                  >
                    Pan
                  </button>
                </div>
                <label
                  className="draw-brush"
                  title="Scroll on the canvas to resize the brush; Ctrl+scroll to zoom"
                >
                  <span>Brush</span>
                  <input
                    type="range"
                    min={1}
                    max={64}
                    step={1}
                    value={brushSize}
                    onChange={(event) => setBrushSize(Number(event.target.value))}
                  />
                  <span className="draw-brush-value">{brushSize}</span>
                </label>
                <div className="draw-zoom-group" role="group" aria-label="Canvas zoom">
                  <button
                    className="draw-tool"
                    type="button"
                    aria-label="Zoom out"
                    disabled={view.zoom <= MIN_SKETCH_ZOOM}
                    onClick={() =>
                      setView((current) => zoomSketchView(current, current.zoom / 1.25))
                    }
                  >
                    −
                  </button>
                  <span className="draw-zoom-value">{Math.round(view.zoom * 100)}%</span>
                  <button
                    className="draw-tool"
                    type="button"
                    aria-label="Zoom in"
                    disabled={view.zoom >= MAX_SKETCH_ZOOM}
                    onClick={() =>
                      setView((current) => zoomSketchView(current, current.zoom * 1.25))
                    }
                  >
                    +
                  </button>
                  <button
                    className="button button-secondary button-small"
                    type="button"
                    disabled={view.zoom === 1 && view.panX === 0 && view.panY === 0}
                    onClick={() => setView(DEFAULT_SKETCH_VIEW)}
                  >
                    Reset view
                  </button>
                </div>
                <div className="draw-history-group">
                  <button
                    className="button button-secondary button-small"
                    type="button"
                    disabled={projectApi.history.past.length === 0}
                    onClick={projectApi.undo}
                  >
                    Undo
                  </button>
                  <button
                    className="button button-secondary button-small"
                    type="button"
                    disabled={projectApi.history.future.length === 0}
                    onClick={projectApi.redo}
                  >
                    Redo
                  </button>
                  <button
                    className="button button-secondary button-small"
                    type="button"
                    disabled={projectApi.strokes.length === 0}
                    onClick={projectApi.clear}
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="draw-canvas-wrap">
                <SketchCanvas
                  strokes={projectApi.strokes}
                  tool={tool}
                  brushSize={brushSize}
                  width={projectApi.width}
                  height={projectApi.height}
                  view={view}
                  onStroke={projectApi.addStroke}
                  onViewChange={setView}
                  onBrushSizeChange={setBrushSize}
                />
              </div>

              <div className="draw-generate-bar">
                <label className="draw-auto-toggle">
                  <input
                    type="checkbox"
                    checked={generation.auto}
                    onChange={(event) => generation.setAuto(event.target.checked)}
                  />
                  <span>Auto Generate</span>
                </label>
                <div className="draw-save-state" role="status" aria-live="polite">
                  {projectApi.saveStatus === "saving" && "Saving..."}
                  {projectApi.saveStatus === "saved" && "Saved"}
                  {projectApi.saveStatus === "error" && (
                    <span className="draw-error">{projectApi.saveError ?? "Save failed"}</span>
                  )}
                </div>
                <button
                  className="button button-primary"
                  type="button"
                  disabled={!canGenerate}
                  onClick={generation.generateNow}
                >
                  Generate now
                </button>
              </div>
            </>
          )}
        </section>

        <aside className="draw-panel" aria-label="Prompt and result">
          {projectApi.project ? (
            <>
              <div className="draw-panel-section draw-result">
                <div className="draw-result-head">
                  <p className="overline">Latest result</p>
                  {isGenerating && (
                    <span className="draw-generation-status" role="status" aria-live="polite">
                      {generation.status === "queued" && "Queued for generation..."}
                      {generation.status === "running" &&
                        (generation.progress
                          ? `Generating... ${Math.round(generation.progress.percent)}%`
                          : "Generating...")}
                    </span>
                  )}
                  {generation.isStale && !isGenerating && (
                    <span className="draw-stale">Sketch changed</span>
                  )}
                </div>
                {resultImage && (
                  <img
                    className="draw-result-image"
                    src={resultImage.url}
                    alt="Generated from sketch"
                  />
                )}
                {resultImage && generation.result && (
                  <p className="draw-result-meta">
                    {activeWorkflowLabel} · seed {generation.result.seed}
                  </p>
                )}
                {!resultImage && !isGenerating && !generation.error && (
                  <p className="draw-muted">
                    Draw a sketch and add a description to generate an image.
                  </p>
                )}
                {!resultImage && isGenerating && (
                  <p className="draw-muted">Waiting for the first image...</p>
                )}
              </div>
              <div className="draw-panel-section">
                <label className="draw-field">
                  <span>Project title</span>
                  <input
                    type="text"
                    value={projectApi.title}
                    maxLength={120}
                    placeholder="Untitled sketch"
                    onChange={(event) => projectApi.setTitle(event.target.value)}
                  />
                </label>
                <div className="draw-field">
                  <span>Aspect ratio</span>
                  <SelectMenu
                    className="draw-workflow-trigger"
                    ariaLabel="Aspect ratio"
                    value={projectApi.aspectRatio}
                    options={aspectRatioOptions}
                    maxWidth={320}
                    onChange={(value) => projectApi.setAspectRatio(value as SketchAspectRatio)}
                  />
                </div>
                <p className="draw-hint">
                  Output size: {projectApi.width} × {projectApi.height}. DreamLite2 snaps edits to
                  the nearest supported size bucket.
                </p>
                <label className="draw-field">
                  <span>Description</span>
                  <textarea
                    rows={5}
                    value={projectApi.description}
                    maxLength={9000}
                    placeholder="Describe the scene, style, colors and lighting..."
                    onChange={(event) => projectApi.setDescription(event.target.value)}
                  />
                </label>
                <label className="draw-field">
                  <span>Optimization direction (optional)</span>
                  <input
                    type="text"
                    value={optimizeDirection}
                    maxLength={2000}
                    placeholder="Hints for the LLM, e.g. warm sunset lighting, photorealistic"
                    onChange={(event) => setOptimizeDirection(event.target.value)}
                  />
                </label>
                <div className="draw-optimize-row">
                  <button
                    className="button button-secondary button-small"
                    type="button"
                    disabled={
                      optimizer.status === "loading" || !projectApi.description.trim() || !hasInk
                    }
                    onClick={optimizer.optimize}
                  >
                    {optimizer.status === "loading" ? "Optimizing..." : "Optimize with LLM"}
                  </button>
                  {llm.config && !llm.config.configured && (
                    <Link className="draw-link" to="/settings">
                      Configure LLM
                    </Link>
                  )}
                </div>
                {optimizer.status === "error" && optimizer.error && (
                  <p className="draw-error" role="alert">
                    {optimizer.error}
                  </p>
                )}
                {optimizer.suggestion && (
                  <div className="draw-suggestion">
                    <p className="overline">Optimized prompt</p>
                    <p className="draw-suggestion-text">{optimizer.suggestion}</p>
                    <div className="draw-suggestion-actions">
                      <button
                        className="button button-primary button-small"
                        type="button"
                        onClick={() => {
                          const next = optimizer.suggestion;
                          optimizer.cancel();
                          if (next) projectApi.setDescription(next);
                        }}
                      >
                        Use
                      </button>
                      <button
                        className="button button-secondary button-small"
                        type="button"
                        onClick={optimizer.cancel}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="draw-panel-section">
                <div className="draw-field">
                  <span>Workflow</span>
                  <SelectMenu
                    className="draw-workflow-trigger"
                    ariaLabel="Sketch workflow"
                    value={projectApi.workflow}
                    options={workflowOptions}
                    maxWidth={320}
                    onChange={projectApi.setWorkflow}
                  />
                </div>
                <div className="draw-field">
                  <span>Seed</span>
                  <div className="draw-seed-row">
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="Seed"
                      value={seedText}
                      placeholder="Random"
                      onChange={(event) => {
                        const raw = event.target.value;
                        setSeedText(raw);
                        const trimmed = raw.trim();
                        if (trimmed === "") {
                          projectApi.setSeed(null);
                          return;
                        }
                        const value = Number(trimmed);
                        if (
                          Number.isInteger(value) &&
                          value >= 0 &&
                          value <= Number.MAX_SAFE_INTEGER
                        ) {
                          projectApi.setSeed(value);
                        }
                      }}
                      onBlur={() =>
                        setSeedText(projectApi.seed === null ? "" : String(projectApi.seed))
                      }
                    />
                    <button
                      className="draw-seed-random"
                      type="button"
                      aria-label="Randomize seed"
                      title="Randomize seed"
                      onClick={() => {
                        const next = Math.floor(Math.random() * 0x100000000);
                        setSeedText(String(next));
                        projectApi.setSeed(next);
                      }}
                    >
                      <Icon name="refresh" size={15} />
                    </button>
                  </div>
                </div>
                <p className="draw-hint">Leave seed blank to pick a random seed for each run.</p>
                {generation.error && (
                  <p className="draw-error" role="alert">
                    {generation.error}
                  </p>
                )}
              </div>

            </>
          ) : (
            <div className="draw-panel-section">
              <p className="draw-muted">Select or create a sketch project to start drawing.</p>
            </div>
          )}
        </aside>
      </main>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete sketch project?"
        description={
          pendingDelete
            ? `Delete "${pendingDelete.title || "Untitled sketch"}"? Its sketch strokes and sketch generation records will be removed.`
            : ""
        }
        busy={projectsBusy}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const target = pendingDelete;
          if (!target) return;
          void removeProject(target.id).then(() => setPendingDelete(null));
        }}
      />
    </div>
  );
}

import { useEffect, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ErrorDialog } from "../components/ErrorDialog";
import { Hero } from "../components/Hero";
import { HistorySection } from "../components/HistorySection";
import { Lightbox, type LightboxItem } from "../components/Lightbox";
import { Topbar } from "../components/Topbar";
import { fallbackWorkflowName } from "../generation";
import { useAppChrome } from "../hooks/useAppChrome";
import { useGenerations } from "../hooks/useGenerations";
import { useWorkflows } from "../hooks/useWorkflows";
import type { WorkflowOption } from "../types";

export function HistoryPage() {
  useEffect(() => {
    document.title = "Art Studio — Generation History";
  }, []);

  const workflowMap = useWorkflows();
  const [workflowFilter, setWorkflowFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [discoveredWorkflows, setDiscoveredWorkflows] = useState<Map<string, WorkflowOption>>(
    () => new Map(),
  );
  const {
    generations,
    total,
    totalPages,
    page,
    setPage,
    loaded,
    error,
    refresh: refreshGenerations,
    remove,
  } = useGenerations({ workflow: workflowFilter, date: dateFilter, status: statusFilter });
  const {
    comfyStatus,
    comfyError,
    pendingAction,
    toggleComfy,
    imageVersion,
    refreshComfy,
    shuttingDown,
    shutdownServer,
  } = useAppChrome();
  const [preview, setPreview] = useState<{ generationId: string; filename: string } | null>(null);
  const [errorViewId, setErrorViewId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setDiscoveredWorkflows((current) => {
      let next: Map<string, WorkflowOption> | null = null;
      for (const generation of generations) {
        const id = generation.workflow;
        if (workflowMap.has(id) || current.has(id)) continue;
        if (!next) next = new Map(current);
        next.set(id, { id, name: fallbackWorkflowName(id), tags: [] });
      }
      if (
        workflowFilter !== "all" &&
        !workflowMap.has(workflowFilter) &&
        !current.has(workflowFilter) &&
        !next?.has(workflowFilter)
      ) {
        if (!next) next = new Map(current);
        next.set(workflowFilter, {
          id: workflowFilter,
          name: fallbackWorkflowName(workflowFilter),
          tags: [],
        });
      }
      return next ?? current;
    });
  }, [generations, workflowMap, workflowFilter]);

  const workflowOptions: WorkflowOption[] = Array.from(workflowMap.values()).map((workflow) => ({
    id: workflow.id,
    name: workflow.name,
    tags: workflow.tags,
  }));
  for (const workflow of discoveredWorkflows.values()) {
    if (!workflowMap.has(workflow.id)) workflowOptions.push(workflow);
  }

  const filtered = workflowFilter !== "all" || dateFilter !== "" || statusFilter !== "all";
  const displayGenerations =
    imageVersion === 0
      ? generations
      : generations.map((generation) => ({
          ...generation,
          images: generation.images.map((image) => ({
            ...image,
            url: `${image.url}${image.url.includes("?") ? "&" : "?"}v=${imageVersion}`,
          })),
        }));
  const workflowName = (id: string) =>
    workflowMap.get(id)?.name ?? discoveredWorkflows.get(id)?.name ?? fallbackWorkflowName(id);
  const workflowTags = (id: string) => workflowMap.get(id)?.tags ?? [];
  const previewGeneration = preview
    ? displayGenerations.find((generation) => generation.id === preview.generationId)
    : undefined;
  const lightboxItems: LightboxItem[] = previewGeneration
    ? previewGeneration.images.map((image, index) => ({
        url: image.url,
        filename: image.filename,
        generation: previewGeneration,
        workflowName: workflowName(previewGeneration.workflow),
        tags: workflowTags(previewGeneration.workflow),
        seed: image.seed ?? previewGeneration.seed + index,
        supportsMask: workflowMap.get(previewGeneration.workflow)?.supports_mask ?? false,
      }))
    : [];
  const lightboxIndex = preview
    ? lightboxItems.findIndex((item) => item.filename === preview.filename)
    : -1;
  const errorViewGeneration = errorViewId
    ? generations.find((generation) => generation.id === errorViewId)
    : undefined;

  const generationWord = total === 1 ? "generation" : "generations";
  const baseSummary = filtered
    ? `${total} matching ${generationWord}`
    : `${total} ${generationWord} in the local archive`;
  const summary = !loaded
    ? "Loading your archive..."
    : error
      ? "Unable to reach the server. Retrying..."
      : total === 0
        ? filtered
          ? "No matching generations"
          : "No generations yet"
        : baseSummary;

  function clearSelection() {
    setSelectedIds(new Set());
    setDeleteError(null);
  }

  function changeWorkflowFilter(value: string) {
    setWorkflowFilter(value);
    setPage(1);
    clearSelection();
  }

  function changeDateFilter(value: string) {
    setDateFilter(value);
    setPage(1);
    clearSelection();
  }

  function changeStatusFilter(value: string) {
    setStatusFilter(value);
    setPage(1);
    clearSelection();
  }

  function clearFilters() {
    setWorkflowFilter("all");
    setDateFilter("");
    setStatusFilter("all");
    setPage(1);
    clearSelection();
  }

  function changePage(nextPage: number) {
    setPage(nextPage);
    clearSelection();
  }

  function toggleSelect(generationId: string, selected: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (selected) next.add(generationId);
      else next.delete(generationId);
      return next;
    });
    setDeleteError(null);
  }

  function toggleSelectAll(selected: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const generation of generations) {
        if (selected) next.add(generation.id);
        else next.delete(generation.id);
      }
      return next;
    });
    setDeleteError(null);
  }

  async function deleteSelected() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await remove(ids);
      setSelectedIds(new Set());
      setDeleteConfirmOpen(false);
      if (preview && ids.includes(preview.generationId)) setPreview(null);
      if (errorViewId && ids.includes(errorViewId)) setErrorViewId(null);
    } catch (caught) {
      setDeleteError(caught instanceof Error ? caught.message : "Failed to delete generations");
      setDeleteConfirmOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <div className="app">
        <Topbar
          comfyStatus={comfyStatus}
          comfyError={comfyError}
          comfyPendingAction={pendingAction}
          onToggleComfy={toggleComfy}
          onRefresh={() => {
            refreshGenerations();
            refreshComfy();
          }}
          onShutdown={shutdownServer}
          shuttingDown={shuttingDown}
        />
        <main className="workspace">
          <Hero summary={summary} />
          <HistorySection
            generations={displayGenerations}
            workflows={workflowOptions}
            total={total}
            loaded={loaded}
            loadError={error}
            workflowFilter={workflowFilter}
            dateFilter={dateFilter}
            statusFilter={statusFilter}
            filtered={filtered}
            page={page}
            totalPages={totalPages}
            selectedIds={selectedIds}
            deleting={deleting}
            deleteError={deleteError}
            workflowName={workflowName}
            onWorkflowFilterChange={changeWorkflowFilter}
            onDateFilterChange={changeDateFilter}
            onStatusFilterChange={changeStatusFilter}
            onClearFilters={clearFilters}
            onClearSelection={clearSelection}
            onPageChange={changePage}
            onToggleSelect={toggleSelect}
            onToggleSelectAll={toggleSelectAll}
            onDeleteSelected={() => setDeleteConfirmOpen(true)}
            onOpenImage={(generationId, filename) => setPreview({ generationId, filename })}
            onShowError={(generationId) => setErrorViewId(generationId)}
          />
        </main>
      </div>
      <ErrorDialog
        generation={errorViewGeneration ?? null}
        workflowName={errorViewGeneration ? workflowName(errorViewGeneration.workflow) : ""}
        onClose={() => setErrorViewId(null)}
      />
      <ConfirmDialog
        open={deleteConfirmOpen && selectedIds.size > 0}
        title={`Delete ${selectedIds.size === 1 ? "1 generation" : `${selectedIds.size} generations`}?`}
        description={`This permanently removes ${selectedIds.size === 1 ? "this generation" : `these ${selectedIds.size} generations`} from the local archive. This cannot be undone.`}
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={deleteSelected}
        onCancel={() => setDeleteConfirmOpen(false)}
      />
      <Lightbox
        items={lightboxItems}
        index={lightboxIndex}
        onClose={() => setPreview(null)}
        onIndexChange={(index) => {
          const item = lightboxItems[index];
          if (item) setPreview({ generationId: item.generation.id, filename: item.filename });
        }}
        onGenerated={refreshGenerations}
      />
    </>
  );
}

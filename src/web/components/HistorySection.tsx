import { useEffect, useRef } from "react";
import { HISTORY_PAGE_SIZE } from "../hooks/useGenerations";
import type { Generation, WorkflowOption } from "../types";
import { DateFilter } from "./DateFilter";
import { HistoryCard } from "./HistoryCard";
import { Icon } from "./Icon";
import { Pagination } from "./Pagination";
import { SelectionDock } from "./SelectionDock";
import { StatusFilter } from "./StatusFilter";
import { WorkflowFilter } from "./WorkflowFilter";

export interface HistorySectionProps {
  generations: Generation[];
  workflows: WorkflowOption[];
  total: number;
  loaded: boolean;
  loadError: boolean;
  workflowFilter: string;
  dateFilter: string;
  statusFilter: string;
  filtered: boolean;
  page: number;
  totalPages: number;
  selectedIds: Set<string>;
  deleting: boolean;
  deleteError: string | null;
  workflowName: (id: string) => string;
  onWorkflowFilterChange: (value: string) => void;
  onDateFilterChange: (value: string) => void;
  onStatusFilterChange: (value: string) => void;
  onClearFilters: () => void;
  onClearSelection: () => void;
  onPageChange: (page: number) => void;
  onToggleSelect: (generationId: string, selected: boolean) => void;
  onToggleSelectAll: (selected: boolean) => void;
  onDeleteSelected: () => void;
  onOpenImage: (generationId: string, filename: string) => void;
  onShowError: (generationId: string) => void;
}

const SKELETON_CARDS = [0, 1, 2, 3, 4, 5];

export function HistorySection({
  generations,
  workflows,
  total,
  loaded,
  loadError,
  workflowFilter,
  dateFilter,
  statusFilter,
  filtered,
  page,
  totalPages,
  selectedIds,
  deleting,
  deleteError,
  workflowName,
  onWorkflowFilterChange,
  onDateFilterChange,
  onStatusFilterChange,
  onClearFilters,
  onClearSelection,
  onPageChange,
  onToggleSelect,
  onToggleSelectAll,
  onDeleteSelected,
  onOpenImage,
  onShowError,
}: HistorySectionProps) {
  const allSelected =
    generations.length > 0 && generations.every((generation) => selectedIds.has(generation.id));
  const someSelected = generations.some((generation) => selectedIds.has(generation.id));
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected && !allSelected;
    }
  }, [someSelected, allSelected]);
  const rangeStart = total > 0 ? (page - 1) * HISTORY_PAGE_SIZE + 1 : 0;
  const rangeEnd = total > 0 ? rangeStart + generations.length - 1 : 0;
  const rangeText = !loaded
    ? "Loading..."
    : total > 0
      ? `Showing ${rangeStart}–${rangeEnd} of ${total}`
      : "No results";
  const showSkeleton = !loaded && generations.length === 0;
  const showLoadError = loadError && generations.length === 0;
  const showEmpty = loaded && !showLoadError && generations.length === 0;

  return (
    <section
      aria-label="Generation history"
      className={`history-section${selectedIds.size > 0 ? " has-selection" : ""}`}
    >
      <div className="history-layout">
        <aside className="history-sidebar" aria-label="History filters">
          <WorkflowFilter
            workflows={workflows}
            value={workflowFilter}
            onChange={onWorkflowFilterChange}
          />
          <DateFilter value={dateFilter} onChange={onDateFilterChange} />
          <StatusFilter value={statusFilter} onChange={onStatusFilterChange} />
        </aside>

        <div className="history-content">
          <div className="content-bar">
            <p className="result-range" aria-live="polite">
              {rangeText}
            </p>
            <label className="select-page">
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allSelected}
                disabled={generations.length === 0 || showSkeleton}
                aria-controls="history-list"
                onChange={(event) =>
                  onToggleSelectAll((event.target as HTMLInputElement).checked)
                }
              />
              <span>Select page</span>
            </label>
          </div>

          {deleteError && (
            <div className="inline-alert inline-alert-danger" role="alert">
              {deleteError}
            </div>
          )}
          {loadError && generations.length > 0 && (
            <div className="inline-alert" role="status">
              Can&apos;t reach the server. Showing the last loaded results and retrying...
            </div>
          )}

          {showSkeleton && (
            <div className="history-grid" aria-hidden="true">
              {SKELETON_CARDS.map((index) => (
                <div key={index} className="card skeleton-card">
                  <div className="skeleton-media skeleton-block"></div>
                  <div className="skeleton-body">
                    <div className="skeleton-line skeleton-line-short skeleton-block"></div>
                    <div className="skeleton-line skeleton-block"></div>
                    <div className="skeleton-line skeleton-line-medium skeleton-block"></div>
                    <div className="skeleton-line skeleton-line-short skeleton-block"></div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {showLoadError && (
            <div className="empty-state" role="alert">
              <span className="empty-state-icon">
                <Icon name="refresh" size={24} />
              </span>
              <strong>Can&apos;t reach Art Studio</strong>
              <span>The local server is not responding. We&apos;ll keep retrying automatically.</span>
            </div>
          )}

          {!showSkeleton && !showLoadError && (
            <>
              <div id="history-list" className="history-grid" hidden={generations.length === 0}>
                {generations.map((generation) => (
                  <HistoryCard
                    key={generation.id}
                    generation={generation}
                    workflowName={workflowName(generation.workflow)}
                    selected={selectedIds.has(generation.id)}
                    onSelectChange={onToggleSelect}
                    onOpenImage={onOpenImage}
                    onShowError={onShowError}
                  />
                ))}
              </div>

              {showEmpty && (
                <div id="empty-state" className="empty-state">
                  <span className="empty-state-icon">
                    <Icon name={filtered ? "sliders" : "image"} size={24} />
                  </span>
                  <strong>
                    {filtered ? "No generations match these filters" : "Your archive is empty"}
                  </strong>
                  <span>
                    {filtered
                      ? "Try a different workflow, status or date, or clear the filters to see everything."
                      : "New images and videos will appear here as soon as they are generated."}
                  </span>
                  {filtered && (
                    <button className="button button-secondary button-small" type="button" onClick={onClearFilters}>
                      Clear filters
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {totalPages > 1 && (
            <Pagination page={page} totalPages={totalPages} onPageChange={onPageChange} />
          )}
        </div>
      </div>

      {selectedIds.size > 0 && (
        <SelectionDock
          count={selectedIds.size}
          deleting={deleting}
          onClear={onClearSelection}
          onDelete={onDeleteSelected}
        />
      )}
    </section>
  );
}

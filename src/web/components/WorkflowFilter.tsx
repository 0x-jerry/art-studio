import { useEffect, useRef } from "react";
import type { WorkflowOption } from "../types";
import { Icon } from "./Icon";

export interface WorkflowFilterProps {
  workflows: WorkflowOption[];
  value: string;
  onChange: (value: string) => void;
}

function swatchFor(id: string): string {
  if (id === "all") return "all";
  if (id.startsWith("qwen")) return "qwen";
  if (id.startsWith("ideogram")) return "ideogram";
  if (id.startsWith("flux")) return "flux";
  if (id.startsWith("wan")) return "wan";
  if (id.startsWith("z-image")) return "zimage";
  return "other";
}

export function WorkflowFilter({ workflows, value, onChange }: WorkflowFilterProps) {
  const listRef = useRef<HTMLUListElement | null>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || list.scrollWidth <= list.clientWidth) return;
      const raw = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      const unit =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? list.clientWidth : 1;
      if (raw === 0) return;
      const before = list.scrollLeft;
      list.scrollLeft = before + raw * unit;
      if (list.scrollLeft !== before) event.preventDefault();
    };
    list.addEventListener("wheel", onWheel, { passive: false });
    return () => list.removeEventListener("wheel", onWheel);
  }, []);

  const options: WorkflowOption[] = [{ id: "all", name: "All workflows", tags: [] }, ...workflows];
  return (
    <section className="filter-panel workflow-filter" aria-labelledby="workflow-filter-title">
      <div className="filter-heading-row">
        <h3 id="workflow-filter-title" className="filter-heading">
          Workflow
        </h3>
        <span className="filter-count">{workflows.length}</span>
      </div>
      <ul ref={listRef} className="workflow-filter-list">
        {options.map((workflow) => {
          const active = value === workflow.id;
          return (
            <li key={workflow.id}>
              <button
                className={`workflow-option${active ? " active" : ""}`}
                type="button"
                aria-pressed={active}
                onClick={() => onChange(workflow.id)}
              >
                <span
                  className="workflow-swatch"
                  data-swatch={swatchFor(workflow.id)}
                  aria-hidden="true"
                ></span>
                <span className="workflow-option-text">
                  <span className="workflow-option-name">{workflow.name}</span>
                  {workflow.tags.length > 0 && (
                    <span className="workflow-option-tags">{workflow.tags.join(" · ")}</span>
                  )}
                </span>
                {active && <Icon name="check" size={14} />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

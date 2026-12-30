import { useEffect, useState } from "react";
import type { Workflow } from "../types";

export function useWorkflows(): Map<string, Workflow> {
  const [workflowMap, setWorkflowMap] = useState<Map<string, Workflow>>(new Map());

  useEffect(() => {
    let cancelled = false;
    fetch("/api/workflows")
      .then((response) => {
        if (!response.ok) throw new Error("Request failed");
        return response.json();
      })
      .then((data: { workflows?: Workflow[] }) => {
        if (cancelled) return;
        setWorkflowMap(new Map((data.workflows ?? []).map((workflow) => [workflow.id, workflow])));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  return workflowMap;
}

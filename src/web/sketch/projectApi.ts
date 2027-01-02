import type {
  SketchAspectRatio,
  SketchProject,
  SketchProjectDetail,
  SketchProjectSummary,
  SketchStroke,
  SketchWorkflowId,
} from "../../sketch/projects";

async function readError(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return typeof data?.error === "string" ? data.error : fallback;
}

export async function listSketchProjects(): Promise<SketchProjectSummary[]> {
  const response = await fetch("/api/sketch/projects", { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response, "Failed to load sketch projects"));
  const data = (await response.json()) as { projects?: SketchProjectSummary[] };
  return Array.isArray(data.projects) ? data.projects : [];
}

export async function createSketchProject(): Promise<SketchProject> {
  const response = await fetch("/api/sketch/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!response.ok) throw new Error(await readError(response, "Failed to create sketch project"));
  return (await response.json()) as SketchProject;
}

export async function getSketchProjectDetail(id: string): Promise<SketchProjectDetail> {
  const response = await fetch(`/api/sketch/projects/${encodeURIComponent(id)}`, {
    cache: "no-store",
  });
  if (!response.ok) throw new Error(await readError(response, "Failed to load sketch project"));
  return (await response.json()) as SketchProjectDetail;
}

export async function saveSketchProject(
  id: string,
  input: {
    title: string;
    description: string;
    workflow: SketchWorkflowId;
    aspect_ratio: SketchAspectRatio;
    seed: number | null;
    strokes: SketchStroke[];
  },
  options: { keepalive?: boolean } = {},
): Promise<SketchProject> {
  const response = await fetch(`/api/sketch/projects/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    keepalive: options.keepalive,
  });
  if (!response.ok) throw new Error(await readError(response, "Failed to save sketch project"));
  return (await response.json()) as SketchProject;
}

export async function deleteSketchProject(id: string): Promise<void> {
  const response = await fetch(`/api/sketch/projects/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(await readError(response, "Failed to delete sketch project"));
  }
}

export function toProjectSummary(project: SketchProject): SketchProjectSummary {
  const { strokes: _strokes, ...summary } = project;
  return summary;
}

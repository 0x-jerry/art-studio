import type { ComfyImage } from "../comfyui/client";
import { isVideoFilename } from "../media";
import { db } from "./client";
import type {
  Generation,
  GenerationParams,
  GenerationRow,
  GenerationStatus,
  StoredGenerationImage,
} from "./types";

type GenerationTable = "generations" | "sketch_generations";

export type GenerationCreateInput = {
  id: string;
  workflow: string;
  prompt: string;
  negativePrompt: string;
  params: GenerationParams;
  seed: number;
  projectId?: string;
  projectRevision?: number;
};

export interface GenerationStore {
  createGeneration(input: GenerationCreateInput): Generation;
  getGeneration(id: string): Generation | undefined;
  setGenerationPromptId(id: string, promptId: string): void;
  markGenerationStarted(id: string): void;
  updateGenerationProgress(
    id: string,
    value: number,
    max: number,
    node: string | null,
  ): void;
  appendGenerationImages(id: string, images: StoredGenerationImage[]): void;
  completeGeneration(
    id: string,
    images: StoredGenerationImage[],
    timing?: { startedAt?: string | null; completedAt?: string | null },
  ): void;
  failGeneration(id: string, error: string): void;
}

function imageUrl(image: ComfyImage): string {
  const endpoint = isVideoFilename(image.filename) ? "/api/video" : "/api/image";
  return `${endpoint}?${new URLSearchParams({
    filename: image.filename,
  })}`;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function toGeneration(row: GenerationRow): Generation {
  const params = parseJson<GenerationParams>(row.params, {
    width: 0,
    height: 0,
    steps: 0,
    batch_size: 1,
    filename_prefix: "",
  });
  const rawImages = parseJson<StoredGenerationImage[]>(row.images, []);
  const percent =
    row.status === "completed"
      ? 100
      : row.progress_max > 0
        ? Math.min(100, Math.round((row.progress_value / row.progress_max) * 1000) / 10)
        : 0;

  return {
    id: row.id,
    prompt_id: row.prompt_id,
    ...(row.project_id ? { project_id: row.project_id } : {}),
    ...(typeof row.project_revision === "number"
      ? { project_revision: row.project_revision }
      : {}),
    workflow: row.workflow,
    prompt: row.prompt,
    negative_prompt: row.negative_prompt,
    params,
    status: row.status,
    progress: {
      value: row.progress_value,
      max: row.progress_max,
      node: row.progress_node,
      percent,
    },
    seed: row.seed,
    images: rawImages.map((image) => ({ ...image, url: imageUrl(image) })),
    error: row.error,
    created_at: row.created_at,
    started_at: row.started_at,
    completed_at: row.completed_at,
    updated_at: row.updated_at,
  };
}

export function createGenerationStore(table: GenerationTable): GenerationStore {
  const isSketch = table === "sketch_generations";

  function getGeneration(id: string): Generation | undefined {
    const row = db.query(`SELECT * FROM ${table} WHERE id = ?`).get(id) as GenerationRow | null;
    return row ? toGeneration(row) : undefined;
  }

  function createGeneration(input: GenerationCreateInput): Generation {
    const now = new Date().toISOString();
    if (isSketch) {
      if (!input.projectId || typeof input.projectRevision !== "number") {
        throw new Error("Sketch generation requires project metadata");
      }
      db.query(
        `INSERT INTO sketch_generations
          (id, prompt_id, project_id, project_revision, workflow, prompt, negative_prompt, params,
           status, progress_value, progress_max, progress_node, seed, images, error,
           created_at, started_at, completed_at, updated_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 'queued', 0, 0, NULL, ?, '[]', NULL, ?, NULL, NULL, ?)`,
      ).run(
        input.id,
        input.projectId,
        input.projectRevision,
        input.workflow,
        input.prompt,
        input.negativePrompt,
        JSON.stringify(input.params),
        input.seed,
        now,
        now,
      );
    } else {
      db.query(
        `INSERT INTO generations
          (id, prompt_id, workflow, prompt, negative_prompt, params, status,
           progress_value, progress_max, progress_node, seed, images, error,
           created_at, started_at, completed_at, updated_at)
         VALUES (?, NULL, ?, ?, ?, ?, 'queued', 0, 0, NULL, ?, '[]', NULL, ?, NULL, NULL, ?)`,
      ).run(
        input.id,
        input.workflow,
        input.prompt,
        input.negativePrompt,
        JSON.stringify(input.params),
        input.seed,
        now,
        now,
      );
    }
    return getGeneration(input.id)!;
  }

  function setGenerationPromptId(id: string, promptId: string): void {
    const now = new Date().toISOString();
    db.query(
      `UPDATE ${table}
       SET prompt_id = ?, updated_at = ?
       WHERE id = ? AND status IN ('queued', 'running')`,
    ).run(promptId, now, id);
  }

  function markGenerationStarted(id: string): void {
    const now = new Date().toISOString();
    db.query(
      `UPDATE ${table}
       SET status = 'running', started_at = COALESCE(started_at, ?), updated_at = ?
       WHERE id = ? AND status = 'queued'`,
    ).run(now, now, id);
  }

  function updateGenerationProgress(
    id: string,
    value: number,
    max: number,
    node: string | null,
  ): void {
    const now = new Date().toISOString();
    db.query(
      `UPDATE ${table}
       SET status = 'running', started_at = COALESCE(started_at, ?), progress_value = ?, progress_max = ?, progress_node = ?, updated_at = ?
       WHERE id = ? AND status IN ('queued', 'running')`,
    ).run(now, value, max, node, now, id);
  }

  function appendGenerationImages(id: string, images: StoredGenerationImage[]): void {
    if (images.length === 0) return;
    const row = db
      .query(`SELECT images FROM ${table} WHERE id = ? AND status IN ('queued', 'running')`)
      .get(id) as { images: string } | null;
    if (!row) return;
    const current = parseJson<StoredGenerationImage[]>(row.images, []);
    const now = new Date().toISOString();
    db.query(
      `UPDATE ${table}
       SET images = ?, updated_at = ?
       WHERE id = ? AND status IN ('queued', 'running')`,
    ).run(JSON.stringify([...current, ...images]), now, id);
  }

  function completeGeneration(
    id: string,
    images: StoredGenerationImage[],
    timing: { startedAt?: string | null; completedAt?: string | null } = {},
  ): void {
    const now = new Date().toISOString();
    db.query(
      `UPDATE ${table}
       SET status = 'completed', images = ?, error = NULL,
           started_at = COALESCE(?, started_at), completed_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      JSON.stringify(images),
      timing.startedAt ?? null,
      timing.completedAt ?? now,
      now,
      id,
    );
  }

  function failGeneration(id: string, error: string): void {
    const now = new Date().toISOString();
    db.query(
      `UPDATE ${table}
       SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(error.slice(0, 4000), now, now, id);
  }

  return {
    createGeneration,
    getGeneration,
    setGenerationPromptId,
    markGenerationStarted,
    updateGenerationProgress,
    appendGenerationImages,
    completeGeneration,
    failGeneration,
  };
}

export type { GenerationStatus };

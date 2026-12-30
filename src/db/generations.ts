import type { ComfyImage } from "../comfyui/client";
import { isVideoFilename } from "../media";
import { db } from "./client";
import type {
  Generation,
  GenerationPage,
  GenerationParams,
  GenerationQuery,
  GenerationRow,
  StoredGenerationImage,
} from "./types";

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

function toGeneration(row: GenerationRow): Generation {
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

export function createGeneration(input: {
  id: string;
  workflow: string;
  prompt: string;
  negativePrompt: string;
  params: GenerationParams;
  seed: number;
}): Generation {
  const now = new Date().toISOString();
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
  return getGeneration(input.id)!;
}

export function setGenerationPromptId(id: string, promptId: string): void {
  const now = new Date().toISOString();
  db.query(
    `UPDATE generations
     SET prompt_id = ?, updated_at = ?
     WHERE id = ? AND status IN ('queued', 'running')`,
  ).run(promptId, now, id);
}

export function markGenerationStarted(id: string): void {
  const now = new Date().toISOString();
  db.query(
    `UPDATE generations
     SET status = 'running', started_at = COALESCE(started_at, ?), updated_at = ?
     WHERE id = ? AND status = 'queued'`,
  ).run(now, now, id);
}

export function updateGenerationProgress(
  id: string,
  value: number,
  max: number,
  node: string | null,
): void {
  const now = new Date().toISOString();
  db.query(
    `UPDATE generations
     SET status = 'running', started_at = COALESCE(started_at, ?), progress_value = ?, progress_max = ?, progress_node = ?, updated_at = ?
     WHERE id = ? AND status IN ('queued', 'running')`,
  ).run(now, value, max, node, now, id);
}

export function appendGenerationImages(id: string, images: StoredGenerationImage[]): void {
  if (images.length === 0) return;
  const row = db
    .query("SELECT images FROM generations WHERE id = ? AND status IN ('queued', 'running')")
    .get(id) as { images: string } | null;
  if (!row) return;
  const current = parseJson<StoredGenerationImage[]>(row.images, []);
  const now = new Date().toISOString();
  db.query(
    `UPDATE generations
     SET images = ?, updated_at = ?
     WHERE id = ? AND status IN ('queued', 'running')`,
  ).run(JSON.stringify([...current, ...images]), now, id);
}

export function completeGeneration(
  id: string,
  images: StoredGenerationImage[],
  timing: { startedAt?: string | null; completedAt?: string | null } = {},
): void {
  const now = new Date().toISOString();
  db.query(
    `UPDATE generations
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

export function failGeneration(id: string, error: string): void {
  const now = new Date().toISOString();
  db.query(
    `UPDATE generations
     SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
     WHERE id = ?`,
  ).run(error.slice(0, 4000), now, now, id);
}

export function getGeneration(id: string): Generation | undefined {
  const row = db.query("SELECT * FROM generations WHERE id = ?").get(id) as GenerationRow | null;
  return row ? toGeneration(row) : undefined;
}

export function isValidGenerationDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function nextUtcDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

export function listGenerations(query: GenerationQuery): GenerationPage {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (query.workflow) {
    clauses.push("workflow = ?");
    params.push(query.workflow);
  }
  if (query.date) {
    clauses.push("created_at >= ? AND created_at < ?");
    params.push(`${query.date}T00:00:00.000Z`, `${nextUtcDay(query.date)}T00:00:00.000Z`);
  }
  if (query.status) {
    clauses.push("status = ?");
    params.push(query.status);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const countRow = db
    .query(`SELECT COUNT(*) AS count FROM generations ${where}`)
    .get(...params) as { count: number };
  const rows = db
    .query(`SELECT * FROM generations ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, query.limit, query.offset) as GenerationRow[];
  return { generations: rows.map(toGeneration), total: countRow.count };
}

export function deleteGenerations(ids: string[]): number {
  if (ids.length === 0) return 0;
  const placeholders = ids.map(() => "?").join(", ");
  const result = db.query(`DELETE FROM generations WHERE id IN (${placeholders})`).run(...ids);
  return result.changes;
}

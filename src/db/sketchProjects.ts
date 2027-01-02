import { db } from "./client";
import {
  closestSketchAspectRatio,
  DEFAULT_SKETCH_TITLE,
  isSketchAspectRatio,
  normalizeSketchProjectInput,
  parseStoredStrokes,
  sketchAspectRatioDimensions,
  type SketchProject,
  type SketchProjectDetail,
  type SketchProjectRow,
  type SketchProjectSummary,
} from "../sketch/projects";
import { getLatestSketchGeneration } from "./sketchGenerations";

function toProject(row: SketchProjectRow): SketchProject {
  const aspect_ratio = isSketchAspectRatio(row.aspect_ratio)
    ? row.aspect_ratio
    : closestSketchAspectRatio(row.width, row.height);
  const { width, height } = sketchAspectRatioDimensions(aspect_ratio);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    workflow: row.workflow as SketchProject["workflow"],
    aspect_ratio,
    width,
    height,
    seed: row.seed,
    strokes: parseStoredStrokes(row.strokes),
    revision: row.revision,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function nextTimestamp(): string {
  const now = new Date().toISOString();
  const row = db.query("SELECT MAX(updated_at) AS value FROM sketch_projects").get() as {
    value: string | null;
  } | null;
  if (row?.value && row.value >= now) {
    return new Date(Date.parse(row.value) + 1).toISOString();
  }
  return now;
}

function toSummary(row: SketchProjectRow): SketchProjectSummary {
  const { strokes: _strokes, ...summary } = toProject(row);
  return summary;
}

export function listSketchProjects(): SketchProjectSummary[] {
  const rows = db
    .query(
      `SELECT id, title, description, workflow, aspect_ratio, width, height, seed, strokes, revision, created_at, updated_at
       FROM sketch_projects
       ORDER BY updated_at DESC, rowid DESC`,
    )
    .all() as SketchProjectRow[];
  return rows.map(toSummary);
}

export function getSketchProject(id: string): SketchProject | undefined {
  const row = db.query("SELECT * FROM sketch_projects WHERE id = ?").get(id) as SketchProjectRow | null;
  return row ? toProject(row) : undefined;
}

export function getSketchProjectDetail(id: string): SketchProjectDetail | undefined {
  const project = getSketchProject(id);
  if (!project) return undefined;
  return { project, latest_generation: getLatestSketchGeneration(project.id) ?? null };
}

export function createSketchProject(input: unknown): SketchProject {
  const normalized = normalizeSketchProjectInput(input);
  const id = crypto.randomUUID();
  const now = nextTimestamp();
  db.query(
    `INSERT INTO sketch_projects
      (id, title, description, workflow, aspect_ratio, width, height, seed, strokes, revision, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run(
    id,
    normalized.title || DEFAULT_SKETCH_TITLE,
    normalized.description,
    normalized.workflow,
    normalized.aspect_ratio,
    normalized.width,
    normalized.height,
    normalized.seed,
    JSON.stringify(normalized.strokes),
    now,
    now,
  );
  return getSketchProject(id)!;
}

export function updateSketchProject(id: string, input: unknown): SketchProject | undefined {
  const existing = getSketchProject(id);
  if (!existing) return undefined;
  const normalized = normalizeSketchProjectInput(input, existing);
  const unchanged =
    normalized.title === existing.title &&
    normalized.description === existing.description &&
    normalized.workflow === existing.workflow &&
    normalized.aspect_ratio === existing.aspect_ratio &&
    normalized.width === existing.width &&
    normalized.height === existing.height &&
    normalized.seed === existing.seed &&
    JSON.stringify(normalized.strokes) === JSON.stringify(existing.strokes);
  if (unchanged) return existing;
  const now = nextTimestamp();
  db.query(
    `UPDATE sketch_projects
     SET title = ?, description = ?, workflow = ?, aspect_ratio = ?, width = ?, height = ?, seed = ?, strokes = ?,
         revision = revision + 1, updated_at = ?
     WHERE id = ?`,
  ).run(
    normalized.title,
    normalized.description,
    normalized.workflow,
    normalized.aspect_ratio,
    normalized.width,
    normalized.height,
    normalized.seed,
    JSON.stringify(normalized.strokes),
    now,
    id,
  );
  return getSketchProject(id);
}

export function deleteSketchProject(id: string): boolean {
  const result = db.query("DELETE FROM sketch_projects WHERE id = ?").run(id);
  return result.changes > 0;
}

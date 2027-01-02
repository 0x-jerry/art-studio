import { db } from "./client";
import { createGenerationStore, toGeneration } from "./generationStore";
import type { GenerationPage, GenerationQuery, GenerationRow } from "./types";

export const historyGenerationStore = createGenerationStore("generations");

export const createGeneration = historyGenerationStore.createGeneration;
export const setGenerationPromptId = historyGenerationStore.setGenerationPromptId;
export const markGenerationStarted = historyGenerationStore.markGenerationStarted;
export const updateGenerationProgress = historyGenerationStore.updateGenerationProgress;
export const appendGenerationImages = historyGenerationStore.appendGenerationImages;
export const completeGeneration = historyGenerationStore.completeGeneration;
export const failGeneration = historyGenerationStore.failGeneration;
export const getGeneration = historyGenerationStore.getGeneration;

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

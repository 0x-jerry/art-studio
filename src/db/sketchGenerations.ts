import { db } from "./client";
import { createGenerationStore, toGeneration } from "./generationStore";
import type { Generation, GenerationRow } from "./types";

export const sketchGenerationStore = createGenerationStore("sketch_generations");

export function getSketchGeneration(id: string): Generation | undefined {
  return sketchGenerationStore.getGeneration(id);
}

export function getLatestSketchGeneration(projectId: string): Generation | undefined {
  const row = db
    .query("SELECT * FROM sketch_generations WHERE project_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(projectId) as GenerationRow | null;
  return row ? toGeneration(row) : undefined;
}

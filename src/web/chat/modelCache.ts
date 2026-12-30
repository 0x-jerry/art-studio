const STORAGE_KEY = "artstudio-chat-models-v1";
const MAX_PROVIDERS = 10;
const MAX_MODELS = 1000;
const MAX_MODEL_LENGTH = 200;

type CacheEntry = { models: string[]; updatedAt: number };
type CacheStore = Record<string, CacheEntry>;

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function getStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function sanitizeModels(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const models = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const model = item.trim().slice(0, MAX_MODEL_LENGTH);
    if (model) models.add(model);
    if (models.size >= MAX_MODELS) break;
  }
  return Array.from(models);
}

function readStore(storage: Storage | null): CacheStore {
  if (!storage) return {};
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const store: CacheStore = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const entry = value as { models?: unknown; updatedAt?: unknown };
      const models = sanitizeModels(entry.models);
      if (models.length === 0) continue;
      store[key] = {
        models,
        updatedAt: typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0,
      };
    }
    return store;
  } catch {
    return {};
  }
}

export function readCachedModels(baseUrl: string): string[] {
  const key = normalizeBaseUrl(baseUrl);
  if (!key) return [];
  const entry = readStore(getStorage())[key];
  return entry ? [...entry.models] : [];
}

export function writeCachedModels(baseUrl: string, models: string[]): void {
  const key = normalizeBaseUrl(baseUrl);
  if (!key) return;
  const storage = getStorage();
  if (!storage) return;
  const store = readStore(storage);
  const sanitized = sanitizeModels(models);
  if (sanitized.length === 0) {
    delete store[key];
  } else {
    const latest = Math.max(0, ...Object.values(store).map((entry) => entry.updatedAt));
    delete store[key];
    store[key] = { models: sanitized, updatedAt: Math.max(Date.now(), latest + 1) };
  }
  const entries = Object.entries(store)
    .sort((left, right) => right[1].updatedAt - left[1].updatedAt)
    .slice(0, MAX_PROVIDERS);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Storage can be unavailable or full; the cache is best-effort.
  }
}

import { afterAll, beforeAll, expect, test } from "bun:test";
import { readCachedModels, writeCachedModels } from "./modelCache";

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const store = new Map<string, string>();
const fakeStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: (index: number) => Array.from(store.keys())[index] ?? null,
  get length() {
    return store.size;
  },
} as Storage;

beforeAll(() => {
  Object.defineProperty(globalThis, "localStorage", { value: fakeStorage, configurable: true });
});

afterAll(() => {
  if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
  else delete (globalThis as { localStorage?: Storage }).localStorage;
});

test("caches model lists per normalized base URL", () => {
  store.clear();
  writeCachedModels("https://example.test/v1/", ["z-model", "a-model", "a-model"]);
  expect(readCachedModels("https://example.test/v1")).toEqual(["z-model", "a-model"]);
  expect(readCachedModels("https://example.test/v1///")).toEqual(["z-model", "a-model"]);
  expect(readCachedModels("https://other.test/v1")).toEqual([]);
});

test("ignores malformed cache data and removes entries when a refresh returns no models", () => {
  store.clear();
  store.set("artstudio-chat-models-v1", "{not json");
  expect(readCachedModels("https://example.test/v1")).toEqual([]);

  writeCachedModels("https://example.test/v1", ["model-a"]);
  writeCachedModels("https://example.test/v1", []);
  expect(readCachedModels("https://example.test/v1")).toEqual([]);
});

test("sanitizes models and caps cached providers", () => {
  store.clear();
  writeCachedModels("https://example.test/v1", [" model-a ", "", 123 as unknown as string, "x".repeat(300)]);
  expect(readCachedModels("https://example.test/v1")).toEqual(["model-a", "x".repeat(200)]);

  for (let index = 0; index < 12; index += 1) {
    writeCachedModels(`https://provider-${index}.test/v1`, [`model-${index}`]);
  }
  expect(readCachedModels("https://provider-0.test/v1")).toEqual([]);
  expect(readCachedModels("https://provider-11.test/v1")).toEqual(["model-11"]);
});

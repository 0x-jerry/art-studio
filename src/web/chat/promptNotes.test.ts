import { expect, test } from "bun:test";
import { appendPromptNotes } from "./promptNotes";

test("leaves text unchanged without notes", () => {
  expect(appendPromptNotes("a cat", { ratio: "", workflow: null })).toBe("a cat");
});

test("appends ratio and workflow notes when selected", () => {
  expect(
    appendPromptNotes("a cat", { ratio: "16:9", workflow: { id: "qwen-turbo", name: "Qwen Image 2.1 Turbo" } }),
  ).toBe("a cat\n\nAspect ratio: 16:9\n\nUse workflow: qwen-turbo (Qwen Image 2.1 Turbo)");
});

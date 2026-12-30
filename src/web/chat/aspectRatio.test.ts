import { expect, test } from "bun:test";
import { appendAspectRatio } from "./aspectRatio";

test("leaves text unchanged without a ratio", () => {
  expect(appendAspectRatio("a cat", "")).toBe("a cat");
});

test("appends the ratio note when selected", () => {
  expect(appendAspectRatio("a cat", "16:9")).toBe("a cat\n\nAspect ratio: 16:9");
});

import { expect, test } from "bun:test";
import { pageTokens } from "./Pagination";

test("pagination keeps the first, last, and nearby pages visible", () => {
  expect(pageTokens(1, 5)).toEqual([1, 2, 3, 4, 5]);
  expect(pageTokens(1, 24)).toEqual([1, 2, 3, 4, 5, "ellipsis", 24]);
  expect(pageTokens(12, 24)).toEqual([1, "ellipsis", 11, 12, 13, "ellipsis", 24]);
  expect(pageTokens(24, 24)).toEqual([1, "ellipsis", 20, 21, 22, 23, 24]);
});

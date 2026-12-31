import { expect, test } from "bun:test";
import { MAX_MASK_IMAGE_BYTES, parseMaskDataUrl } from "./maskImage";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nS0AAAAASUVORK5CYII=";

test("parses a valid PNG mask data URL", () => {
  const bytes = parseMaskDataUrl(`data:image/png;base64,${PNG_1X1}`);
  expect(bytes.length).toBeGreaterThan(8);
  expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
});

test("rejects non-PNG, empty, malformed and oversized mask data URLs", () => {
  expect(() => parseMaskDataUrl(`data:image/jpeg;base64,${PNG_1X1}`)).toThrow(/PNG/);
  expect(() => parseMaskDataUrl("data:image/png;base64,")).toThrow();
  expect(() => parseMaskDataUrl("data:image/png;base64,not-valid-base64!")).toThrow();
  expect(() => parseMaskDataUrl("data:image/png;base64,aGVsbG8=")).toThrow(/valid PNG/);
  const oversized = Buffer.alloc(MAX_MASK_IMAGE_BYTES + 1);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(oversized);
  expect(() => parseMaskDataUrl(`data:image/png;base64,${oversized.toString("base64")}`)).toThrow(/20 MB/);
});

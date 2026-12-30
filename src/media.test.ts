import { expect, test } from "bun:test";
import { isSafeFilename, isVideoFilename, parseRangeHeader } from "./media";

test("validates safe media filenames", () => {
  expect(isSafeFilename("image_00001_.png")).toBe(true);
  expect(isSafeFilename("../secret.png")).toBe(false);
  expect(isSafeFilename("sub/image.png")).toBe(false);
  expect(isSafeFilename("sub\\image.png")).toBe(false);
  expect(isSafeFilename("..")).toBe(false);
  expect(isSafeFilename("")).toBe(false);
  expect(isVideoFilename("clip.mp4")).toBe(true);
  expect(isVideoFilename("image.png")).toBe(false);
});

test("parses byte ranges", () => {
  expect(parseRangeHeader(undefined, 100)).toBeNull();
  expect(parseRangeHeader("bytes=0-99", 100)).toEqual({ start: 0, end: 99 });
  expect(parseRangeHeader("bytes=10-", 100)).toEqual({ start: 10, end: 99 });
  expect(parseRangeHeader("bytes=-20", 100)).toEqual({ start: 80, end: 99 });
  expect(parseRangeHeader("bytes=50-200", 100)).toEqual({ start: 50, end: 99 });
  expect(parseRangeHeader("bytes=100-", 100)).toBe("invalid");
  expect(parseRangeHeader("bytes=20-10", 100)).toBe("invalid");
  expect(parseRangeHeader("bytes=0-10,20-30", 100)).toBe("invalid");
  expect(parseRangeHeader("bytes=0-", 0)).toBe("invalid");
});

import { expect, test } from "bun:test";
import {
  compressImage,
  imageContentType,
  parseImageFormat,
  parseImageQuality,
  pngCompressionLevel,
} from "./images";

const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/l7Z6WQAAAABJRU5ErkJggg==",
  "base64",
);

test("parseImageFormat defaults to webp and rejects unknown formats", () => {
  expect(parseImageFormat(undefined)).toBe("webp");
  expect(parseImageFormat("png")).toBe("png");
  expect(parseImageFormat("webp")).toBe("webp");
  expect(parseImageFormat("jpeg")).toBeNull();
  expect(parseImageFormat("")).toBeNull();
  expect(parseImageQuality(undefined)).toBe(95);
  expect(parseImageQuality("80")).toBe(80);
  expect(parseImageQuality("1")).toBe(1);
  expect(parseImageQuality("100")).toBe(100);
  expect(parseImageQuality("0")).toBeNull();
  expect(parseImageQuality("101")).toBeNull();
  expect(parseImageQuality("85.5")).toBeNull();
  expect(parseImageQuality("bad")).toBeNull();
  expect(imageContentType("webp")).toBe("image/webp");
  expect(imageContentType("png")).toBe("image/png");
  expect(pngCompressionLevel(0)).toBe(0);
  expect(pngCompressionLevel(50)).toBe(5);
  expect(pngCompressionLevel(95)).toBe(9);
  expect(pngCompressionLevel(100)).toBe(9);
});

test("compressImage encodes png and webp output", async () => {
  for (const format of ["png", "webp"] as const) {
    const bytes = await compressImage(new Blob([PIXEL_PNG], { type: "image/png" }), format);
    const metadata = await new Bun.Image(bytes).metadata();
    expect(metadata.format).toBe(format);
  }
});

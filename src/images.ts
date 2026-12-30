export type ImageFormat = "png" | "webp";

const DEFAULT_FORMAT: ImageFormat = "webp";
const DEFAULT_QUALITY = 95;

export function parseImageFormat(value: string | undefined): ImageFormat | null {
  if (value === undefined) return DEFAULT_FORMAT;
  return value === "png" || value === "webp" ? value : null;
}

export function parseImageQuality(value: string | undefined): number | null {
  if (value === undefined) return DEFAULT_QUALITY;
  const quality = Number(value);
  return Number.isInteger(quality) && quality >= 1 && quality <= 100 ? quality : null;
}

export function imageContentType(format: ImageFormat): string {
  return `image/${format}`;
}

export function pngCompressionLevel(quality: number): number {
  return Math.round((quality / 100) * 9);
}

export async function compressImage(
  data: Bun.BunFile,
  format: ImageFormat,
  quality = DEFAULT_QUALITY,
): Promise<Uint8Array> {
  const image = new Bun.Image(data);
  if (format === "png") {
    return image.png({ compressionLevel: pngCompressionLevel(quality) }).bytes();
  }
  return image.webp({ quality }).bytes();
}

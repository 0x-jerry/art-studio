const VIDEO_FILE = /\.(mp4|webm|mkv|mov|m4v)$/i;

export function isVideoFilename(filename: string): boolean {
  return VIDEO_FILE.test(filename);
}

export function isSafeFilename(filename: string): boolean {
  return (
    filename.length > 0 &&
    filename !== "." &&
    filename !== ".." &&
    !/[\\/]/.test(filename) &&
    !filename.includes("\0")
  );
}

export type ByteRange = { start: number; end: number };

export function parseRangeHeader(
  header: string | undefined,
  size: number,
): ByteRange | "invalid" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || size <= 0) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return "invalid";

  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (!Number.isInteger(suffix) || suffix <= 0) return "invalid";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isInteger(start) || start >= size) return "invalid";
  const end = rawEnd === "" ? size - 1 : Math.min(Number(rawEnd), size - 1);
  if (!Number.isInteger(end) || end < start) return "invalid";
  return { start, end };
}

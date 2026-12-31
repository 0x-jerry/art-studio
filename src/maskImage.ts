export const MAX_MASK_IMAGE_BYTES = 20 * 1024 * 1024;

const PNG_DATA_URL = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/i;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function hasPngSignature(bytes: Uint8Array): boolean {
  return bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((value, index) => bytes[index] === value);
}

export function parseMaskDataUrl(value: string): Uint8Array {
  const match = PNG_DATA_URL.exec(value);
  if (!match) {
    throw new Error("mask_image must be a PNG base64 data URL");
  }
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.length === 0) {
    throw new Error("mask_image data is empty");
  }
  if (bytes.length > MAX_MASK_IMAGE_BYTES) {
    throw new Error("mask_image must be at most 20 MB");
  }
  if (!hasPngSignature(bytes)) {
    throw new Error("mask_image data is not a valid PNG");
  }
  return bytes;
}

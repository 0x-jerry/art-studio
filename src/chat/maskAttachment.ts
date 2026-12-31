export type MaskProviderMetadata = { artstudio: { role: "mask" } };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function createMaskProviderMetadata(): MaskProviderMetadata {
  return { artstudio: { role: "mask" } };
}

export function inspectMaskProviderMetadata(raw: unknown): { valid: boolean; isMask: boolean } {
  if (raw === undefined) return { valid: true, isMask: false };
  if (!isRecord(raw)) return { valid: false, isMask: false };
  if (raw.artstudio === undefined) return { valid: true, isMask: false };
  if (!isRecord(raw.artstudio)) return { valid: false, isMask: false };
  const keys = Object.keys(raw.artstudio);
  if (keys.length !== 1 || keys[0] !== "role" || raw.artstudio.role !== "mask") {
    return { valid: false, isMask: false };
  }
  return { valid: true, isMask: true };
}

export function sanitizeMaskProviderMetadata(
  raw: unknown,
): { valid: boolean; providerMetadata?: MaskProviderMetadata } {
  const inspected = inspectMaskProviderMetadata(raw);
  if (!inspected.valid) return { valid: false };
  return inspected.isMask
    ? { valid: true, providerMetadata: createMaskProviderMetadata() }
    : { valid: true };
}

export function hasMaskRole(part: unknown): boolean {
  if (!isRecord(part) || part.type !== "file") return false;
  return inspectMaskProviderMetadata(part.providerMetadata).isMask;
}

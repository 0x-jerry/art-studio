import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { env } from "../env";
import {
  ALLOWED_CHAT_IMAGE_TYPES,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  attachmentUrl,
  isSafeAttachmentId,
  type ChatAttachmentRef,
} from "./protocol";

type ImageType = { mime: string; ext: "png" | "jpg" | "webp" | "gif" | "bmp" };

const TYPES: ImageType[] = [
  { mime: "image/png", ext: "png" },
  { mime: "image/jpeg", ext: "jpg" },
  { mime: "image/webp", ext: "webp" },
  { mime: "image/gif", ext: "gif" },
  { mime: "image/bmp", ext: "bmp" },
];

export class ChatAttachmentError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function detectImageType(bytes: Uint8Array): ImageType | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return TYPES[0];
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return TYPES[1];
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return TYPES[2];
  }
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")) {
    return TYPES[3];
  }
  if (bytes.length >= 2 && ascii(bytes, 0, 2) === "BM") {
    return TYPES[4];
  }
  return null;
}

function normalizeClaimedMime(mime: string): string {
  const value = mime.trim().toLowerCase();
  return value === "image/jpg" ? "image/jpeg" : value;
}

function sanitizeName(name: string | undefined, fallback: string): string {
  const base = (name ?? "").split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
  return cleaned || fallback;
}

function mimeFromId(id: string): string | null {
  if (!isSafeAttachmentId(id)) return null;
  const ext = id.slice(id.lastIndexOf(".") + 1);
  return TYPES.find((type) => type.ext === ext)?.mime ?? null;
}

export async function saveChatImages(files: File[]): Promise<ChatAttachmentRef[]> {
  if (files.length === 0 || files.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    throw new ChatAttachmentError(
      400,
      `Upload 1-${MAX_ATTACHMENTS_PER_MESSAGE} images at a time`,
    );
  }

  const validated: { id: string; bytes: Uint8Array; mime: string; name: string }[] = [];
  for (const file of files) {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      throw new ChatAttachmentError(413, "Each image must be at most 20 MB");
    }
    if (file.size === 0) {
      throw new ChatAttachmentError(400, "Image file is empty");
    }
    const claimed = normalizeClaimedMime(file.type);
    if (claimed && !ALLOWED_CHAT_IMAGE_TYPES.has(claimed)) {
      throw new ChatAttachmentError(400, "Only PNG, JPEG, WebP, GIF and BMP images are supported");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const detected = detectImageType(bytes);
    if (!detected) {
      throw new ChatAttachmentError(400, "File is not a supported raster image");
    }
    if (claimed && claimed !== detected.mime) {
      throw new ChatAttachmentError(400, "Image type does not match its contents");
    }
    const id = `${crypto.randomUUID()}.${detected.ext}`;
    validated.push({
      id,
      bytes,
      mime: detected.mime,
      name: sanitizeName(file.name, `image.${detected.ext}`),
    });
  }

  await mkdir(env.CHAT_UPLOAD_DIR, { recursive: true });
  const refs: ChatAttachmentRef[] = [];
  for (const item of validated) {
    await Bun.write(join(env.CHAT_UPLOAD_DIR, item.id), item.bytes);
    refs.push({
      id: item.id,
      url: attachmentUrl(item.id),
      mime: item.mime,
      size: item.bytes.length,
      name: item.name,
    });
  }
  return refs;
}

export function chatImagePath(id: string): string {
  if (!isSafeAttachmentId(id)) {
    throw new ChatAttachmentError(400, "Invalid image id");
  }
  return join(env.CHAT_UPLOAD_DIR, id);
}

export function chatImageContentType(id: string): string | null {
  return mimeFromId(id);
}

export async function readChatImage(id: string): Promise<{ file: ReturnType<typeof Bun.file>; mime: string }> {
  const mime = mimeFromId(id);
  if (!mime) throw new ChatAttachmentError(400, "Invalid image id");
  const file = Bun.file(chatImagePath(id));
  if (!(await file.exists())) throw new ChatAttachmentError(404, "Image not found");
  return { file, mime };
}

export async function resolveChatImage(id: string): Promise<{
  id: string;
  mime: string;
  size: number;
  dataUrl: string;
}> {
  const { file, mime } = await readChatImage(id);
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new ChatAttachmentError(413, "Image exceeds the 20 MB limit");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return {
    id,
    mime,
    size: bytes.length,
    dataUrl: `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`,
  };
}

import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ChatAttachmentError,
  chatImagePath,
  readChatImage,
  resolveChatImage,
  saveChatImages,
} from "./attachments";
import { MAX_ATTACHMENT_BYTES } from "./protocol";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "artstudio-chat-"));
  process.env.CHAT_UPLOAD_DIR = dir;
});

afterEach(() => {
  delete process.env.CHAT_UPLOAD_DIR;
  rmSync(dir, { recursive: true, force: true });
});

test("saves, reads and resolves raster images", async () => {
  const [ref] = await saveChatImages([new File([PNG], "Reference Image.png", { type: "image/png" })]);
  expect(ref.id.endsWith(".png")).toBe(true);
  expect(ref.url).toBe(`/api/chat/images/${ref.id}`);
  expect(ref.mime).toBe("image/png");
  expect(ref.name).toBe("Reference Image.png");

  const { file, mime } = await readChatImage(ref.id);
  expect(mime).toBe("image/png");
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(PNG);

  const resolved = await resolveChatImage(ref.id);
  expect(resolved.mime).toBe("image/png");
  expect(resolved.dataUrl).toBe(`data:image/png;base64,${Buffer.from(PNG).toString("base64")}`);
});

test("rejects invalid types, mismatched magic bytes and SVG", async () => {
  await expect(saveChatImages([new File(["<svg></svg>"], "x.svg", { type: "image/svg+xml" })])).rejects.toBeInstanceOf(ChatAttachmentError);
  await expect(saveChatImages([new File(["not an image"], "x.png", { type: "image/png" })])).rejects.toBeInstanceOf(ChatAttachmentError);
  await expect(saveChatImages([new File([JPEG], "x.png", { type: "image/png" })])).rejects.toBeInstanceOf(ChatAttachmentError);
  await expect(
    saveChatImages([new File([new Uint8Array(MAX_ATTACHMENT_BYTES + 1)], "big.png", { type: "image/png" })]),
  ).rejects.toMatchObject({ status: 413 });
});

test("validates every file before writing any", async () => {
  await expect(
    saveChatImages([
      new File([PNG], "ok.png", { type: "image/png" }),
      new File([JPEG], "fake.png", { type: "image/png" }),
    ]),
  ).rejects.toBeInstanceOf(ChatAttachmentError);
  expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
});

test("rejects traversal and unknown ids", async () => {
  expect(() => chatImagePath("../secret.png")).toThrow(ChatAttachmentError);
  await expect(readChatImage("not-an-id")).rejects.toMatchObject({ status: 400 });
  await expect(readChatImage("123e4567-e89b-42d3-a456-426614174000.png")).rejects.toMatchObject({ status: 404 });
});

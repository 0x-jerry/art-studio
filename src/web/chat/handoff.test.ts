import { afterEach, expect, test } from "bun:test";
import { fetchOutputImageFile, uploadImageForChat } from "./handoff";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("uploads an image and returns the chat attachment refs", async () => {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls.push(String(input));
    return Response.json({
      images: [{ id: "img-1", url: "/api/chat/images/img-1", mime: "image/png", size: 3, name: "edit.png" }],
    });
  }) as unknown as typeof fetch;

  const file = new File([new Uint8Array([1, 2, 3])], "edit.png", { type: "image/png" });
  const refs = await uploadImageForChat(file);

  expect(calls).toEqual(["/api/chat/images"]);
  expect(refs).toHaveLength(1);
  expect(refs[0]?.id).toBe("img-1");
});

test("rejects an upload response without image refs", async () => {
  globalThis.fetch = (async () => Response.json({ images: [] })) as unknown as typeof fetch;

  const file = new File([new Uint8Array([1, 2, 3])], "edit.png", { type: "image/png" });
  await expect(uploadImageForChat(file)).rejects.toThrow("Failed to upload image to chat");
});

test("downloads the original output image for chat upload", async () => {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls.push(String(input));
    return new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { "Content-Type": "image/png" },
    });
  }) as unknown as typeof fetch;

  const file = await fetchOutputImageFile("/api/image?filename=result.png", "result.png");

  expect(calls).toEqual(["/api/image?filename=result.png&original=1"]);
  expect(file.name).toBe("result.png");
  expect(file.type).toBe("image/png");
});

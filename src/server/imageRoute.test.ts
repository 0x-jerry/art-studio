import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiRoutes } from "./routes";

const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/l7Z6WQAAAABJRU5ErkJggg==",
  "base64",
);

test("serves the original file bytes when original=1", async () => {
  const dir = mkdtempSync(join(tmpdir(), "artstudio-image-route-"));
  const previous = process.env.COMFYUI_OUTPUT_DIR;
  process.env.COMFYUI_OUTPUT_DIR = dir;
  try {
    writeFileSync(join(dir, "result.png"), PIXEL_PNG);
    const response = await apiRoutes["/api/image"].GET({
      url: "http://127.0.0.1:8080/api/image?filename=result.png&original=1",
    } as never);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(PIXEL_PNG));

    const missing = await apiRoutes["/api/image"].GET({
      url: "http://127.0.0.1:8080/api/image?filename=missing.png&original=1",
    } as never);
    expect(missing.status).toBe(404);
  } finally {
    if (previous === undefined) delete process.env.COMFYUI_OUTPUT_DIR;
    else process.env.COMFYUI_OUTPUT_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

---
name: generate-media
description: Generate or edit images and videos through the local artstudio HTTP API (http://127.0.0.1:8080). Use when asked to create, draw, generate, or animate an image/video, and start the server with the artstudio CLI if it is not running.
---

# artstudio

Base URL: `http://127.0.0.1:8080`.

## CLI

Start the server if it is not running:

```bash
curl -sf http://127.0.0.1:8080/health >/dev/null || artstudio start
```

- `artstudio start` starts the API server in the background and prints `artstudio started at http://127.0.0.1:8080`, or `artstudio is already running ...` if it is up.
- `artstudio stop` shuts down the API server and ComfyUI.
- `GET /health` returns `{"status":"ok"}`.

## API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/workflows` | List workflow ids, names, descriptions, tags (`t2i`/`i2i`/`t2v`/`i2v`), `max_input_images`, defaults |
| POST | `/api/generate` | Queue a generation; returns `202` with the generation object |
| GET | `/api/generations/:id` | Poll: `status`, `progress`, `seed`, `images`, `error` |
| DELETE | `/api/generations/:id` | Delete one generation |
| GET | `/api/image?filename=&format=png\|webp&quality=1-100` | Fetch an output compressed image (default `webp`, quality 95; PNG maps quality to zlib level 0–9) |
| GET | `/api/video?filename=` | Fetch an output video (supports `Range` requests) |
| POST | `/api/shutdown` | Shut down the server |

Call `GET /api/workflows` for available workflow ids, defaults, and input limits.

### POST /api/generate body

- `workflow` (required): workflow id
- `prompt` (required): text, up to 10000 chars
- `negative_prompt`: up to 4000 chars
- `width`, `height`: integers, multiples of 16, 16–4096
- `steps`: 1–100
- `seed`: integer; random when omitted (returned in the generation)
- `batch_size`: 1–8; items are queued with seeds `seed`, `seed + 1`, ... and execute sequentially
- `filename_prefix`: letters, numbers, `.`, `_`, `-`
- `cfg`: 0–20
- `resolution`: integer, `0` or a multiple of 32, 0–2048 (Qwen workflows); `0` keeps reference images at native size
- `input_images`: array of ComfyUI input filenames or `data:image/...;base64,...` URLs (uploaded automatically, max 20 MB each); `input_image` accepted as single-item shortcut
- `denoise`: 0.01–1, used only when `input_images` is set; ignored for reference-edit workflows, which always sample at full denoise
- `length`: video frame count, 1–4096, rounded down to 4n+1
- `fps`: video frame rate, 1–120

Omitted fields fall back to workflow defaults. Invalid params return `400` with `{"error":"..."}`; unknown workflows also list `available_workflows`.

### Generate, poll, and download

```ts
const server = "http://127.0.0.1:8080";

type Generation = {
  id: string;
  status: "queued" | "running" | "completed" | "failed";
  error?: string;
  images?: { filename: string; url: string }[];
};

const gen: Generation = await fetch(`${server}/api/generate`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    workflow: "qwen-turbo",
    prompt: "a cute cat on a sofa, studio lighting",
    width: 512,
    height: 288,
    steps: 8,
    seed: 42,
    batch_size: 1,
  }),
}).then((r) => r.json());

let state = gen;
while (state.status === "queued" || state.status === "running") {
  await Bun.sleep(2000);
  state = await fetch(`${server}/api/generations/${state.id}`).then((r) => r.json());
}
if (state.status !== "completed") throw new Error(state.error);

for (const image of state.images ?? []) {
  const path = `preview_${state.id}_${image.filename}`;
  await Bun.write(path, await fetch(`${server}${image.url}`));
  console.log(path);
}
```

`images[].url` is relative to the app server (`/api/image?...` for images, `/api/video?...` for videos). Batch images are added as each item finishes, so `images` may already contain results while `status` is still `running`. Inspect the downloaded file with the `read` tool to preview it. The web UI at `http://127.0.0.1:8080` shows live progress and history.

### Image size

`GET /api/generations/:id` reports the requested `params.width`/`params.height`, which may be snapped. Read the actual size with Bun's image API:

```ts
bun -e 'const { width, height } = await new Bun.Image(process.argv[1]).metadata(); console.log(`${width}x${height}`)' preview_abc.png
```

### Image edits

Send an existing image via `input_images` (server uploads data URLs automatically). Qwen Image 2.1 edits are reference-conditioned, not pixel-preserving img2img: `denoise` is ignored, sampling starts from full noise, and `width`/`height` are ignored. The output follows the first reference image scaled to about `resolution × resolution` pixels, preserving aspect ratio; set `resolution = 0` to keep native size.

```ts
const file = Bun.file("cat.png");
const dataUrl = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;

await fetch("http://127.0.0.1:8080/api/generate", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    workflow: "qwen-turbo",
    prompt: "turn the cat into a watercolor painting",
    input_images: [dataUrl],
    steps: 8,
    resolution: 1024,
  }),
});
```

## Video

Use `wan22-5b` (Wan2.2 TI2V 5B, default 960×544, 24 fps, 49 frames ≈ 2 s). Tags `t2v`/`i2v`.

- Without `input_images`: text-to-video, defaults 20 steps, CFG 5, uni_pc/simple.
- With one `input_images`: image-to-video (image is the start frame), defaults 4 steps, CFG 1, euler/simple via Turbo LoRA. Keep `cfg = 1` and 4 steps; higher CFG/steps on I2V produce noise. The LoRA is I2V-only.
- `width`/`height` snap to multiples of 32; `length` snaps to 4n+1 (e.g. 49, 81, 121); `denoise` is ignored.
- Output is MP4; the generation's `images[]` entries point to `/api/video?...` URLs, which support `Range` requests. A clip can take minutes on the 3060, so poll every 5–10 s instead of 2 s.

```ts
const server = "http://127.0.0.1:8080";

type Generation = {
  id: string;
  status: "queued" | "running" | "completed" | "failed";
  error?: string;
  images?: { filename: string; url: string }[];
};

const gen: Generation = await fetch(`${server}/api/generate`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    workflow: "wan22-5b",
    prompt: "a curious octopus exploring a coral reef, underwater light rays, slow camera push-in",
    width: 960,
    height: 544,
    length: 49,
    fps: 24,
    seed: 42,
  }),
}).then((r) => r.json());

let state = gen;
while (state.status === "queued" || state.status === "running") {
  await Bun.sleep(5000);
  state = await fetch(`${server}/api/generations/${state.id}`).then((r) => r.json());
}
if (state.status !== "completed") throw new Error(state.error);

for (const video of state.images ?? []) {
  const path = `preview_${state.id}_${video.filename}`;
  await Bun.write(path, await fetch(`${server}${video.url}`));
  console.log(path);
}
```

For image-to-video set `input_images: [dataUrl]` (base64 data URL of `start.png`, same encoding as Image edits) and leave `steps`/`cfg` at defaults. Iterate like images: draft with short `length` (49) and different seeds, approve a frame or clip, then re-run at higher `length` with the approved seed.


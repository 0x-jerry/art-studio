# Art Studio

A local creative workspace for generating, editing, and browsing images and videos with ComfyUI, plus an AI chat page that can drive image generation through tool calling.

## Features

- **Gallery** — browse, filter, and inspect generation history, including image and video outputs.
- **Draw** — sketch on a live canvas (scroll over the canvas to resize the brush) and auto-generate images with `dreamlite2` or `dreamlite2-mobile`, with editable width/height and seed; sketch projects and their generation records are stored separately from Gallery history, and an optional LLM prompt optimizer uses both the sketch image and description to refine prompts.
- **Chat** — talk to an OpenAI-compatible model that can generate and inspect images with `generate_image` and `read_image` tools. Annotation and mask edit results can be sent directly to the chat composer from the Lightbox.
- **Settings** — configure the shared OpenAI-compatible LLM provider used by Chat and Draw prompt optimization.
- **Composer controls** — optionally attach an aspect ratio or pin a specific workflow to a chat turn.
- **Image and video workflows** — preset-based ComfyUI integrations for text-to-image, image editing (including mask edits), and text/image-to-video.
- **Local first** — ComfyUI, SQLite history, uploads, and provider settings stay on your machine.

## Requirements

- [Bun](https://bun.sh/)
- [ComfyUI](https://github.com/comfyanonymous/ComfyUI) with the models required by the workflows you use
- An OpenAI-compatible chat provider with tool calling and image content support (for the `/chat` page)

## Quick start

```bash
bun install

# Configure environment (optional; defaults target a local ComfyUI install)
cp .env.example .env

# Start the app server on http://127.0.0.1:8080
bun run start

# Or run with hot reload on http://127.0.0.1:8081
bun run dev
```

Open `http://127.0.0.1:8080`. The app starts ComfyUI automatically when a generation is submitted and stops an idle ComfyUI process after 10 minutes by default.

To manage the server as a background process:

```bash
artstudio start
artstudio stop
```

`artstudio` uses `data/artstudio-<PORT>.pid` and writes server logs to `server_run.log` and `server_run.err.log`.

## Chat setup

Open `/settings` (also reachable from **Model settings** on `/chat`) to configure:

- Base URL of an OpenAI-compatible provider
- Model ID
- Optional API key
- Reasoning effort (`Provider default`, `Off`, `Low`, `Medium`, `High`)

Settings are saved server-side in `data/chat-config.json` and shared by Chat and Draw; the API key is never returned to the browser. Chat attachments are stored under `data/chat-uploads` by default.

In the chat composer:

- The **Aspect ratio** control appends `Aspect ratio: <ratio>` to the outgoing message.
- The **Workflow** control appends `Use workflow: <id> (<name>)` so the model uses that workflow.
- Selected controls can be cleared with `×` before sending.
- Attach a PNG and click **Mask** on its thumbnail to use it as an inpainting mask (white edits, black keeps). The mask is sent to the model as `mask_image_id` with the source image; it is not counted as a source image. Only PNG attachments can be marked, one mask per message, and masks cannot be combined with Steppe upscaling.

## Configuration

Copy `.env.example` to `.env` and adjust as needed:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | App API and web server port |
| `COMFYUI_URL` | `http://127.0.0.1:8188` | Running ComfyUI server URL |
| `COMFYUI_DIR` | `ComfyUI` | Local ComfyUI installation directory |
| `COMFYUI_OUTPUT_DIR` | `ComfyUI/output` | Generated output directory |
| `DATABASE_PATH` | `data/history.sqlite` | SQLite history database |
| `CHAT_UPLOAD_DIR` | `data/chat-uploads` | Uploaded chat image directory |
| `COMFY_IDLE_OFFLOAD_MS` | `600000` | Idle time before stopping ComfyUI |
| `COMFY_IDLE_CHECK_MS` | `30000` | Idle check interval |

`COMFYUI_OUTPU_DIR` is accepted as an alias for `COMFYUI_OUTPUT_DIR`.

## Workflows

Workflow presets live in `src/workflows/` and define the model, encoder, VAE, defaults, and input limits for each pipeline. Query the current list and defaults:

```bash
curl http://127.0.0.1:8080/api/workflows
```

Available families include DreamLite2 (`dreamlite2`, `dreamlite2-mobile`), Qwen Image 2.1 (`qwen-turbo`, `qwen-base`), Ideogram 4.6, FLUX.3 Klein, MOSS, Z-Image Turbo, and Wan2.2 5B for video. Check `GET /api/workflows` for the current IDs and capabilities.

Image workflows expose `steppe_scales: [2, 4]` and accept `steppe_scale` (`1` off, `2` or `4`) for an opt-in Steppe latent upscale; the result dimensions multiply by the scale. `wan22-5b`, `dreamlite2`, and `dreamlite2-mobile` do not support Steppe. The `ComfyUI-Steppe` custom node must be installed in ComfyUI (restart required); its model files are downloaded from Hugging Face on first use, and 4× is memory-heavy.

Image workflows other than DreamLite2 also report `supports_mask: true` and accept an optional `mask_image` (PNG data URL or ComfyUI input filename, max 20 MB). The mask applies to the first `input_images` entry: white pixels regenerate and black pixels keep the source. Source and mask are resized/padded with black to `width` × `height`; mask edits force `denoise = 1.0` and cannot be combined with `steppe_scale` 2/4. In the Lightbox, open an image and switch to **Mask edit** to paint a mask and submit it; scroll to zoom with lossless high-resolution canvas rendering, use the **Pan** tool to drag the canvas, and, when opened from a chat conversation, **Send to chat** to hand the current image (or the mask edit result once generated) to the composer; the Lightbox header also sends the viewed image from chat. No extra model downloads are required; mask graphs use built-in ComfyUI nodes.

### DreamLite2 setup

ComfyUI v0.50.0 has no built-in DreamLite2 support. Art Studio uses the third-party `ComfyUI-DreamLite2` custom node pack installed under `$COMFYUI_DIR/custom_nodes/ComfyUI-DreamLite2`, patched with split-component loaders: `DreamLite2TransformerLoader`, `DreamLite2TextEncoderLoader`, and `DreamLite2VaeLoader`. Base and Mobile use separate transformer files and share one Qwen3.5 text encoder and one TAEF2 VAE. The model files live under `E:\ImageGeneration\models` (`diffusion_models`, `clip`, and `VAE`). Weights come from the official `ByteDance/DreamLite2` repository (revision `416e6f2ef2136514d7bd036157ce6c31ea2767e6`) and are CC BY-NC 4.0 (non-commercial).

See `$COMFYUI_DIR/custom_nodes/ComfyUI-DreamLite2/README.md` for model file layout, conversion commands, and pinned setup notes.

Restart ComfyUI, then use `dreamlite2` (Base: 20 steps, cfg 7.5 T2I / 4.0 edit text guidance) or `dreamlite2-mobile` (Mobile: 4 CFG-free steps). Both accept a source image plus up to 8 ordered references (9 inputs total). Edit output follows a 32-pixel bucket around the source aspect and ignores `width`/`height`; T2I rounds dimensions up to multiples of 32. No denoise, mask, or Steppe support.

### Generate an image

```bash
curl -X POST http://127.0.0.1:8080/api/generate \
  -H "Content-Type: application/json" \
  -d '{
    "workflow": "qwen-turbo",
    "prompt": "a cute cat on a sofa, studio lighting",
    "width": 512,
    "height": 288,
    "steps": 8,
    "seed": 42,
    "steppe_scale": 1
  }'
```

Poll the returned generation ID with `GET /api/generations/:id` until `status` is `completed`, then download `images[0].url`.

### Generate a video

Use `wan22-5b`; without `input_images` it is text-to-video, and with one input image it is image-to-video.

## API overview

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | Server health check |
| GET | `/api/workflows` | List workflows, tags, limits, capabilities (`supports_mask`, `steppe_scales`), and defaults |
| POST | `/api/generate` | Queue a generation |
| GET | `/api/generations` | List recent generations |
| GET | `/api/generations/:id` | Get generation status and results |
| DELETE | `/api/generations` | Delete generations by IDs |
| GET | `/api/image?filename=...` | Fetch an output image (PNG or WebP) |
| GET | `/api/video?filename=...` | Fetch an output video |
| GET/POST | `/api/comfy/status`, `/api/comfy/start`, `/api/comfy/stop` | Manage ComfyUI |
| GET/PUT | `/api/chat/config` | Read or save chat provider settings |
| POST | `/api/chat/models` | Fetch provider model IDs |
| GET | `/api/chat/conversations` | List chat conversations |
| GET/PUT/DELETE | `/api/chat/conversations/:id` | Read, save, or delete a conversation |
| POST | `/api/chat` | Start a background chat turn |
| POST | `/api/chat/conversations/:id/stop` | Stop the active chat turn |
| POST | `/api/chat/images` | Upload chat image attachments |
| GET/POST | `/api/sketch/projects` | List or create sketch projects |
| GET/PUT/DELETE | `/api/sketch/projects/:id` | Read, save, or delete a sketch project |
| POST | `/api/sketch/generate` | Queue a sketch generation (revision-checked) |
| GET | `/api/sketch/generations/:id` | Poll a sketch generation |
| POST | `/api/sketch/optimize-prompt` | Rewrite a sketch description with the configured LLM |

Chat endpoints are same-origin only. See `AGENTS.md` for the full request schemas and limits.

## Project structure

```text
bin/                artstudio start/stop CLI
src/
  chat/             Chat agent, tools, protocol, persistence, attachments
  comfyui/          ComfyUI process management, client, progress, idle offload
  db/               SQLite schema and queries
  server/           HTTP routes and origin checks
  web/              React UI, styles, chat components, gallery
  workflows/        ComfyUI workflow presets and parameter validation
  generations.ts    Generation submission and polling
  images.ts         Image format and compression handling
  env.ts            Environment configuration
```

## Development

```bash
bun test
```

- Failed generations report details in `error`, and server/ComfyUI logs are written to `server_run.log`, `server_run.err.log`, and `ComfyUI/user/comfyui.log`.
- Add or adjust ComfyUI presets in `src/workflows/` instead of submitting raw workflow JSON.
- To fix a missing `comfy_aimdo.storage` module, install ComfyUI requirements with its venv or launch ComfyUI with `--disable-dynamic-vram`.

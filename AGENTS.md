# Image Generation Agent Guide

All paths are relative to the workspace root (`.`, i.e. `E:\ImageGeneration`).
Generate and inspect images through the app API at http://127.0.0.1:8080 instead of submitting raw ComfyUI graphs.

## Environment

- App API server: Bun + Hono, default http://127.0.0.1:8080 (`PORT` overrides; `bun run dev` uses 8081)
- ComfyUI: `ComfyUI` (v0.50.0), http://127.0.0.1:8188
- GPU: RTX 3060, 12 GB VRAM
- Python for ComfyUI only: `ComfyUI\.venv\Scripts\python.exe` (3.11). No system python. No `pip` — use `ComfyUI\.venv\Scripts\uv.exe`.
- Input: `ComfyUI\input`, Output: `ComfyUI\output` (`COMFYUI_OUTPUT_DIR` overrides; `COMFYUI_OUTPU_DIR` is accepted as an alias)
- Models: `models\` (wired via `ComfyUI\extra_model_paths.yaml`)
- Workflow presets live in `src/workflows\`; each owns its model, encoder and VAE pairings. Never mix families.
- Chat LLM: OpenAI-compatible Chat Completions with tool calling and image content parts for attachments. Configure the base URL, model, and optional API key in the `/chat` page's Model settings; the server stores them in `data/chat-config.json` and never returns the API key to the browser. Uploaded chat images live under `CHAT_UPLOAD_DIR` (default `data/chat-uploads`).
- Chat dependencies: `ai`, `@ai-sdk/react`, `@ai-sdk/openai-compatible`, and `zod`. The AI SDK owns the agent loop and UI message stream; changing its major version may require updating `useChat`/tool APIs.

## Start servers

App server (from workspace root):

```bash
curl -sf http://127.0.0.1:8080/health >/dev/null || artstudio start
artstudio stop
```

Or start in the background directly:

```powershell
try { Invoke-RestMethod http://127.0.0.1:8080/health -TimeoutSec 2 } catch {
  Start-Process -FilePath 'bun' -ArgumentList 'src/index.ts' -WorkingDirectory '.' -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput 'server_run.log' -RedirectStandardError 'server_run.err.log'
}
```

## API

Base URL: `http://127.0.0.1:8080`

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/workflows` | List workflow ids, names, descriptions, tags (`t2i`/`i2i`), `max_input_images`, `supports_mask`, `steppe_scales`, defaults |
| POST | `/api/generate` | Queue a generation (auto-starts ComfyUI if needed), returns `202` with the generation object |
| GET | `/api/generations/:id` | Poll one generation: `status`, `progress`, `seed`, `images` |
| GET | `/api/generations?limit=50&offset=0` | Recent generations |
| GET | `/api/image?filename=&format=png|webp&quality=1-100` | Fetch an output image compressed via Bun.Image (default `webp`, quality 95; PNG maps quality to zlib level 0–9) |
| GET | `/api/video?filename=` | Fetch an output video (supports Range requests) |
| GET | `/api/chat/config` | Chat config status: `{configured, baseUrl, model, hasApiKey, reasoningEffort, defaultWorkflow}` (same-origin only) |
| PUT | `/api/chat/config` | Save chat provider settings `{baseUrl, model, apiKey?, reasoningEffort?}` (`apiKey: null` clears the saved key; `reasoningEffort: null` uses provider default); returns config status; 400 invalid (same-origin only) |
| POST | `/api/chat/models` | Fetch provider model ids from `{baseUrl}/models`; body `{baseUrl, apiKey?}` (`apiKey: null` forces no key; omitted reuses the saved key only for the same base URL); returns `{models: string[]}`; 400 invalid, 502/504 upstream failure (same-origin only) |
| GET | `/api/chat/conversations` | List chat conversations (newest first, with messages, meta, and live `streaming` overlay for active backend turns) (same-origin only) |
| GET | `/api/chat/conversations/:id` | Get one conversation with live state/`streaming` overlay; 404 missing (same-origin only) |
| PUT | `/api/chat/conversations/:id` | Save or update a chat conversation `{title, createdAt?, updatedAt?, messages, meta}`; 400 invalid, 409 while a turn is active (same-origin only) |
| DELETE | `/api/chat/conversations/:id` | Abort any active turn and delete the conversation; 404 missing (same-origin only) |
| POST | `/api/chat` | Start a background chat turn; body `{conversationId, messages: UIMessage[]}`; returns `202` `{conversation}` with live state; 400 invalid, 409 turn already active, 503 not configured (same-origin only) |
| POST | `/api/chat/conversations/:id/stop` | Abort only the active backend turn; returns `{stopped: boolean}` (same-origin only) |
| POST | `/api/chat/images` | Upload 1–4 raster images (`images` multipart field; PNG/JPEG/WebP/GIF/BMP, max 20 MB each); returns `{images:[{id,url,mime,size,name}]}`; 400 invalid, 413 too large (same-origin only) |
| GET | `/api/chat/images/:id` | Serve an uploaded chat image with `X-Content-Type-Options: nosniff`; 400 invalid id, 404 missing (same-origin only) |

Workflow ids: `dreamlite2`, `dreamlite2-mobile`, `qwen-turbo`, `qwen-base`, `ideogram-4.6`, `flux3-klein`, `moss-turbo`, `z-image-turbo`, `wan22-5b`. Call `/api/workflows` for current defaults and input limits.

### Generate

`POST /api/generate` JSON body:

- `workflow` (required): workflow id
- `prompt` (required): text prompt, up to 10000 chars
- `negative_prompt`: up to 4000 chars
- `width`, `height`: integers, multiples of 16, 16–4096; for Qwen reference edits the output size follows the first reference image instead, except mask edits which use `width`/`height` as the mask canvas
- `steps`: 1–100
- `seed`: integer; random when omitted (returned in the generation)
- `batch_size`: 1–8, default 1; not a workflow default. The app submits all items upfront as separate single-item ComfyUI prompts with seeds `seed`, `seed + 1`, ...; ComfyUI executes them sequentially.
- `filename_prefix`: letters, numbers, `.`, `_`, `-`
- `cfg`: 0–20
- `resolution`: integer, `0` or a multiple of 32, 0–2048 (Qwen workflows); `0` keeps reference images at native size
- `length`: video frame count, 1–4096 (`wan22-5b`; rounded down to 4n+1, e.g. 49 or 121)
- `fps`: video frame rate, 1–120 (`wan22-5b`)
- `input_images`: array of ComfyUI input filenames or `data:image/...;base64,...` URLs (uploaded automatically, max 20 MB each); `input_image` accepted as a single-item shortcut
- `mask_image`: optional PNG mask (ComfyUI input filename or `data:image/png;base64,...`, max 20 MB). Applies to the first `input_images` entry; white pixels regenerate, black pixels keep the source. Requires an input image, a workflow with `supports_mask: true`, and cannot be combined with `steppe_scale` 2/4. Mask edits force `denoise = 1.0`.
- `denoise`: 0.01–1, used only when `input_images` is set; ignored for reference-edit workflows (`qwen-turbo`, `qwen-base`, `flux3-klein`, `ideogram-4.6`) and mask edits, which always sample at full denoise
- `steppe_scale`: `1` (default, off), `2` or `4`; opt-in Steppe latent upscale on workflows that list `steppe_scales` (`dreamlite2`, `dreamlite2-mobile`, and `wan22-5b` do not). Output dimensions multiply by the scale. First use downloads the Steppe models and 4× is memory-heavy.

Omitted fields fall back to the workflow defaults. Available fields and per-workflow limits, including `supports_mask` and `steppe_scales` (`[]` when unsupported), are returned by `GET /api/workflows`.

### Poll and preview

```powershell
$server = "http://127.0.0.1:8080"
$body = @{
  workflow = "qwen-turbo"
  prompt = "a cute cat on a sofa, studio lighting"
  width = 512
  height = 288
  steps = 8
  seed = 42
  batch_size = 1
} | ConvertTo-Json
$gen = Invoke-RestMethod -Method Post -Uri "$server/api/generate" -ContentType "application/json" -Body $body
while ($gen.status -in @("queued", "running")) {
  Start-Sleep -Seconds 2
  $gen = Invoke-RestMethod "$server/api/generations/$($gen.id)"
}
if ($gen.status -ne "completed") { throw $gen.error }
foreach ($image in $gen.images) {
  $path = "workflows\preview_$($gen.id)_$($image.filename)"
  Invoke-WebRequest "$server$($image.url)" -OutFile $path
  Write-Output $path
}
```

`images[].url` is relative to the app server (`/api/image?...` for images, `/api/video?...` for videos). Preview a result by:

- Opening the downloaded file (for example with the `read` tool) or `Start-Process $path`
- Opening `http://127.0.0.1:8080` for the live UI with progress, history, filter and lightbox
- Visiting `$server$($image.url)` directly in a browser

Output files are also written to `ComfyUI\output\<filename>`. `workflows\` is for scratch scripts and downloaded previews.

### Image edits

Copy or reference an existing image, then send it via `input_images` (server uploads data URLs to `ComfyUI\input`). Example:

```powershell
$body = @{
  workflow = "qwen-turbo"
  prompt = "turn the cat into a watercolor painting"
  input_images = @("cat.png")
  steps = 8
  resolution = 1024
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$server/api/generate" -ContentType "application/json" -Body $body
```

Qwen Image 2.1 edits are reference-conditioned, not pixel-preserving img2img: the reference image is encoded into the conditioning and sampling always starts from full noise (`denoise = 1.0`). Sending `denoise` is accepted but ignored. `width`/`height` are also ignored for Qwen edits; the output size follows the first reference image scaled to about `resolution × resolution` pixels, preserving aspect ratio. Set `resolution = 0` to keep the reference at its native size (rounded to a multiple of 32). To target an exact canvas, prepare the reference at that aspect ratio and use `resolution = 0` or a `resolution` matching the target area.

### DreamLite2

`dreamlite2` (Base, 20 steps, cfg 7.5 T2I / 4.0 edit text guidance) and `dreamlite2-mobile` (Mobile, 4 CFG-free steps) are backed by the third-party `ComfyUI-DreamLite2` custom node pack installed under `$COMFYUI_DIR/custom_nodes/ComfyUI-DreamLite2` with split-component loaders (`DreamLite2TransformerLoader`, `DreamLite2TextEncoderLoader`, `DreamLite2VaeLoader`) and separate model files under `E:\ImageGeneration\models`: transformers `diffusion_models\DreamLite2-{base,mobile}.safetensors`, shared text encoder `clip\DreamLite2-Qwen3.5-0.8B.safetensors`, and shared VAE `VAE\DreamLite2-TAEF2.safetensors`, converted from the official ByteDance bundles. Weights are CC BY-NC 4.0 (non-commercial). Setup commands and pinned revisions are in `$COMFYUI_DIR/custom_nodes/ComfyUI-DreamLite2/README.md`. Both accept a source image plus up to 8 ordered references; edits ignore `width`/`height` and choose a 32-pixel bucket from the source aspect; T2I rounds dimensions up to multiples of 32. They report `supports_mask: false` and no `steppe_scales`; `cfg` maps to T2I guidance or edit text guidance (image guidance fixed at 1.5). ComfyUI v0.50.0 core has no native DreamLite2 support.

### Mask edits

Mask edits are supported on `qwen-turbo`, `qwen-base`, `flux3-klein`, `ideogram-4.6`, `moss-turbo`, and `z-image-turbo` (`supports_mask: true`); `wan22-5b` is video-only and does not support masks. Send `input_images` plus `mask_image` (PNG only; an opaque white mask means regenerate and black means keep; the graph reads the red channel). The mask applies to the first input image; extra reference images remain valid for reference-edit workflows. The source and mask are both resized and letterboxed with black padding to the requested `width` × `height` (multiples of 16, up to 4096) before sampling, and the decoded result is composited over the source so pixels outside the mask are preserved. Qwen masked edits honor `width`/`height` and set the encoder resolution to `0` to avoid a second resize. Mask edits force `denoise = 1.0` and reject `steppe_scale` 2/4 in this version. The Lightbox **Edit image → Mask edit** mode paints a mask and submits it with the current image (scroll to zoom with high-resolution canvas rendering, use the **Pan** tool to drag the canvas); chat can also mark one PNG attachment as **Mask** and pass it via `mask_image_id` with source `input_image_ids`. Mask graphs use only existing workflow models/VAEs and built-in ComfyUI nodes (`ResizeAndPadImage`, `ImageToMask`, `VAEEncode`, `SetLatentNoiseMask`, `ImageCompositeMasked`), with no extra model downloads. When the Lightbox is opened from an active chat conversation, the annotation and mask edit panels show **Send to chat**; mask edit sends the current image before generation and the mask edit result after generation. The Lightbox header also sends the viewed image. These actions are hidden when the Lightbox is opened from History. Each uploads to `/api/chat/images` and opens `/chat` with the attachment prefilled in the composer.

## Video (`wan22-5b`)

Wan2.2 TI2V 5B GGUF (24 fps, 960×544, 49 frames by default). Text-to-video runs the base model at 20 steps, CFG 5, uni_pc/simple; image-to-video applies the 4-step Turbo LoRA at 4 steps, CFG 1, euler/simple (the Turbo LoRA is I2V-only and produces noise on T2V). Requires `Wan2.2-TI2V-5B-Q4_K_M.gguf` in `models/unet`, `Wan2.2_VAE.safetensors` in `models/VAE`, `Wan22_TI2V_5B_Turbo_lora_rank_64_fp16.safetensors` in `models/Lora`, and `umt5-xxl-encoder-Q4_K_M.gguf` in `models/clip`.

- Without `input_images` it is text-to-video; with one input image it is image-to-video (the image becomes the start frame). `denoise` is ignored.
- `width`/`height` are rounded to multiples of 32; `length` is rounded down to 4n+1.
- Output is MP4 (`SaveVideo`); `images[]` in the generation response points to the video file. The web UI plays video outputs in the lightbox.

## Transparent images

Use `qwen-turbo` or `qwen-base`: Qwen Image 2.1's VAE is natively RGBA, so `SaveImage` writes an RGBA PNG with no chroma key. Other workflows output RGB.

- Prompt must explicitly ask for transparency: `This is an RGBA image with transparency. <scene>. The image has alpha channel and the background is transparent.`
- Keep `cfg = 1.0`, empty `negative_prompt`, and do not mention a backdrop, shadow or frame (they render opaque).

```powershell
$server = "http://127.0.0.1:8080"
$body = @{
  workflow = "qwen-turbo"
  prompt = "This is an RGBA image with transparency. A cute cat sitting on a sofa, studio lighting. The image has alpha channel and the background is transparent."
  negative_prompt = ""
  width = 1024
  height = 1024
  steps = 8
  cfg = 1.0
  seed = 42
} | ConvertTo-Json
$gen = Invoke-RestMethod -Method Post -Uri "$server/api/generate" -ContentType "application/json" -Body $body
```

Preview transparent PNGs on a dark/checkered background (for example in the web UI lightbox); a white background can hide the alpha edge.

## Iterative workflow

1. **Draft**: 512x288/640x360, 4–8 steps, batch 2–4 with different seeds. Short prompt.
2. **Score each /10** (subject, composition, lighting/color, style, artifacts). Only 9–10 advances; record the seed and settings.
3. **Edit approved draft**: reference the approved image via `input_images`, keep seed/settings, adjust prompt (and `denoise` for workflows that support it). Re-score until 9+.
4. **Final high-res**: larger `width`/`height` and/or more steps with the approved seed. Distinct `filename_prefix`; verify the downloaded file.

Record best seed, prompt, workflow and settings with outputs. Failed generations expose details in `error`.

### Chat

`/chat` is an AI chat page backed by an OpenAI-compatible model. The AI SDK owns the server agent loop (`streamText`, `tool`, `stepCountIs`, `toUIMessageStream`); turns run in the background and the page polls conversation state. The `generate_image` tool calls `submitGeneration` directly and waits until the generation completes (or fails) before returning; the browser still polls `GET /api/generations/:id` and shows progress and finished images in the conversation. The `read_image` tool takes a `generation_id` (and optional 0-based `image_index`). It returns immediately with a still-generating notice while the generation is queued/running; once completed it sends the image file back to the model as multipart tool content (provider must support multi-part tool results; the OpenAI-compatible client enables `supportsMultiPartToolContent`).

- Model/provider settings are configured in the page (Model settings) and persisted server-side in `data/chat-config.json`; the API key is optional for local providers and is never sent back to the browser. The model field is a searchable dropdown backed by the provider's `/models` endpoint; the refresh button fetches the current list using the form's base URL and key, and the last fetched list is cached in `localStorage` per base URL. Thinking effort (`none`/`low`/`medium`/`high`, or provider default) is saved there and passed as the model call's `reasoning` option (`reasoning_effort` for OpenAI-compatible providers).
- Assistant messages render `reasoning` parts in a collapsible thought block and render tool invocations (`generate_image`, `read_image`) with status, summary, arguments and tool-specific output. Reasoning parts are persisted for display but are not replayed into subsequent model prompts.
- User and assistant message text is rendered as Markdown with Streamdown (`streamdown/core`, raw HTML escaped, GFM enabled, controls disabled); streamed text uses streaming mode while the last assistant message is still receiving chunks. `read_image` results show the selected generated image preview and open it in the Lightbox.
- Only image workflows are exposed to the tool (`t2i` and not `t2v`/`i2v`), so `wan22-5b` is excluded. Attached images can be passed via `input_image_ids` to `i2i` workflows with `max_input_images > 0`. A PNG attachment marked **Mask** in the composer is sent to the model as `[Mask image id: ...]`; pass it as `mask_image_id` together with the source in `input_image_ids`, never in `input_image_ids` itself. `generate_image` requires a marked PNG mask, a source image, a workflow with `supports_mask: true`, and rejects masks combined with Steppe or non-PNG/unmarked attachments. The mask does not count against `max_input_images`.
- Limits: 40 messages, 8,000 chars per message, 40,000 total chars, 4 attachments per message (at most one PNG may be marked as Mask), 8 unique attachments and 30 MB per turn, 4 completion steps, 4 successful generations per turn, and tool `batch_size` max 4.
- Uploads are validated by MIME type and magic bytes; SVG/HTML are rejected. Chat endpoints are same-origin only and do not return wildcard CORS headers.
- Conversations are stored in SQLite `chat_conversations`, with one row per message in `chat_messages` (role, parts, position, status/error; no image bytes). Chat turns run in the server background process and persist partial/final state, so switching routes or conversations never interrupts an LLM response; the page polls active conversation state and can reattach. Turns stop only on completion/error or `POST /api/chat/conversations/:id/stop`; server startup marks stale streaming messages stopped. Legacy `localStorage` keys `artstudio-chat-history-v1` / `artstudio-chat-v1` are imported once on load. The History sidebar switches or deletes conversations (with confirmation), and New chat starts a separate conversation. Uploaded files live under `CHAT_UPLOAD_DIR`. Missing attachments or deleted generations degrade to placeholders/notes.
- Stop aborts the model request and marks the message stopped, but does not cancel a generation that was already queued in ComfyUI.

## Notes

- Failures show as `status: "failed"` with an `error` message, or in `ComfyUI\server_run.log`, `ComfyUI\server_run.err.log`, `ComfyUI\user\comfyui.log`.
- Do not submit UI-format workflow JSON to ComfyUI `/prompt`; extend presets in `src/workflows\` and use `/api/generate`.
- `POST /api/generate` returns `400` for invalid params with `{ "error": "..." }`; unknown workflows also list `available_workflows`.
- Import errors like `No module named 'comfy_aimdo.storage'`: `uv pip install --python ComfyUI\.venv\Scripts\python.exe -r ComfyUI\requirements.txt`, or launch ComfyUI with `--disable-dynamic-vram`.

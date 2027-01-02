import { join } from "node:path";
import { getComfyStatus, startComfyServer, stopComfyServer } from "../comfyui/server";
import {
  createSketchProject,
  deleteGenerations,
  deleteSketchProject,
  getGeneration,
  getSketchGeneration,
  getSketchProjectDetail,
  isValidGenerationDay,
  listGenerations,
  listSketchProjects,
  updateSketchProject,
} from "../db";
import { env } from "../env";
import { submitGeneration, submitSketchGeneration } from "../generations";
import { compressImage, imageContentType, parseImageFormat, parseImageQuality } from "../images";
import { isSafeFilename, isVideoFilename, parseRangeHeader } from "../media";
import type { GenerateInput } from "../types";
import { listWorkflows } from "../workflows";
import { ValidationError } from "../workflows/params";
import { SketchConflictError, SketchValidationError } from "../sketch/projects";
import {
  optimizeSketchPrompt,
  PromptOptimizerError,
} from "../sketch/promptOptimizer";
import { chatFallback, chatRoutes } from "./chatRoutes";
import { forbiddenResponse, isSameOrigin } from "./origin";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Range",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
};

type Handler = (req: Bun.BunRequest<string>) => Response | Promise<Response>;

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { ...CORS_HEADERS, ...headers } });
}

function api(handler: Handler): Handler {
  return async (req) => {
    console.log(`${req.method} ${new URL(req.url).pathname}`);
    try {
      return await handler(req);
    } catch (error) {
      console.error(error);
      return json({ error: "Internal server error" }, 500);
    }
  };
}

async function readJsonObject(req: Bun.BunRequest<string>): Promise<Record<string, unknown> | null> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  return body as Record<string, unknown>;
}

export const apiRoutes = {
  "/health": { GET: api(() => json({ status: "ok" })) },
  "/api": { GET: api(() => json({ name: "artstudio", status: "ok" })) },
  "/api/workflows": { GET: api(() => json({ workflows: listWorkflows() })) },
  ...chatRoutes,

  "/api/comfy/status": {
    GET: api(async () => json(await getComfyStatus())),
  },

  "/api/comfy/start": {
    POST: api(async () => {
      try {
        const status = await startComfyServer();
        return json(status, status.starting ? 202 : 200);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Failed to start ComfyUI" }, 500);
      }
    }),
  },

  "/api/comfy/stop": {
    POST: api(async () => {
      try {
        return json(await stopComfyServer());
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Failed to stop ComfyUI" }, 500);
      }
    }),
  },

  "/api/generations": {
    GET: api((req) => {
      const url = new URL(req.url);
      const limitParam = Number(url.searchParams.get("limit") ?? 50);
      const offsetParam = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number.isInteger(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 50;
      const offset = Number.isInteger(offsetParam) ? Math.max(offsetParam, 0) : 0;
      const workflow = url.searchParams.get("workflow")?.trim() || undefined;
      const date = url.searchParams.get("date")?.trim() || undefined;
      if (date && !isValidGenerationDay(date)) {
        return json({ error: "date must be a valid day in YYYY-MM-DD format" }, 400);
      }
      const rawStatus = url.searchParams.get("status")?.trim() || undefined;
      if (rawStatus && rawStatus !== "completed" && rawStatus !== "failed") {
        return json({ error: "status must be completed or failed" }, 400);
      }
      const status = rawStatus as "completed" | "failed" | undefined;
      const page = listGenerations({ limit, offset, workflow, date, status });
      return json({ ...page, limit, offset });
    }),
    DELETE: api(async (req) => {
      const body = await readJsonObject(req);
      if (!body) return json({ error: "Request body must be a JSON object" }, 400);
      const ids = body.ids;
      if (
        !Array.isArray(ids) ||
        ids.length === 0 ||
        ids.length > 500 ||
        !ids.every((id) => typeof id === "string" && id.length > 0)
      ) {
        return json({ error: "ids must be a non-empty array of generation ids (max 500)" }, 400);
      }
      return json({ deleted: deleteGenerations(ids) });
    }),
  },

  "/api/generations/:id": {
    GET: api((req) => {
      const generation = getGeneration(req.params.id);
      if (!generation) return json({ error: "Generation not found" }, 404);
      return json(generation);
    }),
    DELETE: api((req) => {
      const deleted = deleteGenerations([req.params.id]);
      if (deleted === 0) return json({ error: "Generation not found" }, 404);
      return json({ deleted });
    }),
  },

  "/api/generate": {
    POST: api(async (req) => {
      const body = await readJsonObject(req);
      if (!body) return json({ error: "Request body must be valid JSON" }, 400);
      try {
        const generation = await submitGeneration(body as GenerateInput);
        return json(generation, 202, { Location: `/api/generations/${generation.id}` });
      } catch (error) {
        if (error instanceof ValidationError) {
          return json(
            { error: error.message, available_workflows: listWorkflows().map((item) => item.id) },
            400,
          );
        }
        return json(
          { error: error instanceof Error ? error.message : "Failed to queue generation" },
          502,
        );
      }
    }),
  },
  "/api/sketch/projects": {
    GET: api(() => json({ projects: listSketchProjects() })),
    POST: api(async (req) => {
      const body = await readJsonObject(req);
      if (!body) return json({ error: "Request body must be valid JSON" }, 400);
      try {
        return json(createSketchProject(body), 201);
      } catch (error) {
        if (error instanceof SketchValidationError) return json({ error: error.message }, 400);
        throw error;
      }
    }),
  },

  "/api/sketch/projects/:id": {
    GET: api((req) => {
      const detail = getSketchProjectDetail(req.params.id);
      if (!detail) return json({ error: "Sketch project not found" }, 404);
      return json(detail);
    }),
    PUT: api(async (req) => {
      const body = await readJsonObject(req);
      if (!body) return json({ error: "Request body must be valid JSON" }, 400);
      try {
        const project = updateSketchProject(req.params.id, body);
        if (!project) return json({ error: "Sketch project not found" }, 404);
        return json(project);
      } catch (error) {
        if (error instanceof SketchValidationError) return json({ error: error.message }, 400);
        throw error;
      }
    }),
    DELETE: api((req) => {
      if (!deleteSketchProject(req.params.id)) {
        return json({ error: "Sketch project not found" }, 404);
      }
      return json({ deleted: true });
    }),
  },

  "/api/sketch/generate": {
    POST: api(async (req) => {
      const body = await readJsonObject(req);
      if (!body) return json({ error: "Request body must be valid JSON" }, 400);
      try {
        const generation = await submitSketchGeneration(body as GenerateInput);
        return json(generation, 202, {
          Location: `/api/sketch/generations/${generation.id}`,
        });
      } catch (error) {
        if (error instanceof SketchConflictError) return json({ error: error.message }, 409);
        if (error instanceof ValidationError) return json({ error: error.message }, 400);
        return json(
          { error: error instanceof Error ? error.message : "Failed to queue sketch generation" },
          502,
        );
      }
    }),
  },

  "/api/sketch/generations/:id": {
    GET: api((req) => {
      const generation = getSketchGeneration(req.params.id);
      if (!generation) return json({ error: "Sketch generation not found" }, 404);
      return json(generation);
    }),
  },

  "/api/sketch/optimize-prompt": {
    POST: (async (req) => {
      if (!isSameOrigin(req)) return forbiddenResponse();
      console.log(`${req.method} ${new URL(req.url).pathname}`);
      const localJson = (data: unknown, status = 200) =>
        Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
      const body = await readJsonObject(req);
      if (!body) return localJson({ error: "Request body must be valid JSON" }, 400);
      try {
        const result = await optimizeSketchPrompt(body, { signal: req.signal });
        return localJson(result);
      } catch (error) {
        if (error instanceof SketchValidationError) {
          return localJson({ error: error.message }, 400);
        }
        if (error instanceof PromptOptimizerError) {
          return localJson({ error: error.message }, error.status);
        }
        console.error(error);
        return localJson({ error: "Internal server error" }, 500);
      }
    }) as Handler,
  },

  "/api/image": {
    GET: api(async (req) => {
      const url = new URL(req.url);
      const filename = url.searchParams.get("filename");
      if (!filename) return json({ error: "filename is required" }, 400);
      if (!isSafeFilename(filename)) return json({ error: "invalid filename" }, 400);
      if (isVideoFilename(filename)) return json({ error: "filename must be an image" }, 400);
      const file = Bun.file(join(env.COMFYUI_OUTPUT_DIR, filename));
      if (url.searchParams.get("original") === "1") {
        if (!(await file.exists())) return json({ error: "File not found" }, 404);
        return new Response(file, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": file.type || "application/octet-stream",
            "Content-Length": String(file.size),
          },
        });
      }

      const format = parseImageFormat(url.searchParams.get("format") ?? undefined);
      if (!format) return json({ error: "format must be png or webp" }, 400);
      const quality = parseImageQuality(url.searchParams.get("quality") ?? undefined);
      if (quality === null) return json({ error: "quality must be an integer from 1 to 100" }, 400);

      if (!(await file.exists())) return json({ error: "File not found" }, 404);
      try {
        const compressed = await compressImage(file, format, quality);
        return new Response(compressed as BodyInit, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": imageContentType(format),
            "Content-Length": String(compressed.length),
          },
        });
      } catch {
        return json({ error: "Failed to process image" }, 500);
      }
    }),
  },

  "/api/video": {
    GET: api(async (req) => {
      const filename = new URL(req.url).searchParams.get("filename");
      if (!filename) return json({ error: "filename is required" }, 400);
      if (!isSafeFilename(filename)) return json({ error: "invalid filename" }, 400);
      if (!isVideoFilename(filename)) return json({ error: "filename must be a video" }, 400);

      const file = Bun.file(join(env.COMFYUI_OUTPUT_DIR, filename));
      if (!(await file.exists())) return json({ error: "File not found" }, 404);
      const size = file.size;
      const range = parseRangeHeader(req.headers.get("range") ?? undefined, size);
      if (range === "invalid") {
        return new Response(null, {
          status: 416,
          headers: { ...CORS_HEADERS, "Content-Range": `bytes */${size}` },
        });
      }
      const contentType = file.type || "application/octet-stream";
      if (range === null) {
        return new Response(file, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": contentType,
            "Content-Length": String(size),
            "Accept-Ranges": "bytes",
          },
        });
      }
      return new Response(file.slice(range.start, range.end + 1), {
        status: 206,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": contentType,
          "Content-Length": String(range.end - range.start + 1),
          "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
          "Accept-Ranges": "bytes",
        },
      });
    }),
  },
};

export function fallbackResponse(req: Bun.BunRequest<string>): Response {
  const pathname = new URL(req.url).pathname;
  if (pathname === "/api/chat" || pathname.startsWith("/api/chat/")) {
    return chatFallback(req);
  }
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  return json({ error: "Not found" }, 404);
}

import { startComfyIdleOffload, stopComfyIdleOffload } from "./comfyui/idle";
import { stopComfyProgress } from "./comfyui/progress";
import { stopComfyServer } from "./comfyui/server";
import { closeDb } from "./db";
import { env } from "./env";
import { apiRoutes, fallbackResponse, json } from "./server/routes";
import indexHtml from "./web/index.html";

const development =
  process.env.NODE_ENV === "development" ||
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

const server = Bun.serve({
  port: env.PORT,
  idleTimeout: 255,
  development: development ? { hmr: true } : false,
  routes: {
    "/": indexHtml,
    "/history": indexHtml,
    "/history/": {
      GET: () => new Response(null, { status: 308, headers: { Location: "/history" } }),
    },
    "/chat": indexHtml,
    "/chat/": {
      GET: () => new Response(null, { status: 308, headers: { Location: "/chat" } }),
    },
    "/draw": indexHtml,
    "/draw/": {
      GET: () => new Response(null, { status: 308, headers: { Location: "/draw" } }),
    },
    "/settings": indexHtml,
    "/settings/": {
      GET: () => new Response(null, { status: 308, headers: { Location: "/settings" } }),
    },
    ...apiRoutes,
    "/api/shutdown": {
      POST: () => {
        setTimeout(() => void shutdown("API"), 100);
        return json({ status: "shutting down" }, 202);
      },
    },
  },
  fetch: fallbackResponse,
});

console.log(`Server running at http://localhost:${env.PORT}`);
startComfyIdleOffload();

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down...`);

  stopComfyProgress();
  stopComfyIdleOffload();

  try {
    await Promise.race([server.stop(), Bun.sleep(5000)]);
  } catch (error) {
    console.error("Failed to stop HTTP server cleanly:", error);
  }

  try {
    await stopComfyServer();
    console.log("ComfyUI stopped");
  } catch (error) {
    console.error("Failed to stop ComfyUI:", error);
  }

  try {
    closeDb();
  } catch (error) {
    console.error("Failed to close database:", error);
  }

  process.exit(0);
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const) {
  try {
    process.on(signal, () => {
      void shutdown(signal);
    });
  } catch {
    // Signal not supported on this platform.
  }
}

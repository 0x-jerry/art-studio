import { expect, test } from "bun:test";

test("offloads ComfyUI models after idle and resets on activity", async () => {
  process.env.COMFY_IDLE_OFFLOAD_MS = "60";
  process.env.COMFY_IDLE_CHECK_MS = "20";

  const originalFetch = globalThis.fetch;
  let freeCalls = 0;
  let queueBusy = false;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith("/api/queue")) {
      return Response.json({
        queue_running: queueBusy ? [{}] : [],
        queue_pending: [],
      });
    }
    if (url.endsWith("/api/free")) {
      freeCalls += 1;
      expect(JSON.parse(String(init?.body))).toEqual({ unload_models: true, free_memory: true });
      return new Response(null, { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;

  const { beginComfyWork, endComfyWork, noteComfyActivity, startComfyIdleOffload, stopComfyIdleOffload } =
    await import("./idle");

  try {
    startComfyIdleOffload();
    await Bun.sleep(220);
    expect(freeCalls).toBe(1);

    await Bun.sleep(120);
    expect(freeCalls).toBe(1);

    noteComfyActivity();
    await Bun.sleep(220);
    expect(freeCalls).toBe(2);

    beginComfyWork();
    await Bun.sleep(220);
    expect(freeCalls).toBe(2);
    endComfyWork();

    queueBusy = true;
    noteComfyActivity();
    await Bun.sleep(220);
    expect(freeCalls).toBe(2);
  } finally {
    stopComfyIdleOffload();
    globalThis.fetch = originalFetch;
  }
});

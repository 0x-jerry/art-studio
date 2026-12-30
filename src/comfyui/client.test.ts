import { expect, setSystemTime, test } from "bun:test";

process.env.COMFYUI_URL = "http://comfy.test";

const { ComfyUIError, waitForPrompt } = await import("./client");

const IMAGE = { filename: "a.png", subfolder: "", type: "output" };

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    return handler(url, init);
  }) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

function timeoutError(): DOMException {
  return new DOMException("The operation timed out.", "TimeoutError");
}

test("waits past the old ten minute deadline", async () => {
  const start = Date.now();
  let calls = 0;
  const restore = stubFetch(() => {
    calls += 1;
    setSystemTime(new Date(start + calls * 11 * 60 * 1000));
    if (calls < 3) return Response.json({ status: "in_progress" });
    return Response.json({ status: "completed", outputs: { "8": { images: [IMAGE] } } });
  });

  try {
    await expect(waitForPrompt("prompt-1", { pollIntervalMs: 1 })).resolves.toMatchObject({ images: [IMAGE] });
    expect(calls).toBe(3);
  } finally {
    restore();
    setSystemTime();
  }
});

test("returns ComfyUI execution timing with the images", async () => {
  const restore = stubFetch(() =>
    Response.json({
      status: "completed",
      outputs: { "8": { images: [IMAGE] } },
      execution_start_time: 1000,
      execution_end_time: 4500,
    }),
  );

  try {
    await expect(waitForPrompt("prompt-1", { pollIntervalMs: 1 })).resolves.toEqual({
      images: [IMAGE],
      executionStartTime: 1000,
      executionEndTime: 4500,
    });
  } finally {
    restore();
  }
});

test("polls the jobs endpoint until the job completes", async () => {
  const signals: unknown[] = [];
  let calls = 0;
  const restore = stubFetch((_url, init) => {
    signals.push(init?.signal);
    calls += 1;
    if (calls === 1) return Response.json({ status: "pending" });
    if (calls === 2) return Response.json({ status: "in_progress" });
    return Response.json({ status: "completed", outputs: { "8": { images: [IMAGE] }, "9": { images: [] } } });
  });

  try {
    await expect(waitForPrompt("prompt-1", { pollIntervalMs: 1 })).resolves.toMatchObject({ images: [IMAGE] });
    expect(calls).toBe(3);
    expect(signals.every((signal) => signal instanceof AbortSignal)).toBe(true);
  } finally {
    restore();
  }
});

test("fails fast when ComfyUI has no record of the prompt", async () => {
  let calls = 0;
  const restore = stubFetch(() => {
    calls += 1;
    return Response.json({ error: "Job not found" }, { status: 404 });
  });

  try {
    await expect(waitForPrompt("prompt-1", { pollIntervalMs: 1 })).rejects.toThrow(
      "ComfyUI has no record of prompt prompt-1",
    );
    expect(calls).toBe(1);
  } finally {
    restore();
  }
});

test("reports failed, cancelled and imageless jobs", async () => {
  const cases: Array<[unknown, string]> = [
    [{ status: "failed", execution_error: { exception_message: "boom" } }, "ComfyUI generation failed"],
    [{ status: "cancelled", execution_status: { status_str: "error" } }, "ComfyUI generation was cancelled"],
    [{ status: "completed", outputs: { "8": { images: [] } } }, "ComfyUI finished without output images"],
    [{ status: "mystery" }, "ComfyUI returned an unexpected job status: mystery"],
  ];

  for (const [body, message] of cases) {
    const restore = stubFetch(() => Response.json(body));
    try {
      const error = await waitForPrompt("prompt-1", { pollIntervalMs: 1 }).catch((caught) => caught);
      expect(error).toBeInstanceOf(ComfyUIError);
      expect(error.message).toBe(message);
    } finally {
      restore();
    }
  }
});

test("fails when the connection to ComfyUI is refused", async () => {
  let calls = 0;
  const restore = stubFetch(() => {
    calls += 1;
    throw new TypeError("ECONNREFUSED: Unable to connect.");
  });

  try {
    await expect(waitForPrompt("prompt-1", { pollIntervalMs: 1 })).rejects.toThrow("Unable to reach ComfyUI");
    expect(calls).toBe(1);
  } finally {
    restore();
  }
});

test("tolerates a slow poll but gives up after three timeouts in a row", async () => {
  let calls = 0;
  const restore = stubFetch(() => {
    calls += 1;
    if (calls === 1) throw timeoutError();
    return Response.json({ status: "completed", outputs: { "8": { images: [IMAGE] } } });
  });
  try {
    await expect(waitForPrompt("prompt-1", { pollIntervalMs: 1 })).resolves.toMatchObject({ images: [IMAGE] });
    expect(calls).toBe(2);
  } finally {
    restore();
  }

  let stalled = 0;
  const restoreStalled = stubFetch(() => {
    stalled += 1;
    throw timeoutError();
  });
  try {
    await expect(waitForPrompt("prompt-1", { pollIntervalMs: 1 })).rejects.toThrow(
      "ComfyUI job status request timed out 3 times in a row",
    );
    expect(stalled).toBe(3);
  } finally {
    restoreStalled();
  }
});

test("reports each job status change once", async () => {
  const statuses: string[] = ["pending", "pending", "in_progress", "in_progress", "completed"];
  let calls = 0;
  const restore = stubFetch(() => {
    const status = statuses[calls];
    calls += 1;
    if (status === "completed") return Response.json({ status, outputs: { "8": { images: [IMAGE] } } });
    return Response.json({ status });
  });

  try {
    const seen: string[] = [];
    await expect(
      waitForPrompt("prompt-1", { pollIntervalMs: 1, onStatus: (status) => seen.push(status) }),
    ).resolves.toMatchObject({ images: [IMAGE] });
    expect(seen).toEqual(["pending", "in_progress"]);
  } finally {
    restore();
  }
});

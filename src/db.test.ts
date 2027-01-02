import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("history filters by day, paginates and deletes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "image-gen-history-"));
  process.env.DATABASE_PATH = join(dir, "history.sqlite");
  const {
    appendGenerationImages,
    completeGeneration,
    createGeneration,
    deleteGenerations,
    failGeneration,
    getGeneration,
    isValidGenerationDay,
    listGenerations,
    markGenerationStarted,
    setGenerationPromptId,
    updateGenerationProgress,
    closeDb,
    deleteChatConversation,
    getChatConversation,
    listChatConversations,
    saveChatConversation,
    createSketchProject,
    deleteSketchProject,
    getSketchGeneration,
    getSketchProject,
    getSketchProjectDetail,
    listSketchProjects,
    sketchGenerationStore,
    updateSketchProject,
  } = await import("./db");

  try {
    for (let i = 0; i < 5; i++) {
      createGeneration({
        id: `id-${i}`,
        workflow: i % 2 ? "qwen-turbo" : "qwen-base",
        prompt: "test",
        negativePrompt: "",
        params: {
          width: 512,
          height: 512,
          steps: 8,
          batch_size: 1,
          filename_prefix: "test",
        },
        seed: i,
      });
    }

    const side = new Database(process.env.DATABASE_PATH);
    side.run("UPDATE generations SET created_at = ? WHERE id = ?", "2026-01-01T12:00:00.000Z", "id-0");
    side.run("UPDATE generations SET created_at = ? WHERE id = ?", "2026-01-01T23:59:59.000Z", "id-1");
    side.run("UPDATE generations SET created_at = ? WHERE id = ?", "2026-01-02T00:00:00.000Z", "id-2");
    side.close();

    expect(isValidGenerationDay("2026-01-01")).toBe(true);
    expect(isValidGenerationDay("2026-02-30")).toBe(false);

    const dayOne = listGenerations({ limit: 10, offset: 0, date: "2026-01-01" });
    expect(dayOne.total).toBe(2);
    expect(dayOne.generations.map((generation) => generation.id).sort()).toEqual(["id-0", "id-1"]);

    const dayTwo = listGenerations({ limit: 10, offset: 0, date: "2026-01-02" });
    expect(dayTwo.total).toBe(1);

    const filtered = listGenerations({
      limit: 10,
      offset: 0,
      workflow: "qwen-turbo",
      date: "2026-01-01",
    });
    expect(filtered.generations.map((generation) => generation.id)).toEqual(["id-1"]);

    const pageOne = listGenerations({ limit: 2, offset: 0 });
    const pageTwo = listGenerations({ limit: 2, offset: 2 });
    expect(pageOne.total).toBe(5);
    expect(pageOne.generations).toHaveLength(2);
    expect(pageTwo.generations).toHaveLength(2);

    expect(deleteGenerations(["id-0", "id-1", "missing"])).toBe(2);
    expect(listGenerations({ limit: 10, offset: 0 }).total).toBe(3);

    setGenerationPromptId("id-2", "prompt-2");
    expect(getGeneration("id-2")).toMatchObject({
      prompt_id: "prompt-2",
      status: "queued",
      started_at: null,
    });

    markGenerationStarted("id-2");
    const started = getGeneration("id-2")!;
    expect(started.status).toBe("running");
    expect(started.started_at).not.toBeNull();

    markGenerationStarted("id-2");
    updateGenerationProgress("id-2", 3, 8, "KSampler");
    expect(getGeneration("id-2")!.started_at).toBe(started.started_at);

    appendGenerationImages("id-2", [
      { filename: "first.png", subfolder: "", type: "output", seed: 1 },
    ]);
    expect(getGeneration("id-2")).toMatchObject({
      status: "running",
      images: [{ filename: "first.png", seed: 1 }],
    });
    appendGenerationImages("id-2", [
      { filename: "second.png", subfolder: "", type: "output", seed: 2 },
    ]);
    expect(getGeneration("id-2")!.images.map((image) => image.filename)).toEqual([
      "first.png",
      "second.png",
    ]);
    expect(getGeneration("id-2")!.images[0].url.startsWith("/api/image?")).toBe(true);
    expect(getGeneration("id-2")!.images[0].url.includes("type=")).toBe(false);
    expect(getGeneration("id-2")!.images[0].url.includes("subfolder=")).toBe(false);
    appendGenerationImages("id-2", [
      { filename: "clip.mp4", subfolder: "", type: "output" },
    ]);
    expect(getGeneration("id-2")!.images[2].url.startsWith("/api/video?")).toBe(true);
    completeGeneration("id-2", []);
    markGenerationStarted("id-2");
    completeGeneration("id-3", [], {
      startedAt: "2026-01-01T00:00:00.000Z",
      completedAt: "2026-01-01T00:00:02.500Z",
    });
    expect(getGeneration("id-3")).toMatchObject({
      started_at: "2026-01-01T00:00:00.000Z",
      completed_at: "2026-01-01T00:00:02.500Z",
    });
    failGeneration("id-4", "boom");
    expect(listGenerations({ limit: 10, offset: 0, status: "completed" }).total).toBe(2);
    expect(listGenerations({ limit: 10, offset: 0, status: "failed" }).total).toBe(1);
    expect(
      listGenerations({ limit: 10, offset: 0, status: "failed" }).generations.map(
        (generation) => generation.id,
      ),
    ).toEqual(["id-4"]);
    setGenerationPromptId("id-2", "prompt-override");
    expect(getGeneration("id-2")).toMatchObject({
      prompt_id: "prompt-2",
      status: "completed",
      started_at: started.started_at,
    });

    const conversation = {
      id: "chat-1",
      title: "first chat",
      createdAt: 100,
      updatedAt: 200,
      messages: [
        { id: "u1", role: "user" as const, parts: [{ type: "text" as const, text: "hello" }] },
      ],
      meta: { u1: { status: "complete" as const } },
    };
    expect(saveChatConversation(conversation)).toMatchObject({
      id: "chat-1",
      title: "first chat",
      createdAt: 100,
      updatedAt: 200,
      messages: conversation.messages,
    });
    saveChatConversation({
      ...conversation,
      id: "chat-2",
      title: "newer chat",
      createdAt: 150,
      updatedAt: 300,
    });
    expect(listChatConversations().map((item) => item.id)).toEqual(["chat-2", "chat-1"]);
    expect(getChatConversation("chat-1")?.messages).toEqual(conversation.messages);
    expect(
      saveChatConversation({ ...conversation, title: "updated chat", updatedAt: 150 }),
    ).toMatchObject({ title: "updated chat", createdAt: 100, updatedAt: 200 });
    const sideChat = new Database(process.env.DATABASE_PATH);
    const messageRows = sideChat
      .query("SELECT conversation_id, id, position FROM chat_messages ORDER BY conversation_id, position")
      .all();
    sideChat.close();
    expect(messageRows).toEqual([
      { conversation_id: "chat-1", id: "u1", position: 0 },
      { conversation_id: "chat-2", id: "u1", position: 0 },
    ]);
    expect(
      getChatConversation("chat-2"),
    ).toMatchObject({ id: "chat-2", title: "newer chat" });
    saveChatConversation({
      ...conversation,
      id: "chat-stream",
      meta: { u1: { status: "streaming" } },
      updatedAt: 400,
    });
    expect(getChatConversation("chat-stream")?.meta.u1).toEqual({ status: "streaming" });
    expect(deleteChatConversation("chat-1")).toBe(true);
    expect(deleteChatConversation("chat-1")).toBe(false);
    expect(listChatConversations().map((item) => item.id)).toEqual(["chat-stream", "chat-2"]);

    const firstSketch = createSketchProject({
      title: "First",
      description: "cat",
      strokes: [{ mode: "pen", width: 6, points: [{ x: 0.1, y: 0.2 }] }],
    });
    const secondSketch = createSketchProject({ title: "Second", workflow: "dreamlite2-mobile" });
    expect(firstSketch.revision).toBe(1);
    expect(listSketchProjects().map((project) => project.id)).toEqual([
      secondSketch.id,
      firstSketch.id,
    ]);

    const unchangedSketch = updateSketchProject(firstSketch.id, {
      title: firstSketch.title,
      description: firstSketch.description,
      workflow: firstSketch.workflow,
      strokes: firstSketch.strokes,
    });
    expect(unchangedSketch?.revision).toBe(1);

    const updatedSketch = updateSketchProject(firstSketch.id, {
      description: "a cat on a sofa",
      strokes: [{ mode: "pen", width: 8, points: [{ x: 0.2, y: 0.3 }] }],
    });
    expect(updatedSketch?.revision).toBe(2);
    expect(updatedSketch?.description).toBe("a cat on a sofa");
    expect(listSketchProjects()[0].id).toBe(firstSketch.id);

    const sketchGeneration = sketchGenerationStore.createGeneration({
      id: "sketch-gen-1",
      workflow: "dreamlite2",
      prompt: "draw a cat",
      negativePrompt: "",
      params: {
        width: 1024,
        height: 1024,
        steps: 20,
        batch_size: 1,
        filename_prefix: "dreamlite2",
      },
      seed: 7,
      projectId: firstSketch.id,
      projectRevision: updatedSketch!.revision,
    });
    expect(sketchGeneration).toMatchObject({
      id: "sketch-gen-1",
      project_id: firstSketch.id,
      project_revision: 2,
      status: "queued",
    });
    sketchGenerationStore.updateGenerationProgress("sketch-gen-1", 4, 20, "DreamLite2Edit");
    expect(getSketchGeneration("sketch-gen-1")?.progress.percent).toBe(20);
    sketchGenerationStore.completeGeneration("sketch-gen-1", [
      { filename: "sketch.png", subfolder: "", type: "output", seed: 7 },
    ]);
    expect(getSketchProjectDetail(firstSketch.id)?.latest_generation?.images[0].url).toContain(
      "/api/image?filename=sketch.png",
    );
    expect(getGeneration("sketch-gen-1")).toBeUndefined();
    expect(
      listGenerations({ limit: 50, offset: 0 }).generations.some(
        (generation) => generation.id === "sketch-gen-1",
      ),
    ).toBe(false);

    expect(deleteSketchProject(firstSketch.id)).toBe(true);
    expect(getSketchGeneration("sketch-gen-1")).toBeUndefined();
    expect(getSketchProject(firstSketch.id)).toBeUndefined();
    expect(listSketchProjects().map((project) => project.id)).toEqual([secondSketch.id]);
  } finally {
    closeDb();
    rmSync(dir, { recursive: true, force: true });
  }
});

import { expect, test } from "bun:test";
import { createMaskProviderMetadata } from "../../chat/maskAttachment";
import type { UIMessage } from "ai";
import {
  generationIdsFromMessages,
  lastTurnHasQueuedGeneration,
  isMaskFilePart,
  messageFileParts,
  messageText,
  sourceImageFileParts,
  toolOutputError,
  toolOutputGenerationId,
  type GenerateImageToolPart,
  type ReadImageToolPart,
} from "./messages";

const IMAGE_ID = "123e4567-e89b-42d3-a456-426614174000.png";
const GEN_1 = "123e4567-e89b-42d3-a456-426614174001";
const GEN_2 = "123e4567-e89b-42d3-a456-426614174002";

function toolPart(generationId: string, toolCallId = "call-1"): GenerateImageToolPart {
  return {
    type: "tool-generate_image",
    toolCallId,
    state: "output-available",
    input: { prompt: "x" },
    output: { ok: true, generation_id: generationId },
  };
}

test("extracts text, file parts and generation ids from messages", () => {
  const messages: UIMessage[] = [
    {
      id: "u1",
      role: "user",
      parts: [
        { type: "text", text: "hello" },
        { type: "file", mediaType: "image/png", url: `/api/chat/images/${IMAGE_ID}`, filename: "ref.png" },
      ],
    },
    {
      id: "a1",
      role: "assistant",
      parts: [
        { type: "text", text: "queued" },
        toolPart(GEN_1) as UIMessage["parts"][number],
        toolPart(GEN_1, "call-2") as UIMessage["parts"][number],
        toolPart(GEN_2, "call-3") as UIMessage["parts"][number],
        {
          type: "tool-read_image",
          toolCallId: "call-4",
          state: "output-available",
          input: { generation_id: GEN_2 },
          output: { ok: true, generation_id: GEN_2, status: "completed" },
        } satisfies ReadImageToolPart as UIMessage["parts"][number],
      ],
    },
  ];
  expect(messageText(messages[0])).toBe("hello");
  expect(messageFileParts(messages[0])).toHaveLength(1);
  expect(generationIdsFromMessages(messages)).toEqual([GEN_1, GEN_2]);
  expect(toolOutputGenerationId(toolPart(GEN_1))).toBe(GEN_1);
  expect(toolOutputGenerationId({ ...toolPart(GEN_1), output: { ok: true, generation_id: "bad" } })).toBeNull();
  expect(toolOutputError({ ...toolPart(GEN_1), output: { ok: false, error: "nope" } })).toBe("nope");
  expect(toolOutputError({ ...toolPart(GEN_1), state: "output-error", errorText: "broken" })).toBe("broken");
});

test("detects queued generations only in the current turn", () => {
  const previousTurn: UIMessage[] = [
    { id: "u1", role: "user", parts: [{ type: "text", text: "first" }] },
    { id: "a1", role: "assistant", parts: [toolPart(GEN_1) as UIMessage["parts"][number]] },
  ];
  expect(lastTurnHasQueuedGeneration(previousTurn)).toBe(true);
  expect(
    lastTurnHasQueuedGeneration([
      ...previousTurn,
      { id: "u2", role: "user", parts: [{ type: "text", text: "second" }] },
    ]),
  ).toBe(false);
  expect(
    lastTurnHasQueuedGeneration([
      ...previousTurn,
      { id: "u2", role: "user", parts: [{ type: "text", text: "second" }] },
      { id: "a2", role: "assistant", parts: [{ type: "text", text: "failed" }] },
    ]),
  ).toBe(false);
  expect(
    lastTurnHasQueuedGeneration([
      ...previousTurn,
      { id: "u2", role: "user", parts: [{ type: "text", text: "second" }] },
      { id: "a2", role: "assistant", parts: [toolPart(GEN_2, "call-2") as UIMessage["parts"][number]] },
    ]),
  ).toBe(true);
});

test("reads mask markers and keeps masks out of source image parts", () => {
  const message: UIMessage = {
    id: "u1",
    role: "user",
    parts: [
      {
        type: "file",
        mediaType: "image/png",
        url: `/api/chat/images/${IMAGE_ID}`,
        providerMetadata: createMaskProviderMetadata(),
      },
      {
        type: "file",
        mediaType: "image/jpeg",
        url: `/api/chat/images/${IMAGE_ID.replace(".png", ".jpg")}`,
      },
    ],
  };
  const files = messageFileParts(message);
  expect(files).toHaveLength(2);
  expect(isMaskFilePart(files[0])).toBe(true);
  expect(isMaskFilePart(files[1])).toBe(false);
  expect(sourceImageFileParts(message)).toEqual([files[1]]);
});

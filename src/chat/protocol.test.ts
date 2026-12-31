import { expect, test } from "bun:test";
import { createMaskProviderMetadata } from "./maskAttachment";
import {
  ChatValidationError,
  MAX_MESSAGE_CHARS,
  attachmentIdFromUrl,
  isSafeAttachmentId,
  parseChatRequest,
} from "./protocol";

const IMAGE_ID = "123e4567-e89b-12d3-a456-426614174000.png";
const IMAGE_ID_2 = "123e4567-e89b-42d3-a456-426614174001.jpg";
const GENERATION_ID = "123e4567-e89b-42d3-a456-426614174002";

function userMessage(parts: unknown[], id = "u1") {
  return { id, role: "user", parts };
}

test("accepts valid user and assistant UIMessage histories", () => {
  const parsed = parseChatRequest({
    messages: [
      userMessage([
        { type: "text", text: "make it blue" },
        { type: "file", mediaType: "image/png", url: `/api/chat/images/${IMAGE_ID}`, filename: "ref.png" },
      ]),
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "step-start" },
          {
            type: "tool-generate_image",
            toolCallId: "call-1",
            state: "output-available",
            input: { prompt: "make it blue", workflow: "qwen-turbo", steppe_scale: 2, unknown: "drop" },
            output: { ok: true, generation_id: GENERATION_ID, status: "queued" },
          },
        ],
      },
      userMessage([{ type: "text", text: "next" }], "u2"),
    ],
  });
  expect(parsed.messages).toHaveLength(3);
  const toolPart = parsed.messages[1].parts[1] as { input: Record<string, unknown> };
  expect(toolPart.input).toEqual({ prompt: "make it blue", workflow: "qwen-turbo", steppe_scale: 2 });
  expect(attachmentIdFromUrl(`/api/chat/images/${IMAGE_ID}`)).toBe(IMAGE_ID);
  expect(isSafeAttachmentId(IMAGE_ID)).toBe(true);
});

test("preserves reasoning parts on assistant messages", () => {
  const parsed = parseChatRequest({
    messages: [
      userMessage([{ type: "text", text: "draw" }], "u1"),
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "reasoning", id: "r1", text: "Planning the image." },
          { type: "text", text: "Done" },
        ],
      },
      userMessage([{ type: "text", text: "next" }], "u2"),
    ],
  });
  expect(parsed.messages[1].parts[0]).toEqual({
    type: "reasoning",
    id: "r1",
    text: "Planning the image.",
  });
  expect(() =>
    parseChatRequest({
      messages: [
        userMessage([{ type: "reasoning", text: "not allowed" }], "u1"),
      ],
    }),
  ).toThrow(ChatValidationError);
});

test("preserves read_image tool parts and their summary output", () => {
  const parsed = parseChatRequest({
    messages: [
      userMessage([{ type: "text", text: "make it" }], "u1"),
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-read_image",
            toolCallId: "call-2",
            state: "output-available",
            input: { generation_id: GENERATION_ID, image_index: 0 },
            output: {
              ok: true,
              generation_id: GENERATION_ID,
              image_index: 0,
              filename: "result.png",
              mime: "image/png",
              message: "Image loaded for inspection.",
              data: "drop-me",
            },
          },
        ],
      },
      userMessage([{ type: "text", text: "what is in it?" }], "u2"),
    ],
  });
  const part = parsed.messages[1].parts[0] as {
    type: string;
    input: Record<string, unknown>;
    output: Record<string, unknown>;
  };
  expect(part.type).toBe("tool-read_image");
  expect(part.input).toEqual({ generation_id: GENERATION_ID, image_index: 0 });
  expect(part.output).toEqual({
    ok: true,
    generation_id: GENERATION_ID,
    image_index: 0,
    filename: "result.png",
    mime: "image/png",
    message: "Image loaded for inspection.",
  });
});

test("accepts an in-progress tool part in a stopped assistant message", () => {
  const parsed = parseChatRequest({
    messages: [
      userMessage([{ type: "text", text: "first" }], "u1"),
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-generate_image",
            toolCallId: "call-1",
            state: "input-streaming",
            input: { prompt: "partial" },
          },
        ],
      },
      userMessage([{ type: "text", text: "continue" }], "u2"),
    ],
  });
  expect(parsed.messages[1].parts[0]).toMatchObject({
    type: "tool-generate_image",
    state: "input-streaming",
  });
});

test("rejects malformed roles, parts, URLs and limits", () => {
  expect(() => parseChatRequest({})).toThrow(ChatValidationError);
  expect(() => parseChatRequest({ messages: [] })).toThrow(ChatValidationError);
  expect(() => parseChatRequest({ messages: [{ id: "s1", role: "system", parts: [{ type: "text", text: "x" }] }] })).toThrow(ChatValidationError);
  expect(() => parseChatRequest({ messages: [userMessage([{ type: "text", text: "x" }]), { id: "a1", role: "assistant", parts: [{ type: "text", text: "ok" }] }] })).toThrow(ChatValidationError);
  expect(() => parseChatRequest({ messages: [userMessage([{ type: "image", url: "x" }])] })).toThrow(ChatValidationError);
  expect(() => parseChatRequest({ messages: [userMessage([{ type: "file", mediaType: "image/png", url: "https://evil.test/x.png" }])] })).toThrow(ChatValidationError);
  expect(() => parseChatRequest({ messages: [userMessage([{ type: "text", text: "x".repeat(MAX_MESSAGE_CHARS + 1) }])] })).toThrow(ChatValidationError);
  expect(() =>
    parseChatRequest({
      messages: [
        userMessage(
          Array.from({ length: 5 }, (_, index) => ({
            type: "file",
            mediaType: "image/png",
            url: `/api/chat/images/${IMAGE_ID}`,
            filename: `${index}.png`,
          })),
        ),
      ],
    }),
  ).toThrow(ChatValidationError);
  expect(() =>
    parseChatRequest({
      messages: [
        userMessage([{ type: "text", text: "look" }]),
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-generate_image",
              toolCallId: "call-1",
              state: "output-available",
              input: { prompt: "x" },
              output: { ok: true, generation_id: "not-a-generation" },
            },
          ],
        },
        userMessage([{ type: "text", text: "next" }], "u2"),
      ],
    }),
  ).toThrow(ChatValidationError);
});

test("rejects unknown tool parts and more than eight unique attachments", () => {
  expect(() =>
    parseChatRequest({
      messages: [
        userMessage([{ type: "text", text: "x" }]),
        { id: "a1", role: "assistant", parts: [{ type: "tool-other", toolCallId: "c", state: "output-available" }] },
      ],
    }),
  ).toThrow(ChatValidationError);

  const ids = Array.from({ length: 9 }, (_, index) => {
    const suffix = String(index).padStart(12, "0");
    return `123e4567-e89b-42d3-a456-${suffix}.png`;
  });
  expect(() =>
    parseChatRequest({
      messages: [
        userMessage(ids.slice(0, 4).map((id) => ({ type: "file", mediaType: "image/png", url: `/api/chat/images/${id}` }))),
        userMessage(ids.slice(4, 8).map((id) => ({ type: "file", mediaType: "image/png", url: `/api/chat/images/${id}` })), "u2"),
        userMessage([{ type: "file", mediaType: "image/png", url: `/api/chat/images/${ids[8]}` }], "u3"),
      ],
    }),
  ).toThrow(ChatValidationError);
  expect(attachmentIdFromUrl(`/api/chat/images/${IMAGE_ID_2}`)).toBe(IMAGE_ID_2);
});

test("preserves only the narrow mask marker on PNG file parts", () => {
  const parsed = parseChatRequest({
    messages: [
      userMessage([
        {
          type: "file",
          mediaType: "image/png",
          url: `/api/chat/images/${IMAGE_ID}`,
          providerMetadata: { artstudio: { role: "mask" }, other: { keep: false } },
        },
      ]),
    ],
  });
  const part = parsed.messages[0].parts[0] as { providerMetadata?: unknown };
  expect(part.providerMetadata).toEqual(createMaskProviderMetadata());
});

test("rejects malformed, non-PNG and duplicate mask markers", () => {
  const file = (extra: Record<string, unknown> = {}) => ({
    type: "file",
    mediaType: "image/png",
    url: `/api/chat/images/${IMAGE_ID}`,
    ...extra,
  });
  expect(() =>
    parseChatRequest({ messages: [userMessage([file({ providerMetadata: "bad" })])] }),
  ).toThrow(ChatValidationError);
  expect(() =>
    parseChatRequest({
      messages: [userMessage([file({ providerMetadata: { artstudio: { role: "source" } } })])],
    }),
  ).toThrow(ChatValidationError);
  expect(() =>
    parseChatRequest({
      messages: [userMessage([file({ providerMetadata: { artstudio: { role: "mask", x: 1 } } })])],
    }),
  ).toThrow(ChatValidationError);
  expect(() =>
    parseChatRequest({
      messages: [
        userMessage([
          {
            type: "file",
            mediaType: "image/jpeg",
            url: `/api/chat/images/${IMAGE_ID_2}`,
            providerMetadata: createMaskProviderMetadata(),
          },
        ]),
      ],
    }),
  ).toThrow(ChatValidationError);
  expect(() =>
    parseChatRequest({
      messages: [
        userMessage([
          file({ providerMetadata: createMaskProviderMetadata() }),
          file({ providerMetadata: createMaskProviderMetadata() }),
        ]),
      ],
    }),
  ).toThrow(ChatValidationError);
});

test("keeps mask_image_id in persisted tool input", () => {
  const parsed = parseChatRequest({
    messages: [
      userMessage([{ type: "text", text: "edit" }], "u1"),
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-generate_image",
            toolCallId: "call-1",
            state: "output-available",
            input: {
              prompt: "edit",
              input_image_ids: [IMAGE_ID],
              mask_image_id: IMAGE_ID_2,
            },
            output: { ok: true, generation_id: GENERATION_ID },
          },
        ],
      },
      userMessage([{ type: "text", text: "next" }], "u2"),
    ],
  });
  const part = parsed.messages[1].parts[0] as { input: Record<string, unknown> };
  expect(part.input).toEqual({
    prompt: "edit",
    input_image_ids: [IMAGE_ID],
    mask_image_id: IMAGE_ID_2,
  });
});

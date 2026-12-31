import { expect, test } from "bun:test";
import type { UIMessage } from "ai";
import { createMaskProviderMetadata } from "./maskAttachment";
import { buildModelMessagesInput } from "./service";

const SOURCE_ID = "123e4567-e89b-42d3-a456-426614174000.png";
const MASK_ID = "123e4567-e89b-42d3-a456-426614174001.png";

test("adds a mask note and keeps mask content in model messages", () => {
  const messages: UIMessage[] = [
    {
      id: "u1",
      role: "user",
      parts: [
        { type: "text", text: "replace the sign" },
        {
          type: "file",
          mediaType: "image/png",
          url: `/api/chat/images/${SOURCE_ID}`,
        },
        {
          type: "file",
          mediaType: "image/png",
          url: `/api/chat/images/${MASK_ID}`,
          providerMetadata: createMaskProviderMetadata(),
        },
      ],
    },
  ];
  const attachments = new Map([
    [
      SOURCE_ID,
      { dataUrl: "data:image/png;base64,SOURCE", mime: "image/png", size: 6 },
    ],
    [
      MASK_ID,
      { dataUrl: "data:image/png;base64,MASK", mime: "image/png", size: 4, isMask: true },
    ],
  ]);
  const input = buildModelMessagesInput(messages, attachments);
  const parts = input[0].parts;
  const note = parts.find((part) => part.type === "text" && part.text.includes("image id:"));
  expect(note && note.type === "text" ? note.text : "").toBe(
    `[Attached image id: ${SOURCE_ID}]\n[Mask image id: ${MASK_ID}]`,
  );
  const files = parts.filter((part) => part.type === "file");
  expect(files).toHaveLength(2);
  expect(files[1].url).toBe("data:image/png;base64,MASK");
  expect((files[1] as { providerMetadata?: unknown }).providerMetadata).toBeUndefined();
  expect(attachments.get(MASK_ID)?.isMask).toBe(true);
});

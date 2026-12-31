import { expect, test } from "bun:test";
import { buildMaskEditPayload } from "./api";

test("builds a mask edit payload with a normalized canvas size", () => {
  expect(
    buildMaskEditPayload({
      workflow: "qwen-turbo",
      prompt: "replace the sign",
      width: 1000,
      height: 1000,
      sourceDataUrl: "data:image/png;base64,source",
      maskDataUrl: "data:image/png;base64,mask",
    }),
  ).toEqual({
    workflow: "qwen-turbo",
    prompt: "replace the sign",
    width: 1008,
    height: 1008,
    input_images: ["data:image/png;base64,source"],
    mask_image: "data:image/png;base64,mask",
  });
});

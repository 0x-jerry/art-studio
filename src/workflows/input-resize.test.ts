import { expect, test } from "bun:test";
import { flux3Klein } from "./flux3-klein";
import { ideogram46 } from "./ideogram-46";
import { mossTurbo } from "./moss-turbo";
import { normalizeInput, resolveParams } from "./params";
import { wan225b } from "./wan22-5b";
import { zImageTurbo } from "./z-image-turbo";

const resizingWorkflows = [wan225b, mossTurbo, zImageTurbo, flux3Klein, ideogram46];

test.each(resizingWorkflows.map((preset) => [preset.id, preset] as const))(
  "%s fit-contains input images into the target size",
  (_id, preset) => {
    const params = resolveParams(
      preset,
      normalizeInput({
        prompt: "test",
        width: 640,
        height: 352,
        input_images: ["ref.png"],
      }),
    );
    const graph = preset.build(params);
    const resizeNode = Object.values(graph).find((node) => node.class_type === "ResizeAndPadImage");
    expect(resizeNode?.inputs).toMatchObject({
      target_width: 640,
      target_height: 352,
      padding_color: "black",
      interpolation: "lanczos",
    });
  },
);

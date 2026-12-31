import type { ComfyNode } from "../comfyui/client";

export type NodeRef = [string, number];

export function addMaskCanvas(input: {
  source: NodeRef;
  sourceAlpha: NodeRef;
  maskImage: string;
  width: number;
  height: number;
  idPrefix?: string;
}): {
  sourceCanvas: NodeRef;
  compositeSource: NodeRef;
  mask: NodeRef;
  nodes: Record<string, ComfyNode>;
} {
  const prefix = input.idPrefix ?? "mask";
  const sourceId = `${prefix}_source`;
  const alphaToImageId = `${prefix}_source_alpha_to_image`;
  const alphaResizeId = `${prefix}_source_alpha_resize`;
  const alphaToMaskId = `${prefix}_source_alpha_to_mask`;
  const sourceRgbaId = `${prefix}_source_rgba`;
  const maskLoadId = `${prefix}_mask_load`;
  const maskResizeId = `${prefix}_mask_resize`;
  const maskToMaskId = `${prefix}_mask_to_mask`;
  const nodes: Record<string, ComfyNode> = {
    [sourceId]: {
      class_type: "ResizeAndPadImage",
      inputs: {
        image: input.source,
        target_width: input.width,
        target_height: input.height,
        padding_color: "black",
        interpolation: "lanczos",
      },
    },
    [alphaToImageId]: {
      class_type: "MaskToImage",
      inputs: { mask: input.sourceAlpha },
    },
    [alphaResizeId]: {
      class_type: "ResizeAndPadImage",
      inputs: {
        image: [alphaToImageId, 0],
        target_width: input.width,
        target_height: input.height,
        padding_color: "black",
        interpolation: "bilinear",
      },
    },
    [alphaToMaskId]: {
      class_type: "ImageToMask",
      inputs: { image: [alphaResizeId, 0], channel: "red" },
    },
    [sourceRgbaId]: {
      class_type: "JoinImageWithAlpha",
      inputs: { image: [sourceId, 0], alpha: [alphaToMaskId, 0] },
    },
    [maskLoadId]: {
      class_type: "LoadImage",
      inputs: { image: input.maskImage },
    },
    [maskResizeId]: {
      class_type: "ResizeAndPadImage",
      inputs: {
        image: [maskLoadId, 0],
        target_width: input.width,
        target_height: input.height,
        padding_color: "black",
        interpolation: "bilinear",
      },
    },
    [maskToMaskId]: {
      class_type: "ImageToMask",
      inputs: { image: [maskResizeId, 0], channel: "red" },
    },
  };
  return {
    sourceCanvas: [sourceId, 0],
    compositeSource: [sourceRgbaId, 0],
    mask: [maskToMaskId, 0],
    nodes,
  };
}

export function addMaskedLatent(input: {
  nodes: Record<string, ComfyNode>;
  sourceCanvas: NodeRef;
  mask: NodeRef;
  vae: NodeRef;
  idPrefix?: string;
}): NodeRef {
  const prefix = input.idPrefix ?? "mask";
  const encodeId = `${prefix}_latent_encode`;
  const noiseId = `${prefix}_latent_noise`;
  input.nodes[encodeId] = {
    class_type: "VAEEncode",
    inputs: { pixels: input.sourceCanvas, vae: input.vae },
  };
  input.nodes[noiseId] = {
    class_type: "SetLatentNoiseMask",
    inputs: { samples: [encodeId, 0], mask: input.mask },
  };
  return [noiseId, 0];
}

export function addMaskedComposite(input: {
  nodes: Record<string, ComfyNode>;
  sourceCanvas: NodeRef;
  generated: NodeRef;
  mask: NodeRef;
  idPrefix?: string;
}): NodeRef {
  const prefix = input.idPrefix ?? "mask";
  const compositeId = `${prefix}_composite`;
  input.nodes[compositeId] = {
    class_type: "ImageCompositeMasked",
    inputs: {
      destination: input.sourceCanvas,
      source: input.generated,
      x: 0,
      y: 0,
      resize_source: false,
      mask: input.mask,
    },
  };
  return [compositeId, 0];
}

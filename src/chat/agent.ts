import {
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  toUIMessageStream,
  type ModelMessage,
  type UIMessage,
  type UIMessageChunk,
} from "ai";
import { createChatModel, toSafeChatError, type LlmConfig } from "./config";
import { createImageTool, defaultWorkflowId, editWorkflows, imageWorkflows } from "./imageTool";
import { createReadImageTool } from "./readImageTool";
import { MAX_COMPLETION_STEPS } from "./protocol";

export type PreparedChatTurn = {
  config: LlmConfig;
  messages: UIMessage[];
  modelMessages: ModelMessage[];
  tools: {
    generate_image: ReturnType<typeof createImageTool>;
    read_image: ReturnType<typeof createReadImageTool>;
  };
};

function buildSystemPrompt(): string {
  const workflows = imageWorkflows();
  const edits = editWorkflows().map((workflow) => workflow.id);
  const workflowList = workflows
    .map(
      (workflow) =>
        `${workflow.id} (${workflow.name}; tags: ${workflow.tags.join(", ")}; max_input_images: ${workflow.max_input_images}; supports_denoise: ${workflow.supports_denoise}; supports_mask: ${workflow.supports_mask}; steppe_scales: ${workflow.steppe_scales.join(", ") || "none"})`,
    )
    .join("; ");
  return [
    "You are Art Studio's image-generation assistant. Help the user create and edit images.",
    `Available image workflows: ${workflowList || "none"}.`,
    `Default workflow: ${defaultWorkflowId() ?? "none"}.`,
    `Workflows that accept reference images: ${edits.join(", ") || "none"}.`,
    "Call generate_image when the user asks to create an image or edit/reference an attached image. It waits until the generation finishes and returns the completed result.",
    "Use exact workflow ids from the list. When input_image_ids are supplied, choose an i2i workflow. Omit optional parameters unless the user asked for them.",
    "Only use attachment ids that appear in the conversation as [Attached image id: ...] or [Mask image id: ...]. Never invent ids.",
    "When the user supplies a [Mask image id: ...], pass it as mask_image_id with the source image in input_image_ids. Never include the mask id in input_image_ids, choose a workflow whose supports_mask is true, and never combine a mask with steppe_scale 2 or 4.",
    "denoise is ignored by reference-edit workflows; use resolution only when relevant.",
    "Set steppe_scale to 2 or 4 only when the user asks to upscale (including a 'Steppe upscale: N×' prompt note) and the chosen workflow lists steppe_scales; omit it otherwise.",
    "After generate_image completes, summarize the result (prompt, workflow, seed). If it fails, tell the user the error instead of claiming the image is finished.",
    "Call read_image with the generation_id from generate_image when you need to inspect the completed result; if it is still generating, tell the user it is still in progress.",
    "Reply in the user's language. Do not mention internal tool or schema details.",
  ].join("\n");
}

export type ChatAgentStreamOptions = {
  signal?: AbortSignal;
  model?: ReturnType<typeof createChatModel>;
};

export function createChatAgentStream(
  input: PreparedChatTurn,
  options: ChatAgentStreamOptions = {},
): ReadableStream<UIMessageChunk> {
  const result = streamText({
    model: options.model ?? createChatModel(input.config),
    system: buildSystemPrompt(),
    messages: input.modelMessages,
    tools: input.tools,
    toolChoice: "auto",
    ...(input.config.reasoningEffort ? { reasoning: input.config.reasoningEffort } : {}),
    stopWhen: stepCountIs(MAX_COMPLETION_STEPS),
    abortSignal: options.signal,
    onError: () => {},
  });

  return toUIMessageStream({
    stream: result.stream,
    tools: input.tools,
    originalMessages: input.messages,
    generateMessageId: () => crypto.randomUUID(),
    onError: toSafeChatError,
  });
}

export function createChatAgentResponse(
  input: PreparedChatTurn,
  options: ChatAgentStreamOptions = {},
): Response {
  return createUIMessageStreamResponse({
    stream: createChatAgentStream(input, options),
    headers: { "Cache-Control": "no-cache" },
  });
}

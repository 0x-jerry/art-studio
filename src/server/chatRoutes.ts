import { ChatAttachmentError, readChatImage, saveChatImages } from "../chat/attachments";
import { MAX_ATTACHMENT_BYTES, ChatValidationError, MAX_ATTACHMENTS_PER_MESSAGE } from "../chat/protocol";
import { ChatProviderError, listProviderModels, saveChatConfig } from "../chat/config";
import { parseConversationInput } from "../chat/conversations";
import { deleteChatConversation, saveChatConversation } from "../db";
import {
  ChatHttpError,
  chatConfig,
  discardChatTurn,
  getChatConversationView,
  isChatTurnActive,
  listChatConversationViews,
  startChatTurn,
  stopChatTurn,
} from "../chat/service";
import { ChatTurnBusyError } from "../chat/turns";
import { forbiddenResponse, isSameOrigin } from "./origin";

type Handler = (req: Bun.BunRequest<string>) => Response | Promise<Response>;

const LOCAL_HEADERS = { "Cache-Control": "no-store" };

function chatJson(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { ...LOCAL_HEADERS, ...headers } });
}

async function readJsonObject(req: Bun.BunRequest<string>): Promise<Record<string, unknown> | null> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  return body as Record<string, unknown>;
}

function chatApi(handler: Handler): Handler {
  return async (req) => {
    if (!isSameOrigin(req)) return forbiddenResponse();
    console.log(`${req.method} ${new URL(req.url).pathname}`);
    try {
      return await handler(req);
    } catch (error) {
      if (error instanceof ChatValidationError) {
        return chatJson({ error: error.message }, 400);
      }
      if (error instanceof ChatTurnBusyError) {
        return chatJson({ error: error.message }, 409);
      }
      if (error instanceof ChatAttachmentError || error instanceof ChatHttpError || error instanceof ChatProviderError) {
        return chatJson({ error: error.message }, error.status);
      }
      console.error("Chat request failed:", error instanceof Error ? error.name : "unknown");
      return chatJson({ error: "Internal server error" }, 500);
    }
  };
}

export const chatRoutes = {
  "/api/chat/config": {
    GET: chatApi(() => chatJson(chatConfig())),
    PUT: chatApi(async (req) => {
      const body = await readJsonObject(req);
      if (!body) return chatJson({ error: "Request body must be valid JSON" }, 400);
      return chatJson(saveChatConfig(body));
    }),
  },

  "/api/chat/conversations": {
    GET: chatApi(() => chatJson({ conversations: listChatConversationViews() })),
  },

  "/api/chat/conversations/:id": {
    GET: chatApi((req) => {
      const conversation = getChatConversationView(req.params.id);
      if (!conversation) return chatJson({ error: "Conversation not found" }, 404);
      return chatJson({ conversation });
    }),
    PUT: chatApi(async (req) => {
      if (isChatTurnActive(req.params.id)) {
        return chatJson({ error: "Conversation is currently generating" }, 409);
      }
      const body = await readJsonObject(req);
      if (!body) return chatJson({ error: "Request body must be valid JSON" }, 400);
      const conversation = parseConversationInput(req.params.id, body);
      return chatJson(saveChatConversation(conversation));
    }),
    DELETE: chatApi(async (req) => {
      discardChatTurn(req.params.id);
      if (!deleteChatConversation(req.params.id)) {
        return chatJson({ error: "Conversation not found" }, 404);
      }
      return chatJson({ deleted: true });
    }),
  },

  "/api/chat/conversations/:id/stop": {
    POST: chatApi((req) => chatJson({ stopped: stopChatTurn(req.params.id) })),
  },

  "/api/chat/models": {
    POST: chatApi(async (req) => {
      const body = await readJsonObject(req);
      if (!body) return chatJson({ error: "Request body must be valid JSON" }, 400);
      const models = await listProviderModels(body);
      return chatJson({ models });
    }),
  },

  "/api/chat/images": {
    POST: chatApi(async (req) => {
      const contentLength = Number(req.headers.get("content-length") ?? 0);
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_ATTACHMENT_BYTES * MAX_ATTACHMENTS_PER_MESSAGE + 1024 * 1024
      ) {
        return chatJson({ error: "Upload is too large" }, 413);
      }
      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        return chatJson({ error: "Request body must be multipart form data" }, 400);
      }
      const entries = form.getAll("images");
      if (
        entries.length === 0 ||
        entries.length > MAX_ATTACHMENTS_PER_MESSAGE ||
        !entries.every((entry) => entry instanceof File)
      ) {
        return chatJson(
          { error: `Upload 1-${MAX_ATTACHMENTS_PER_MESSAGE} images in the images field` },
          400,
        );
      }
      const images = await saveChatImages(entries as File[]);
      return chatJson({ images });
    }),
  },

  "/api/chat/images/:id": {
    GET: chatApi(async (req) => {
      const { file, mime } = await readChatImage(req.params.id);
      return new Response(file, {
        headers: {
          "Content-Type": mime,
          "Cache-Control": "private, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }),
  },

  "/api/chat": {
    POST: chatApi(async (req) => {
      const body = await readJsonObject(req);
      if (!body) return chatJson({ error: "Request body must be valid JSON" }, 400);
      const conversation = await startChatTurn(body);
      return chatJson({ conversation }, 202);
    }),
  },
};

export function chatFallback(req: Bun.BunRequest<string>): Response {
  if (!isSameOrigin(req)) return forbiddenResponse();
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: LOCAL_HEADERS });
  }
  return chatJson({ error: "Not found" }, 404);
}

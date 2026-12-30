export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return origin === new URL(req.url).origin;
  } catch {
    return false;
  }
}

export function forbiddenResponse(): Response {
  return Response.json(
    { error: "Cross-origin requests are not allowed" },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

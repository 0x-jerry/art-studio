import { expect, test } from "bun:test";
import { forbiddenResponse, isSameOrigin } from "./origin";

test("allows same-origin and originless requests, rejects cross-origin", () => {
  const same = new Request("http://127.0.0.1:8080/api/chat", {
    headers: { Origin: "http://127.0.0.1:8080" },
  });
  const cross = new Request("http://127.0.0.1:8080/api/chat", {
    headers: { Origin: "http://evil.example" },
  });
  const originless = new Request("http://127.0.0.1:8080/api/chat");
  expect(isSameOrigin(same)).toBe(true);
  expect(isSameOrigin(cross)).toBe(false);
  expect(isSameOrigin(originless)).toBe(true);
});

test("forbidden response has no CORS headers", () => {
  const response = forbiddenResponse();
  expect(response.status).toBe(403);
  expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

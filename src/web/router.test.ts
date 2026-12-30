import { expect, test } from "bun:test";
import { routeFromPathname } from "./router";

test("root renders the welcome route", () => {
  expect(routeFromPathname("/")).toBe("welcome");
});

test("/history renders the history route", () => {
  expect(routeFromPathname("/history")).toBe("history");
});

test("/history/ normalizes to the history route", () => {
  expect(routeFromPathname("/history/")).toBe("history");
});

test("unknown paths fall back to welcome on the client", () => {
  expect(routeFromPathname("/anything-else")).toBe("welcome");
});

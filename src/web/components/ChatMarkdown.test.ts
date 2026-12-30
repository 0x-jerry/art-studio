import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMarkdown } from "./ChatMarkdown";

test("renders markdown blocks and escapes raw HTML", () => {
  const html = renderToStaticMarkup(
    createElement(
      ChatMarkdown,
      null,
      "**bold**\n\n- one\n- two\n\n<script>alert(1)</script>",
    ),
  );
  expect(html).toContain('data-streamdown="strong">bold');
  expect(html).toContain('data-streamdown="unordered-list"');
  expect(html).not.toContain("<script>");
  expect(html).toContain("&lt;script&gt;");
});

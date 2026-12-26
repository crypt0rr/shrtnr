import assert from "node:assert/strict";
import { test } from "node:test";
import { html } from "../../src/pages.ts";

test("values are escaped, in text and in attributes", () => {
  const nasty = `<script>alert("1" + '2')</script> & more`;
  assert.equal(
    html`<p title="${nasty}">${nasty}</p>`.text,
    `<p title="&lt;script&gt;alert(&quot;1&quot; + &#39;2&#39;)&lt;/script&gt; &amp; more">` +
      `&lt;script&gt;alert(&quot;1&quot; + &#39;2&#39;)&lt;/script&gt; &amp; more</p>`,
  );
});

test("nested templates and lists are not escaped twice", () => {
  const items = ["<a>", "b"].map((item) => html`<li>${item}</li>`);
  assert.equal(html`<ul>${items}</ul>`.text, "<ul><li>&lt;a&gt;</li><li>b</li></ul>");
});

test("missing values leave nothing behind, but zero is a value", () => {
  assert.equal(html`[${undefined}${null}${false}${""}${0}]`.text, "[0]");
});

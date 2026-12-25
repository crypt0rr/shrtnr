import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDestination, checkExpiry, checkSlug, isSlug, randomSlug, utcDay } from "../../src/validate.ts";

const HOST = "go.example.com";

test("destinations are saved in the URL standard's spelling", () => {
  const cases: [string, string][] = [
    ["https://example.org/guide?lang=en#install", "https://example.org/guide?lang=en#install"],
    ["  HTTPS://Example.ORG\n", "https://example.org/"],
    ["http://example.org:80/a b?q=ü", "http://example.org/a%20b?q=%C3%BC"],
    ["https://bücher.example/", "https://xn--bcher-kva.example/"],
    ["https://example.org/a\nb", "https://example.org/ab"],
    ["http://192.0.2.1:8080/", "http://192.0.2.1:8080/"],
    ["https://go.example.com.evil.example/", "https://go.example.com.evil.example/"],
    ["https://sub.go.example.com/", "https://sub.go.example.com/"],
    [`https://example.org/${"a".repeat(8172)}`, `https://example.org/${"a".repeat(8172)}`], // 8,192 characters
  ];
  for (const [typed, saved] of cases) assert.deepEqual(checkDestination(typed, HOST), { value: saved });
});

test("anything else is refused, and the text comes back as it was typed", () => {
  const cases: [RegExp, string[]][] = [
    [/Enter the address/, [""]],
    [
      /starts with https:/,
      ["example.org", "/guide", "//example.org", "https:example.org", "https://", "https://a b/", "ftp://example.org/",
        "javascript:alert(1)//https://", "data:text/html,x", "mailto:me@example.org", "about:blank"],
    ],
    [/user name and password/, ["https://me@example.org/", "https://me:secret@example.org/", "https://:secret@example.org/"]],
    [
      /in circles/,
      ["https://go.example.com/guide", "http://GO.EXAMPLE.COM:8443/", "https://go.example.com./", "https://go。example。com/"],
    ],
    [/too long/, [`https://example.org/${"a".repeat(8173)}`, `https://example.org/${"ü".repeat(2000)}`]],
  ];
  for (const [error, inputs] of cases) {
    for (const input of inputs) {
      const checked = checkDestination(input, HOST);
      assert.match(checked.error ?? "", error, input);
      assert.equal(checked.value, input);
    }
  }
});

test("custom slugs", () => {
  const good: [string, string][] = [
    ["guide", "guide"], [" Guide ", "guide"], ["a", "a"], ["7", "7"], ["a-b_c", "a-b_c"], ["a--b", "a--b"],
    ["a".repeat(64), "a".repeat(64)], ["admins", "admins"], ["", ""], ["  ", ""],
  ];
  for (const [typed, saved] of good) assert.deepEqual(checkSlug(typed), { value: saved });
  for (const bad of ["-a", "a-", "_a", "a_", "-", "a b", "a/b", "a.b", "é", "a%20b", "a".repeat(65), "ＡＢ"]) {
    assert.match(checkSlug(bad).error ?? "", /1 to 64/, bad);
  }
  for (const reserved of ["admin", "ADMIN", "cdn-cgi"]) assert.match(checkSlug(reserved).error ?? "", /reserved/);
});

test("expiry dates", () => {
  for (const [typed, saved] of [["", ""], [" ", ""], [" 2027-01-31 ", "2027-01-31"], ["2028-02-29", "2028-02-29"]] as const) {
    assert.deepEqual(checkExpiry(typed), { value: saved });
  }
  const bad = ["2027-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "2027-1-31", "31-01-2027", "12027-01-31", "2027-01-31T00:00", "soon"];
  for (const text of bad) assert.match(checkExpiry(text).error ?? "", /a day such as/, text);

  assert.equal(checkExpiry("2027-01-31", "2027-01-31").error, undefined);
  assert.match(checkExpiry("2027-01-30", "2027-01-31").error ?? "", /already 2027-01-31/);
  assert.equal(checkExpiry("", "2027-01-31").error, undefined);
});

test("random slugs use 32 characters that can't be misread, and all of them", () => {
  const slugs = Array.from({ length: 500 }, randomSlug);
  assert.ok(slugs.every((slug) => slug.length === 8 && isSlug(slug)));
  assert.equal([...new Set(slugs.join(""))].sort().join(""), "23456789abcdefghijkmnpqrstuvwxyz");
  assert.equal(new Set(slugs).size, 500);
});

test("a day begins at midnight UTC", () => {
  assert.equal(utcDay(new Date("2026-12-25T23:59:59.999Z")), "2026-12-25");
  assert.equal(utcDay(new Date("2026-12-26T00:00:00Z")), "2026-12-26");
  assert.equal(utcDay(new Date("2026-12-26T00:30:00+01:00")), "2026-12-25");
});

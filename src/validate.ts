// The rules for what the owner types into a form.

/** The value to save, or the text as it was typed and what is wrong with it. */
export interface Checked {
  value: string;
  error?: string;
}

const MAX_DESTINATION = 8192;

/** Accepts an absolute http or https address and returns it in the URL standard's own spelling. */
export function checkDestination(input: string, ownHost: string): Checked {
  const value = input.trim();
  if (!value) return { value, error: "Enter the address that the link should open." };
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) {
    return { value, error: "Enter a full address that starts with https:// or http://." };
  }
  const url = new URL(value);
  if (url.username || url.password) return { value, error: "Leave the user name and password out of the address." };
  if (sameHost(url.hostname, ownHost)) {
    return { value, error: "This address is on the shortener itself, so the link would go in circles." };
  }
  if (url.href.length > MAX_DESTINATION) return { value, error: "This address is too long. The limit is 8,192 characters." };
  return { value: url.href };
}

/** Compares two host names from parsed URLs. "example.com." is the same host as "example.com". */
export function sameHost(a: string, b: string): boolean {
  return a.replace(/\.$/, "") === b.replace(/\.$/, "");
}

/** Every other address the app needs goes under /admin, so this list doesn't have to grow. */
const RESERVED = ["admin", "cdn-cgi"];

/** Accepts a custom slug and returns it in lower case. An empty one is fine too, and means a random slug. */
export function checkSlug(input: string): Checked {
  const value = input.trim().toLowerCase();
  if (RESERVED.includes(value)) return { value, error: `“${value}” is reserved. Choose another slug.` };
  if (value && !isSlug(value)) {
    return { value, error: "Use 1 to 64 letters, digits, hyphens or underscores. Start and end with a letter or digit." };
  }
  return { value };
}

/** Whether a text in lower case can be a slug at all. */
export function isSlug(text: string): boolean {
  return /^[a-z0-9]([a-z0-9_-]{0,62}[a-z0-9])?$/.test(text);
}

/** Without 0, 1, l and o, which are easily misread. The 32 that remain divide a byte evenly, so none is favoured. */
const ALPHABET = "23456789abcdefghijkmnpqrstuvwxyz";

/** One of about a trillion slugs, so existing links can't be found by guessing. */
export function randomSlug(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => ALPHABET[byte % 32]).join("");
}

/** Accepts the last day a link should work, or nothing for a link that doesn't expire. */
export function checkExpiry(input: string, earliest = ""): Checked {
  const value = input.trim();
  if (!value) return { value };
  const day = /^\d{4}-\d\d-\d\d$/.test(value) ? new Date(value) : null;
  // The second half refuses days like 30 February, which some engines turn into a day in March.
  if (!day || Number.isNaN(day.valueOf()) || utcDay(day) !== value) return { value, error: "Enter a day such as 2027-01-31." };
  if (value < earliest) return { value, error: `In UTC, it is already ${earliest}. Choose that day or a later one.` };
  return { value };
}

/** A day in UTC, as YYYY-MM-DD. */
export function utcDay(time = new Date()): string {
  return time.toISOString().slice(0, 10);
}

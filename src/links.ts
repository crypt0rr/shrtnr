// Every query on links and their clicks.
import { randomSlug, utcDay } from "./validate.ts";

export interface Link {
  id: number;
  slug: string;
  destination: string;
  /** 0 if the owner switched it off. */
  enabled: number;
  /** The last day it works, in UTC. Null means that it doesn't expire. */
  expires_on: string | null;
  /** In Unix seconds. */
  created_at: number;
  /** Goes up with every edit. */
  version: number;
  /** All clicks so far. */
  clicks: number;
}

const SELECT_LINKS = "SELECT *, (SELECT coalesce(sum(count), 0) FROM clicks WHERE link_id = links.id) AS clicks FROM links";

/** What the owner sees of the same rule that findWorkingLink follows. */
export function status({ enabled, expires_on }: Link): "Active" | "Disabled" | "Expired" {
  if (!enabled) return "Disabled";
  return expires_on && expires_on < utcDay() ? "Expired" : "Active";
}

type NewLink = Pick<Link, "slug" | "destination"> & Partial<Pick<Link, "expires_on">>;

/** Saves a link and returns its id, or null if the slug is taken. The database decides, so two claims can't both win. */
export async function createLink(db: D1Database, link: NewLink): Promise<number | null> {
  const statement = db.prepare(
    `INSERT INTO links (slug, destination, expires_on, created_at) VALUES (?, ?, ?, unixepoch())
     ON CONFLICT (slug) DO NOTHING RETURNING id`,
  );
  return statement.bind(link.slug, link.destination, link.expires_on ?? null).first<number>("id");
}

/** Saves a link under a random slug. Even with a million links, five clashes in a row don't happen by chance. */
export async function createRandomLink(db: D1Database, link: Omit<NewLink, "slug">, random = randomSlug): Promise<number> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = await createLink(db, { ...link, slug: random() });
    if (id !== null) return id;
  }
  throw new Error("No free slug in five attempts");
}

export async function getLink(db: D1Database, id: number): Promise<Link | null> {
  return db.prepare(`${SELECT_LINKS} WHERE id = ?`).bind(id).first<Link>();
}

/** The id of the link with this slug. */
export async function findId(db: D1Database, slug: string): Promise<number | null> {
  return db.prepare("SELECT id FROM links WHERE slug = ?").bind(slug).first<number>("id");
}

type Edit = Pick<Link, "id" | "version" | "destination" | "expires_on"> & { enabled: boolean };

/** Saves an edit and returns whether that worked. It doesn't if the link is gone or no longer has this version. */
export async function updateLink(db: D1Database, link: Edit): Promise<boolean> {
  const statement = db.prepare(
    `UPDATE links SET destination = ?, expires_on = ?, enabled = ?, version = version + 1
     WHERE id = ? AND version = ? RETURNING id`,
  );
  const { destination, expires_on, enabled, id, version } = link;
  return (await statement.bind(destination, expires_on, Number(enabled), id, version).first()) !== null;
}

/** Deletes a link with its clicks, and returns whether there was one. Either both go or nothing does. */
export async function deleteLink(db: D1Database, id: number): Promise<boolean> {
  const [, links] = await db.batch([
    db.prepare("DELETE FROM clicks WHERE link_id = ?").bind(id),
    db.prepare("DELETE FROM links WHERE id = ? RETURNING id").bind(id),
  ]);
  return links?.results.length === 1;
}

const PAGE_SIZE = 25;

export interface List {
  links: Link[];
  /** Whether there are older links than these. */
  more: boolean;
}

/** The newest links that match a search, or the first ones older than link `before`. An empty search matches all. */
export async function listLinks(db: D1Database, search: string, before = Number.MAX_SAFE_INTEGER): Promise<List> {
  const { text, address, slug } = searchTerms(search);
  // instr() and not LIKE, which would give % and _ a special meaning.
  const statement = db.prepare(
    `${SELECT_LINKS}
     WHERE id < ?1 AND (instr(slug, ?2) OR slug = ?3 OR instr(lower(destination), ?2)
       OR instr(replace(lower(destination), '%27', ''''), ?4))
     ORDER BY id DESC LIMIT ?5`,
  );
  const { results } = await statement.bind(before, text, slug, address, PAGE_SIZE + 1).all<Link>();
  return { links: results.slice(0, PAGE_SIZE), more: results.length > PAGE_SIZE };
}

/** What to look for: the text itself, the way a saved address spells it, and the slug if it is a whole short link. */
function searchTerms(search: string): { text: string; address: string; slug: string } {
  const text = search.toLowerCase();
  const address = URL.canParse(search) ? new URL(search).href : encodeURI(search);
  const shortLink = /^(?:https?:\/\/)?[^/\s]+\/([^/?#\s]+)\/?(?:[?#].*)?$/.exec(text);
  // A saved address has ' in its path, but %27 in its query. The search compares both as '.
  return { text, address: address.toLowerCase().replaceAll("%27", "'"), slug: shortLink?.[1] ?? text };
}

/** The link with this slug, or null if it is unknown, disabled or expired. */
export async function findWorkingLink(db: D1Database, slug: string): Promise<Pick<Link, "id" | "destination"> | null> {
  const statement = db.prepare(
    `SELECT id, destination FROM links
     WHERE slug = ? AND enabled = 1 AND (expires_on IS NULL OR expires_on >= ?)`,
  );
  return statement.bind(slug, utcDay()).first();
}

/** Adds one click. This writes a single row, because the free plan stops at 100,000 a day. */
export async function countClick(db: D1Database, id: number, day = utcDay()): Promise<D1Result> {
  const statement = db.prepare(
    "INSERT INTO clicks (link_id, day, count) VALUES (?, ?, 1) ON CONFLICT (link_id, day) DO UPDATE SET count = count + 1",
  );
  return statement.bind(id, day).run();
}

/** The clicks on one day, in UTC. */
export interface Day {
  day: string;
  count: number;
}

/** The clicks of the last 30 days, oldest first. Days without clicks are in there too. */
export async function recentClicks(db: D1Database, id: number): Promise<Day[]> {
  const now = Date.now();
  const days = Array.from({ length: 30 }, (_, i) => utcDay(new Date(now - (29 - i) * 86_400_000)));
  const statement = db.prepare("SELECT day, count FROM clicks WHERE link_id = ? AND day >= ?");
  const { results } = await statement.bind(id, days[0]).all<Day>();
  return days.map((day) => results.find((result) => result.day === day) ?? { day, count: 0 });
}

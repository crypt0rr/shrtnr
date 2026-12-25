// Every query on the links table.
import { randomSlug, utcDay } from "./validate.ts";

export interface Link {
  id: number;
  slug: string;
  destination: string;
}

/** Saves a link and returns its id, or null if the slug is taken. The database decides, so two claims can't both win. */
export async function createLink(db: D1Database, slug: string, destination: string): Promise<number | null> {
  const statement = db.prepare(
    `INSERT INTO links (slug, destination, created_at) VALUES (?, ?, unixepoch())
     ON CONFLICT (slug) DO NOTHING RETURNING id`,
  );
  return statement.bind(slug, destination).first<number>("id");
}

/** Saves a link under a random slug. Even with a million links, five clashes in a row don't happen by chance. */
export async function createRandomLink(db: D1Database, destination: string, random = randomSlug): Promise<number> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = await createLink(db, random(), destination);
    if (id !== null) return id;
  }
  throw new Error("No free slug in five attempts");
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
    `SELECT id, slug, destination FROM links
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

/** Where a short link goes, or null if it is unknown, disabled or expired. */
export async function findDestination(db: D1Database, slug: string): Promise<string | null> {
  const statement = db.prepare(
    `SELECT destination FROM links
     WHERE slug = ? AND enabled = 1 AND (expires_on IS NULL OR expires_on >= ?)`,
  );
  return statement.bind(slug, utcDay()).first<string>("destination");
}

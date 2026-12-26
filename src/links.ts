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

export async function getLink(db: D1Database, id: number): Promise<Link | null> {
  return db.prepare("SELECT id, slug, destination FROM links WHERE id = ?").bind(id).first<Link>();
}

/** Where a short link goes, or null if it is unknown, disabled or expired. */
export async function findDestination(db: D1Database, slug: string): Promise<string | null> {
  const statement = db.prepare(
    `SELECT destination FROM links
     WHERE slug = ? AND enabled = 1 AND (expires_on IS NULL OR expires_on >= ?)`,
  );
  return statement.bind(slug, utcDay()).first<string>("destination");
}

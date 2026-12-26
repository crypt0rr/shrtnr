// Creates the owner key for `npm run dev` and puts it in .dev.vars, which Git ignores.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (process.argv[2] !== "--local") {
  console.error("Use: npm run key -- --local");
  process.exit(1);
}

const key = randomBytes(32).toString("base64url"); // 256 bits, 43 characters
const file = new URL("../.dev.vars", import.meta.url);
const others = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
const lines = [...others.filter((line) => line !== "" && !line.startsWith("OWNER_KEY=")), `OWNER_KEY=${key}`];
writeFileSync(file, lines.join("\n") + "\n", { mode: 0o600 });

console.log(`Your local owner key, also saved in .dev.vars:\n\n  ${key}\n\nIf "npm run dev" is running, start it again.`);

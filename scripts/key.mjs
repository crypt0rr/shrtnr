// Creates a new owner key and shows it once. A new key ends every session, and links stay as they are.
//   npm run key         stores it as a secret of the deployed Worker
//   npm run key:local   stores it in .dev.vars, for `npm run dev`
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const key = randomBytes(32).toString("base64url"); // 256 bits, 43 characters
const local = process.argv.includes("--local");

if (local) {
  const others = existsSync(".dev.vars") ? readFileSync(".dev.vars", "utf8").split("\n") : [];
  const lines = [...others.filter((line) => line !== "" && !line.startsWith("OWNER_KEY=")), `OWNER_KEY=${key}`];
  writeFileSync(".dev.vars", lines.join("\n") + "\n", { mode: 0o600 });
} else {
  // Wrangler can't ask anything while it reads the key, so let it sign in and pick the account first.
  // This also fails if there is no deployed Worker to give the key to.
  wrangler("secret list --format pretty", { stdio: "inherit" }, "Your app isn't deployed yet, or can't be reached. Run `npm run deploy` first.");
  wrangler("secret put OWNER_KEY", { input: key, stdio: ["pipe", "inherit", "inherit"] }, "The key was not stored. Run `npm run key` again.");
}

console.log(`
Your owner key for ${local ? "the app on this computer" : "the deployed app"}:

  ${key}
`);
if (local) console.log("It is also in .dev.vars. If `npm run dev` is running, start it again.");
else console.log("Save it in your password manager now. It isn't shown again, and an earlier key stops working.");

function wrangler(command, options, problem) {
  const { status } = spawnSync(`wrangler ${command}`, { shell: true, ...options });
  if (status === 0) return;
  console.error(`\n${problem}`);
  process.exit(1);
}

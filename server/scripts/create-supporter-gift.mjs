import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const DAY_MS = 24 * 60 * 60 * 1_000;
const environments = {
  local: {
    // Match the local D1 instance used by `yarn dev`.
    wranglerEnvironment: "test",
    database: "menu-sync-test",
    location: "--local",
    origin: "http://localhost:8787",
  },
  test: {
    wranglerEnvironment: "test",
    database: "menu-sync-test",
    location: "--remote",
    origin: "https://wantsandwonts-test.allegrormc.workers.dev",
  },
  production: {
    wranglerEnvironment: "production",
    database: "menu-sync-prod",
    location: "--remote",
    origin: "https://wantsandwonts.com",
  },
};

const fail = (message) => {
  console.error(message);
  process.exitCode = 1;
};

const main = () => {
  let options;
  try {
    ({ values: options } = parseArgs({
      options: {
        env: { type: "string" },
        days: { type: "string", default: "7" },
        help: { type: "boolean", short: "h" },
      },
    }));
  } catch {
    return fail("Invalid arguments. Use yarn gift:create --help for options.");
  }
  if (options.help) {
    console.log("Usage: yarn gift:create --env local|test|production [--days 1–30]");
    console.log("Prints a private, single-use gift link. The default expiry is 7 days.");
    return;
  }
  if (!Object.hasOwn(environments, options.env)) {
    return fail("Choose --env local, --env test, or --env production explicitly.");
  }
  const days = Number(options.days);
  if (!/^[1-9][0-9]*$/.test(options.days) || days > 30) {
    return fail("Set --days to a whole number from 1 to 30.");
  }

  let wrangler;
  try {
    wrangler = fileURLToPath(new URL("./bin/wrangler.js", import.meta.resolve("wrangler/package.json")));
  } catch {
    return fail("Run yarn install in the server folder first.");
  }
  const { database, wranglerEnvironment, location, origin } = environments[options.env];
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token, "ascii").digest("base64url");
  const createdAt = Date.now();
  const expiresAt = createdAt + days * DAY_MS;

  // Only generated, SQL-safe values go to Wrangler. The claim token stays in
  // this process until the insert succeeds and the link is printed.
  const sql = `INSERT INTO supporter_gifts (token_hash, created_at, expires_at)
    VALUES ('${tokenHash}', ${createdAt}, ${expiresAt}) RETURNING expires_at`;
  const write = spawnSync(process.execPath, [
    wrangler, "d1", "execute", database, "--env", wranglerEnvironment, location, "--json", "--command", sql,
  ], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (write.error || write.status !== 0) {
    return fail("Couldn't create a gift. Check the database migration and your Wrangler access to this environment.");
  }
  let results;
  try {
    results = JSON.parse(write.stdout);
  } catch {
    return fail("Couldn't verify the gift insert in Wrangler's output.");
  }
  if (!Array.isArray(results) || results.length !== 1 ||
      results[0]?.success !== true || results[0]?.results?.[0]?.expires_at !== expiresAt) {
    return fail("Couldn't verify the gift insert in Wrangler's output.");
  }

  console.log(`${origin}/gift#${token}`);
};

main();

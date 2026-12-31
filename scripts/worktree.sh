#!/usr/bin/env bash
# Makes a git worktree in which the tests can run while other checkouts run theirs.
#
# Usage: scripts/worktree.sh <name> <branch> <slot>
#
# It creates .claude/worktrees/<name> on a new branch <branch> from origin/main, installs
# the dependencies there, and writes that worktree's .env: a copy of this checkout's, with
# test databases and browser-test ports of its own. <slot> is a number from 1 to 9 that no
# other worktree in use has; it names the databases (whatdcdid_w<slot>_test and
# whatdcdid_w<slot>_e2e_test) and sets the ports (4329 + 10 x slot, and the two above it).
# The tests create those databases when they first run. The development database is shared;
# start and stop it (`pnpm run db:up`, `pnpm run db:down`) only in the main checkout.
#
# Remove the worktree with `git worktree remove .claude/worktrees/<name>`.
set -euo pipefail

if [[ $# -ne 3 || ! $3 =~ ^[1-9]$ ]]; then
  echo "Usage: scripts/worktree.sh <name> <branch> <slot from 1 to 9>" >&2
  exit 2
fi
name=$1 branch=$2 slot=$3

# The main checkout, also when this is run from inside a worktree.
root=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
target="$root/.claude/worktrees/$name"
if [[ ! -f "$root/.env" ]]; then
  echo "$root/.env is missing. Copy .env.example to .env first." >&2
  exit 1
fi

# The new .env is written and checked before anything else is made, so that a run which
# stops here leaves nothing behind and can be repeated. It holds the API key: mktemp makes
# the file readable by its owner only, and moving it into the worktree keeps that.
env_file=$(mktemp)
trap 'rm -f "$env_file"' EXIT
# Node reads the file as it does for the scripts (quotes, comments, `export`), and the
# two addresses are rebuilt from what it read, so nothing depends on how a line is written.
# The old lines for the three variables are left out and new ones are added at the end.
node - "$root/.env" "$slot" >"$env_file" <<'NODE'
const { readFileSync } = require("node:fs");
const { parseEnv } = require("node:util");
const [file, slot] = process.argv.slice(2);
const text = readFileSync(file, "utf8");
const values = parseEnv(text);
const ours = /^\s*(export\s+)?(TEST_DATABASE_URL|E2E_DATABASE_URL|E2E_PORT)\s*=/;
const lines = text.split("\n").filter((line) => !ours.test(line));
while (lines.at(-1) === "") lines.pop();
for (const [name, database] of [
  ["TEST_DATABASE_URL", `whatdcdid_w${slot}_test`],
  ["E2E_DATABASE_URL", `whatdcdid_w${slot}_e2e_test`],
]) {
  let address;
  try {
    address = new URL(values[name] ?? "");
  } catch {
    console.error(`${file} has no usable ${name}. Nothing was created.`);
    process.exit(1);
  }
  address.pathname = `/${database}`;
  lines.push(`${name}=${address.href}`);
}
lines.push(`E2E_PORT=${4329 + 10 * Number(slot)}`);
console.log(lines.join("\n"));
NODE

git -C "$root" fetch --quiet origin main
git -C "$root" worktree add --quiet "$target" -b "$branch" origin/main
mv "$env_file" "$target/.env"

(cd "$target" && pnpm install --frozen-lockfile)
echo "Worktree ready: $target (branch $branch, slot $slot)"

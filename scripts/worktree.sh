#!/usr/bin/env bash
# Makes a git worktree in which the tests can run while other checkouts run theirs.
#
# Usage: scripts/worktree.sh <name> <branch> <slot>
#
# It creates .claude/worktrees/<name> on a new branch <branch> from origin/main, installs
# the dependencies there, and writes that worktree's .env: a copy of this checkout's, with
# test databases and browser-test ports of its own. <slot> is a number from 1 to 9 that no
# other worktree has (the script refuses a taken one, and a worktree keeps its slot until it
# is removed); it names the databases (whatdcdid_w<slot>_test and
# whatdcdid_w<slot>_e2e_test) and sets the ports (4329 + 20 x slot, and the nineteen above it).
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

# Two worktrees with one slot share their test databases, and each then fails tests at random
# while the other runs. A worktree has the slot if its .env names the slot's port or one of its
# databases.
# A lock on this file claims the slot until the run ends, so that a second run started at the
# same time with the same slot stops here. The kernel drops the lock when the process ends,
# however it ends, so a killed run cannot leave the slot claimed. The file itself stays. The
# commands below are started without the descriptor (9>&-), or one that outlives this run,
# such as git's background cleanup, would keep the lock.
mkdir -p "$root/.claude/worktrees"
exec 9>"$root/.claude/worktrees/.slot-$slot.lock"
if ! flock --nonblock 9; then
  echo "Another run is taking slot $slot now. Nothing was created." >&2
  exit 1
fi
taken=$(git -C "$root" worktree list --porcelain | sed -n 's/^worktree //p' | node -e '
const { readFileSync } = require("node:fs");
const { parseEnv } = require("node:util");
const port = 4329 + 20 * Number(process.argv[1]);
const databases = [`whatdcdid_w${process.argv[1]}_test`, `whatdcdid_w${process.argv[1]}_e2e_test`];
for (const path of readFileSync(0, "utf8").split("\n").filter(Boolean)) {
  let text;
  try {
    text = readFileSync(`${path}/.env`, "utf8");
  } catch {
    continue;
  }
  const values = parseEnv(text);
  const names = [values.TEST_DATABASE_URL, values.E2E_DATABASE_URL].map((address) => {
    try {
      return new URL(address ?? "").pathname.slice(1);
    } catch {
      return "";
    }
  });
  // Within twenty ports, so that a worktree made when the slots were ten apart counts too.
  const isNear = values.E2E_PORT !== undefined && Math.abs(Number(values.E2E_PORT) - port) < 20;
  if (isNear || names.some((name) => databases.includes(name)))
    console.log(path);
}' "$slot")
if [[ -n $taken ]]; then
  echo "Slot $slot is taken by $taken. Nothing was created." >&2
  echo "A worktree keeps its slot until it is removed: git worktree remove <path>" >&2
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
lines.push(`E2E_PORT=${4329 + 20 * Number(slot)}`);
console.log(lines.join("\n"));
NODE

git -C "$root" fetch --quiet origin main 9>&-
git -C "$root" worktree add --quiet "$target" -b "$branch" origin/main 9>&-
mv "$env_file" "$target/.env"

(cd "$target" && pnpm install --frozen-lockfile) 9>&-
echo "Worktree ready: $target (branch $branch, slot $slot)"

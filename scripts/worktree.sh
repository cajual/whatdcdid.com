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
# The tests create those databases when they first run. The development database is shared.
#
# Remove the worktree with `git worktree remove .claude/worktrees/<name>`.
set -euo pipefail

if [[ $# -ne 3 || ! $3 =~ ^[1-9]$ ]]; then
  echo "Usage: scripts/worktree.sh <name> <branch> <slot from 1 to 9>" >&2
  exit 2
fi
name=$1 branch=$2 slot=$3

root=$(git rev-parse --show-toplevel)
target="$root/.claude/worktrees/$name"
if [[ ! -f "$root/.env" ]]; then
  echo "$root/.env is missing. Copy .env.example to .env first." >&2
  exit 1
fi

# The new .env is written and checked before anything else is made, so that a run which
# stops here leaves nothing behind and can be repeated. It holds the API key, so only its
# owner may read it, from the moment it exists.
umask 077
env_file=$(mktemp)
trap 'rm -f "$env_file"' EXIT
test_db="whatdcdid_w${slot}_test" e2e_db="whatdcdid_w${slot}_e2e_test"
# The database is the last part of the address's path, before any query.
sed -E \
  -e "s#^(TEST_DATABASE_URL=[^?]*/)[^/?\"']+#\\1${test_db}#" \
  -e "s#^(E2E_DATABASE_URL=[^?]*/)[^/?\"']+#\\1${e2e_db}#" \
  -e '/^E2E_PORT=/d' \
  "$root/.env" >"$env_file"
# The copied file may not end in a newline.
printf '\nE2E_PORT=%s\n' "$((4329 + 10 * slot))" >>"$env_file"

# A line the substitutions did not match (written with `export`, say) would leave the
# worktree on the main checkout's test databases, and the two would empty each other's tables.
if ! grep -Eq "^TEST_DATABASE_URL=.*/${test_db}([?\"']|\$)" "$env_file" ||
  ! grep -Eq "^E2E_DATABASE_URL=.*/${e2e_db}([?\"']|\$)" "$env_file" ||
  [[ $(grep -Ec '^[[:space:]]*(export[[:space:]]+)?(TEST|E2E)_DATABASE_URL=' "$env_file") -ne 2 ]]; then
  echo "Could not give the worktree its own test databases: $root/.env must have one plain line each for TEST_DATABASE_URL and E2E_DATABASE_URL. Nothing was created." >&2
  exit 1
fi

git -C "$root" fetch --quiet origin main
git -C "$root" worktree add --quiet "$target" -b "$branch" origin/main
mv "$env_file" "$target/.env"

(cd "$target" && pnpm install --frozen-lockfile)
echo "Worktree ready: $target (branch $branch, slot $slot)"

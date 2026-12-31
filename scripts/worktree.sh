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

git -C "$root" fetch --quiet origin main
git -C "$root" worktree add --quiet "$target" -b "$branch" origin/main

# The database is the last part of the address's path, before any query.
sed -E \
  -e "s#^(TEST_DATABASE_URL=[^?]*/)[^/?]+#\1whatdcdid_w${slot}_test#" \
  -e "s#^(E2E_DATABASE_URL=[^?]*/)[^/?]+#\1whatdcdid_w${slot}_e2e_test#" \
  -e '/^E2E_PORT=/d' \
  "$root/.env" >"$target/.env"
echo "E2E_PORT=$((4329 + 10 * slot))" >>"$target/.env"
chmod 600 "$target/.env"

(cd "$target" && pnpm install --frozen-lockfile)
echo "Worktree ready: $target (branch $branch, slot $slot)"

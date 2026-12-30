# whatdcdid.com

Web app served at whatdcdid.com. The stack is not chosen yet, so there are no build, test, lint, or typecheck commands. Add them here when the stack is settled, along with a committed `.tool-versions`.

## Hard rules

- `main` is protected: changes land through a pull request, history is linear, no force pushes.
- This repository is public. Never commit secrets, internal hostnames, or personal data. Environment-specific configuration comes from environment variables, listed by name in `.env.example`.
- Production runs on Railway and deploys from `main`. Merging is deploying.

## Pull request workflow

Ryan asked for this on 2026-12-30; it is standing approval to merge in this repository. For every pull request Claude opens here:

1. Run `/code-review medium <PR number> --comment`, so findings are posted as inline comments on the pull request.
2. For each finding, either fix it in a new commit on the branch or explain in the thread why it is not a defect. Reply in the thread with the commit that fixed it, then resolve the thread.
3. If any fix was pushed, review again. Stop after three rounds and hand the pull request to Ryan instead of merging.
4. Merge with `gh pr merge <PR number> --squash --auto` only when the last review has no findings, every thread is resolved, and typecheck, lint, and tests pass (once they exist). `--auto` makes GitHub wait for required checks.

Never merge with open findings, and never resolve a thread without a fix or a stated reason. Anything touching auth, payments, migrations, or data deletion is reviewed as above but left for Ryan to merge.

## Wiki

Read `docs/wiki/index.md` before non-trivial work. Update the affected pages, `index.md`, and `log.md` in the same commit as the code.

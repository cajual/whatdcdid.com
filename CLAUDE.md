# whatdcdid.com

Web app served at whatdcdid.com. The stack is not chosen yet, so there are no build, test, lint, or typecheck commands. Add them here when the stack is settled, along with a committed `.tool-versions`.

## Hard rules

- `main` is protected: changes land through a pull request, history is linear, no force pushes.
- This repository is public. Never commit secrets, internal hostnames, or personal data. Environment-specific configuration comes from environment variables, listed by name in `.env.example`.
- Production runs on Railway and deploys from `main`. Merging is deploying.

## Wiki

Read `docs/wiki/index.md` before non-trivial work. Update the affected pages, `index.md`, and `log.md` in the same commit as the code.

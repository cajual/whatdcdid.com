# Decision: hosting on Railway

Decided 2026-12-30, before the stack was chosen.

## Requirements

- A web app with a database, set up quickly by one person.
- Easy to shut down completely if the project is sunset.

## Choice

Railway. The app and Postgres live in one project, deploys come from the GitHub repo, and deleting the project removes everything that bills.

## Rejected

- **AWS:** cumbersome to set up, and hard to be sure everything is cancelled afterwards. Ruled out by Ryan.
- **Vercel + Neon:** a reasonable fit if the app turns out to be Next.js, but it is two vendors instead of one, and Vercel's Hobby tier is for non-commercial use only.

## Revisit if

The stack turns out to fit Railway badly, or usage grows past what the Hobby plan's limits allow.

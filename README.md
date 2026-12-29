# Open Pursuit

A single-operator, local workspace for finding grants and contracts, reviewing fit, managing pursuits, preparing proposals and tracking awards. Market intelligence shows notices past their recorded deadline. Check original buyer documents and amendments before relying on any score or draft.

## Run locally

Use Node 24 and Bun. Run `bun install --frozen-lockfile`, optionally `bun run db:seed` for fictional data on an empty database, then `bun run dev`. Open http://127.0.0.1:3000. Embedded PGlite migrates on first use. Stop the server before running database scripts against the same folder. Run `bun test` and `bun run build` to check changes.

## Private experience library

This optional feature uses a separate Convex project. Configure your own OIDC issuer and audience as CONVEX_AUTH_ISSUER and CONVEX_AUTH_AUDIENCE in the Convex deployment. Deploy the functions with `bunx convex dev --once` to a development deployment. Set CONVEX_URL and CONVEX_EXPERIENCE_JWT in the local server's .env.local using the corresponding deployment URL and an ID token issued for that audience. Renew expired tokens manually and restart. Never commit credentials.

One server identity shares one library across local entities. Use separate instances and identities for separate operators. Client reference consent and permission to share are independent. Neither grants public access. No automatic import of client records or inclusion in proposal prompts.

## Privacy

Keep this app on a trusted local machine. The rest of the workspace has no web login. Never expose it via a tunnel, reverse proxy or shared network. Protect the database, backups, credentials and exports. Configuring external AI, email, procurement APIs or Convex can transfer data outside your machine. Review data permissions and costs first. Background sync and digest scripts are optional and may send email when configured. Check source availability before scheduling.

MIT licensed. Use synthetic data only in contributions, issues and screenshots.

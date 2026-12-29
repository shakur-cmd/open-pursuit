# Open Pursuit

A single-operator, local workspace for finding grants and contracts, reviewing fit, managing pursuits, preparing proposals and tracking awards. Market intelligence shows notices past their recorded deadline. Check original buyer documents and amendments before relying on any score or draft.

## Run locally

Use Node 24 and Bun. Run `bun install --frozen-lockfile`, optionally `bun run db:seed` for fictional data on an empty database, then `bun run dev`. Open http://127.0.0.1:3000. Embedded PGlite migrates on first use. Stop the server before running database scripts against the same folder. Run `bun test` and `bun run build` to check changes.

## Private experience library

**Upgrading from the original JWT setup?** Keep your existing deployment and credentials intact until you have verified access to any records you need. The new identity does not automatically inherit old records. Back up `.env.local` securely outside the repository. In the new workspace, remove the entire `CONVEX_EXPERIENCE_JWT` line before setup. Even a commented line containing that name blocks the script. Never commit the backup.

Use a fresh dedicated Convex development deployment. From this repository select it with `bunx convex deployment create TEAM:PROJECT:dev/library --type dev --select` using your own team and project. Run `node scripts/setup-experience.mjs`, then `bunx convex dev --once`. Restart Next. The setup script creates a private signing key in .env.local and registers its public key on the deployment. Keep the private key on your trusted local machine. Anyone with this key can access the library. The server signs five-minute tokens. Never expose the local server to other users.

One server identity shares one library across local entities. Use separate instances and identities for separate operators. Client reference consent and permission to share are independent. Neither grants public access. No automatic import of client records or inclusion in proposal prompts.

## Privacy

Keep this app on a trusted local machine. The rest of the workspace has no web login. Never expose it via a tunnel, reverse proxy or shared network. Protect the database, backups, credentials and exports. Configuring external AI, email, procurement APIs or Convex can transfer data outside your machine. Review data permissions and costs first. Background sync and digest scripts are optional and may send email when configured. Check source availability before scheduling.

MIT licensed. Use synthetic data only in contributions, issues and screenshots.

### Unattended analysis and privacy

The optional intelligence digest uses a separate Claude CLI session. With `INTEL_CLAUDE_ENABLED=1`, it can send organization names, capabilities, certifications, past performance, saved searches, pursued opportunities and proposal context to Claude regardless of the app's AI settings. Leave this flag unset to disable CLI analysis. Review permissions before enabling it. Email delivery is configured separately. Keep the workspace bound to loopback on a trusted single-user machine. Entity switching separates local workflows and does not authenticate multiple users.

# Install Open Pursuit

Use Node 24 and Bun from the repository root. Run `bun install --frozen-lockfile`. Dependency installation creates no account or cloud resources.

## Local workspace

Run `bun run setup`, then `bun run dev` and open http://127.0.0.1:3000. The main workspace uses local storage by default. Keep it on a trusted single-user machine.

## Optional experience library

You control the project, billing and data. Each installation needs its own private Convex development deployment. Review [Convex pricing](https://www.convex.dev/pricing) before creating resources. Other Open Pursuit installations cannot access your library unless you share access or credentials.

1. Stop the app. Use a fresh checkout with no existing Convex configuration, deployment keys or environment overrides.
2. Run `bunx convex login` with your own account. Create an empty project in [your Convex dashboard](https://dashboard.convex.dev/). Use the team and project slugs from its URL.
3. Run `bun run setup --convex TEAM:PROJECT`, replacing both placeholders. This creates the dedicated `dev/library` deployment, writes a local signing key, registers its public key and deploys the library functions. The CLI may ask for a region.
4. Run `bun run dev` and open http://127.0.0.1:3000/experience. Check that **Add experience** appears before entering records. Your experience records will be stored on that deployment. The installer uploads no local project records.

Back up `.env.local` securely outside Git. Its signing key gives access to the whole library, shared by all entities on this installation. Keep the server on loopback. Never share that key across teams or paste it into logs or issues.

## Recovery

If registration or deployment fails after selection, rerun the same setup command in the same checkout. It reuses the deployment and key. A mismatched project or foreign configuration stops setup. If cloud creation succeeded but selection failed, check your dashboard before retrying and select the existing deployment with `bunx convex deployment select TEAM:PROJECT:dev/library`. If the process was killed, confirm setup has exited before removing the empty `.env.setup-lock` directory.

Existing installations can keep using their current configuration. An earlier custom JWT identity will not transfer automatically. Before migration, verify access to existing records, back up your configuration and start a separate checkout without the old `CONVEX_EXPERIENCE_JWT` entry. Never copy credentials into a new installation.

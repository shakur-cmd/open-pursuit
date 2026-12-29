import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { getActiveOrg } from "@/lib/active-org";
import { switchOrg } from "@/lib/actions";
import { getDb, schema } from "@/db";
import { profileFlags } from "@/lib/readiness";

export const metadata: Metadata = {
  title: "Pursuit Workspace",
  description: "Federal contract scout and proposal workspace",
};

export const dynamic = "force-dynamic";

const NAV = [
  ["/", "Dashboard"],
  ["/search", "Search & Matches"],
  ["/pursuits", "Pursuit Board"],
  ["/bench", "Bench"],
  ["/outreach", "Outreach"],
  ["/awards", "Awards"],
  ["/library", "Library"],
  ["/experience", "Experience"],
  ["/market", "Market intelligence"],
  ["/readiness", "Readiness"],
  ["/profile", "Profile"],
  ["/settings", "Settings"],
] as const;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const db = await getDb();
  const org = await getActiveOrg();
  const orgs = await db.select().from(schema.organizations);
  const flags = org ? profileFlags(org) : [];

  return (
    <html lang="en">
      <body className="min-h-screen">
        <header className="border-b border-black/10 bg-white print:hidden">
          <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
            <Link href="/" className="font-semibold tracking-tight text-accent">
              Pursuit Workspace
            </Link>
            <nav className="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-sm">
              {NAV.map(([href, label]) => (
                <Link key={href} href={href} className="text-black/70 hover:text-black">
                  {label}
                </Link>
              ))}
            </nav>
            {/* Entity switcher — entity-agnostic per PRD §11 */}
            <form
              action={async (fd: FormData) => {
                "use server";
                const id = String(fd.get("orgId") ?? "");
                if (id) await switchOrg(id);
              }}
              className="flex items-center gap-2 text-sm"
            >
              <select name="orgId" defaultValue={org?.id} className="rounded border border-black/20 bg-white px-2 py-1">
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
                {orgs.length === 0 && <option value="">No entity yet</option>}
              </select>
              <button className="rounded border border-black/20 px-2 py-1 hover:bg-black/5">Switch</button>
              <Link href="/onboarding?new=1" className="rounded bg-accent px-2 py-1 text-white">
                + Entity
              </Link>
            </form>
          </div>
          {/* Persistent readiness banner (PRD §7 v1.5): visible, never blocking */}
          {org && flags.length > 0 && (
            <div className="border-t border-warn/30 bg-warn-soft px-4 py-1.5 text-sm text-warn">
              <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-medium">Readiness gaps ({flags.length}):</span>
                {flags.slice(0, 3).map((f) => (
                  <Link key={f.field} href={f.href} className="underline decoration-dotted">
                    {f.message}
                  </Link>
                ))}
                {flags.length > 3 && (
                  <Link href="/readiness" className="underline">
                    +{flags.length - 3} more
                  </Link>
                )}
              </div>
            </div>
          )}
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}

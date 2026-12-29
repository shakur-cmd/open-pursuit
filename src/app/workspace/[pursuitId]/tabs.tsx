"use client";

// Client tab strip: usePathname is the only way to highlight the active tab from a layout.
import Link from "next/link";
import { usePathname } from "next/navigation";

// Defined here, not in lib/workspace.ts — that module imports the DB and can't enter the client bundle.
const WORKSPACE_TABS = [
  ["intelligence", "Intelligence"],
  ["deal", "Deal Desk"],
  ["requirements", "Requirements"],
  ["matrix", "Compliance Matrix"],
  ["outline", "Outline"],
  ["subcontractors", "Subcontractors"],
  ["drafts", "Drafts"],
  ["budget", "Budget"],
  ["attachments", "Attachments"],
  ["review", "Review"],
  ["export", "Export"],
  ["submission", "Submission"],
  ["changes", "Changes"],
] as const;

export function WorkspaceTabs({ pursuitId }: { pursuitId: string }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-wrap gap-1 border-b border-black/10 text-sm">
      {WORKSPACE_TABS.map(([slug, label]) => {
        const href = `/workspace/${pursuitId}/${slug}`;
        const active = pathname === href;
        return (
          <Link
            key={slug}
            href={href}
            className={`rounded-t px-3 py-1.5 ${
              active
                ? "border border-b-0 border-black/10 bg-white font-medium text-accent"
                : "text-black/60 hover:text-black"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

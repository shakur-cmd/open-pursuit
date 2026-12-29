// Response Workspace (PRD §7): turn a selected opportunity into a response package.
import Link from "next/link";
import { getWorkspace } from "@/lib/workspace";
import { daysLeft, RecBadge } from "@/components/ui";
import { WorkspaceTabs } from "./tabs";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ pursuitId: string }>;
}) {
  const { pursuitId } = await params;
  const { pursuit, opp } = await getWorkspace(pursuitId);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold">{opp.title}</h1>
          <RecBadge rec={pursuit.pursuitMode} />
          <span className="rounded bg-black/5 px-2 py-0.5 text-xs">{pursuit.stage.replace(/_/g, " ")}</span>
        </div>
        <p className="mt-1 text-sm text-black/60">
          Response Workspace · {opp.agency ?? "unknown buyer"} ·{" "}
          <span className={opp.responseDeadline && opp.responseDeadline.getTime() - Date.now() < 7 * 86_400_000 ? "font-medium text-danger" : ""}>
            {daysLeft(opp.responseDeadline)}
          </span>
          {" · "}
          <Link href={`/opportunities/${opp.id}`} className="text-accent underline">
            opportunity detail
          </Link>
          {opp.url && (
            <>
              {" · "}
              <a href={opp.url} target="_blank" rel="noreferrer" className="text-accent underline">
                official notice ↗
              </a>
            </>
          )}
        </p>
      </div>
      <WorkspaceTabs pursuitId={pursuitId} />
      {children}
    </div>
  );
}

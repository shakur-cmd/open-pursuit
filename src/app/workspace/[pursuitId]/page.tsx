import { redirect } from "next/navigation";

export default async function WorkspaceIndex({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  redirect(`/workspace/${pursuitId}/requirements`);
}

import { cookies } from "next/headers";
import { getDb, schema } from "@/db";
import { eq } from "drizzle-orm";
export const ORG_COOKIE = "activeOrgId";

export async function getActiveOrg() {
  const db = await getDb();
  const jar = await cookies();
  const id = jar.get(ORG_COOKIE)?.value;
  if (id && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) {
    const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, id));
    if (org) return org;
  }
  const [first] = await db.select().from(schema.organizations).limit(1);
  return first ?? null;
}


export async function requireOrg(id?: string) {
  const org = await getActiveOrg();
  if (!org || (id !== undefined && org.id !== id)) throw new Error("Entity changed. Reload the page.");
  return org.id;
}

import { experienceToken } from "@/lib/experience-token";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Infer } from "convex/values";
import type { fields } from "../../../convex/schema";

type Entry = { [K in keyof typeof fields]: Infer<typeof fields[K]> };

async function connection() {
  const host = (await headers()).get("host") ?? "";
  const { NEXT_PUBLIC_CONVEX_URL: CONVEX_URL, EXPERIENCE_PRIVATE_KEY } = process.env;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) || !CONVEX_URL || !EXPERIENCE_PRIVATE_KEY) return;
  const client = new ConvexHttpClient(CONVEX_URL);
  client.setAuth(experienceToken(CONVEX_URL, EXPERIENCE_PRIVATE_KEY));
  return client;
}

async function save(key: string, data: FormData) {
  "use server";
  const value = (name: string) => String(data.get(name) ?? "").trim();
  try {
    const client = await connection();
    if (!client) throw new Error();
    await client.mutation(anyApi.experience.save, {
      key, kind: value("kind"), title: value("title"), contribution: value("contribution"),
      source: value("source"), outcome: value("outcome") || undefined,
      canShare: data.has("share"), referenceConsentDate: value("consent") || undefined,
    });
  } catch {
    redirect("/experience?error=1");
  }
  revalidatePath("/experience");
  redirect("/experience");
}

function editor(record?: Entry) {
  return <details className="rounded border border-black/10 bg-white p-4">
    <summary className="cursor-pointer font-semibold text-accent">{record?.title ?? "Add experience"}</summary>
    <form action={save.bind(null, record?.key ?? crypto.randomUUID())} className="mt-4 grid gap-3 text-sm [&_input]:rounded [&_input]:border [&_input]:p-2">
      <label>Evidence type <select name="kind" defaultValue={record?.kind ?? "internal"}>
        {["client","employment","internal","experiment","demo"].map(k => <option key={k}>{k}</option>)}
      </select></label>
      {(["title","contribution","source","outcome"] as const).map((name,i) =>
        <label key={name} className="grid">{["Project","What we did","Supporting file or link","Verified result (optional)"][i]}
          <input required={i<3} name={name} defaultValue={record?.[name]} /></label>)}
      <label><input type="checkbox" name="share" defaultChecked={record?.canShare}/> Approved for external use</label>
      <label>Client reference consent date, if granted <input type="date" name="consent" defaultValue={record?.referenceConsentDate}/></label>
      <button className="rounded bg-accent p-2 text-white">Save evidence</button>
    </form>
  </details>;
}

export default async function Experience({searchParams}: {searchParams: Promise<{error?:string}>}) {
  const client = await connection();
  const records: Entry[] | null = client ? await client.query(anyApi.experience.list, {}).catch(() => null) : null;
  return <section className="mx-auto grid max-w-2xl gap-4">
    <h1 className="text-2xl font-semibold">Experience library</h1>
    <p>Shared across entities for this signed-in Convex identity. Approval records permission only. Nothing here is automatically published or sent to AI.</p>
    {(await searchParams).error && <p role="alert">Save could not be confirmed. Check the record, credentials and client consent date before retrying.</p>}
    {!client ? <p>Open on localhost and run the experience setup script to connect your private library.</p>
      : !records ? <p role="alert">Library unavailable. Check your connection and token.</p>
      : <>{editor()}{records.map(r=><article key={r.key}>{editor(r)}<p className="text-sm">{r.kind} · {r.canShare ? "Sharing approved" : "Private"} · {r.referenceConsentDate ? "Reference consent recorded" : "No reference consent recorded"}</p></article>)}</>}
  </section>;
}

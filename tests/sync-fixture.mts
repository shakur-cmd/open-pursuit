import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { searchSam } from "../src/lib/samgov";
import { resolveFetchProvider } from "../src/lib/discovery";
import { schema } from "../src/db/index";
import { SOURCES } from "../src/lib/sources/index";
import { runOrgDailySync } from "../src/lib/sync-core";
const client=new PGlite();
try {
  for (const f of readdirSync("drizzle").filter(f=>f.endsWith(".sql")).sort()) await client.exec(readFileSync("drizzle/"+f,"utf8"));
  const db=drizzle(client,{schema});
  globalThis.__db=Promise.resolve(db);
  const [org]=await db.insert(schema.organizations).values({name:"Sample",samExpiration:"2020-01-01",capabilities:"website management",exclusionKeywords:["blocked"]}).returning();
  for(const keyword of ["website","management"]) await db.insert(schema.savedSearches).values({orgId:org.id,name:keyword,source:"nyscr",params:{keyword}});
  let calls=0,day=1;
  SOURCES.nyscr.search=async()=>{
    calls++;
    return ["website management","blocked website management","unrelated"].map(title=>({source:"nyscr",sourceId:title,title,responseDeadline:new Date(Date.now()+day*86400000),raw:{title,day}}));
  };
  const result=await runOrgDailySync(org);
  assert.equal(calls,1);
  assert.equal((await db.select().from(schema.opportunities)).length,2);
  assert(!result.newMatches.some(o=>o.title.startsWith("blocked")));
  const [opp]=await db.select().from(schema.opportunities);
  await db.insert(schema.pursuits).values({orgId:org.id,opportunityId:opp.id});
  await runOrgDailySync(org);
  day++;
  const changed=await runOrgDailySync(org);
  assert.equal(changed.amended.length,2);
  assert(changed.upcomingDeadlines.some(o=>o.id===opp.id));
  assert.equal((await db.select().from(schema.alerts)).filter(a=>a.message.includes("EXPIRED")).length,1);
  await db.insert(schema.appSettings).values({key:"discovery.firecrawlKey",value:"fixture"});
  const provider=await resolveFetchProvider();
  globalThis.fetch=async()=>{throw Error("offline")};
  assert.equal(await provider.extract("https://example.org"),null);
  globalThis.fetch=async()=>new Response("bad JSON");
  assert.equal(await provider.extract("https://example.org"),null);
  const requests=[];
  globalThis.fetch=async url=>{
    requests.push(new URL(url).hostname);
    if (requests.length===1) return Response.json({opportunitiesData:["example.org","api.sam.gov","api.sam.gov"].map((host,i)=>({noticeId:String(i),description:`https://${host}/prod/opportunities/v1/noticedesc?noticeid=${i}`}))});
    return Response.json({description:"Details"});
  };
  const {notices}=await searchSam(org.id,"fixture","personal",{postedFrom:"01/01/2026",postedTo:"01/03/2026",reservedRequests:8});
  assert.deepEqual(requests,["api.sam.gov","api.sam.gov"]);
  assert.equal(notices[1].description,"Details");
} finally {await client.close()}
